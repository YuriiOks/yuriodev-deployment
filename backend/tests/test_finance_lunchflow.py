"""The Lunch Flow collector against a real Postgres and the service faked in its documented
shapes: banks mapped to provider connections, names that are IBANs, the daily cadence, consent
that ended, a refused key, the takeover of a manual bank and what never reaches a log."""

import logging
from datetime import timedelta

import httpx
import pytest

from src.core.http import UpstreamError
from src.dashboards.collectors.manager import FINANCE_LOCK_KEY, CollectorManager
from src.dashboards.finance.lunchflow import (
    parse_provider_map,
    provider_for,
    secret_like,
    transaction_id,
)
from tests.banks_support import IBAN_NAME, FakeLunchFlow, lf_account, lf_tx, lunchflow_collector
from tests.collectors_support import json_response
from tests.dashboards_support import AUTH, execute, running, scalar

pytestmark = pytest.mark.anyio

ACCOUNTS_URL = "/api/dashboards/v1/finance/accounts"


def client_for(handler):
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


def sample() -> FakeLunchFlow:
    accounts = [
        lf_account(501, 77, "Lloyds Personal", "Account 1"),
        lf_account(601, 88, "Revolut", IBAN_NAME),
        lf_account(602, 88, "Revolut", IBAN_NAME),
        lf_account(701, 99, "Example Credit Union", "Joint"),
    ]
    fake = FakeLunchFlow(
        accounts,
        {
            "501": [
                lf_tx("tx_1", "2026-11-20", -4.5),
                lf_tx("tx_2", "2026-11-18", -12.34, "Tesco Express"),
                lf_tx("tx_3", "2026-11-21", -8.0, "Bike Hire", pending=True),
                lf_tx("tx_old", "2026-05-01", -1.0, "Ancient Shop"),
            ],
            "601": [lf_tx("tx_9", "2026-11-19", 2500.0, "Globex Ltd")],
        },
    )
    fake.balances["602"] = {"balance": {"amount": 10.0, "currency": "EUR"}}
    fake.balances["701"] = {"amount": 55.5}  # no currency anywhere but the transactions
    fake.txs["701"] = []
    return fake


async def test_banks_become_connections_of_their_provider_with_safe_names(
    db_url, make_dashboards_app, clock
):
    fake = sample()
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as http, client_for(fake) as client:
        finance = lunchflow_collector()
        counts = await finance.collect(client, app.state.dashboards.sessions, clock.now)
        shown = (await http.get(ACCOUNTS_URL)).text

    assert counts["calls"] == 1 + 2 * 4
    links = await scalar(
        db_url,
        "SELECT string_agg(provider || ':' || ref || ':' || source || ':' || status || ':' || "
        "coalesce(display_name, '-'), ',' ORDER BY ref) FROM finance.connection",
    )
    # the bank without a currency anywhere is skipped, so it has no connection
    assert links == "lloyds:lf-77:lunchflow:ok:-,revolut:lf-88:lunchflow:ok:-"
    rows = await scalar(
        db_url,
        "SELECT string_agg(provider || ':' || name || ':' || currency || ':' || balance || ':' || "
        "coalesce(mask_last4, '-'), ',' ORDER BY external_id) FROM finance.account",
    )
    assert rows == (
        "lloyds:Lloyds Bank · GBP:GBP:123456:-,"
        "revolut:Revolut · GBP:GBP:123456:1234,"
        "revolut:Revolut · EUR:EUR:1000:1234"
    )
    assert counts["skipped"] == 1
    for place in (shown, await scalar(db_url, "SELECT string_agg(name, ',') FROM finance.account")):
        assert IBAN_NAME not in place
        assert "TEST1234" not in place
    assert '"source":"lunchflow"' in shown.replace(" ", "")
    # all of the answer is kept: it covers about two years, not the 100 days of a from/to filter
    assert await scalar(db_url, "SELECT count(*) FROM finance.transaction") == 5
    assert fake.keys_seen
    assert set(fake.keys_seen) == {fake.KEY}
    assert all(c[0] == "GET" and c[1] == "www.lunchflow.app" for c in fake.calls)
    tx = await scalar(
        db_url,
        "SELECT amount::text || ':' || category || ':' || pending::text FROM finance.transaction "
        "WHERE external_id = 'tx_2'",
    )
    assert tx == "-1234:groceries:false"


async def test_no_date_filter_is_sent_and_raw_is_asked_for_the_balance_only(
    db_url, make_dashboards_app, clock
):
    fake = sample()
    fake.honour_dates = True
    app = make_dashboards_app(db_url)
    async with running(app, AUTH), client_for(fake) as client:
        await lunchflow_collector().collect(client, app.state.dashboards.sessions, clock.now)
    sent = [c[3] for c in fake.calls if c[2].endswith("/transactions")]
    assert sent
    assert all(p == {"include_pending": "true", "include_raw": "true"} for p in sent)
    balance_calls = [c[3] for c in fake.calls if c[2].endswith("/balance")]
    assert all(p == {"include_raw": "true"} for p in balance_calls)
    assert await scalar(db_url, "SELECT count(*) FROM finance.transaction") == 5


async def test_it_reads_a_few_times_a_day_and_dedupes_by_id_and_drops_a_vanished_hold(
    db_url, make_dashboards_app, clock
):
    fake = sample()
    app = make_dashboards_app(db_url)
    async with running(app, AUTH), client_for(fake) as client:
        sessions = app.state.dashboards.sessions
        finance = lunchflow_collector()
        await finance.collect(client, sessions, clock.now)
        clock.now += timedelta(hours=5)
        quiet = await finance.collect(client, sessions, clock.now)
        fake.txs["501"] = [
            lf_tx("tx_1", "2026-11-20", -4.5),
            lf_tx("tx_2", "2026-11-18", -12.34, "Tesco Express"),
            lf_tx("tx_4", "2026-11-22", -8.0, "Bike Hire"),  # the hold came back posted, new id
        ]
        clock.now += timedelta(hours=2)
        again = await finance.collect(client, sessions, clock.now)

    assert quiet["calls"] == 0
    assert (again["added"], again["updated"] >= 1) == (0, True)
    row = await scalar(
        db_url,
        "SELECT external_id || ':' || pending::text || ':' || declined::text "
        "FROM finance.transaction WHERE amount = -800",
    )
    assert row == "tx_4:false:false"  # the hold settled under a new id: one row, not two
    assert await scalar(db_url, "SELECT count(*) FROM finance.transaction WHERE amount = -800") == 1
    ones = "SELECT count(*) FROM finance.transaction WHERE external_id = 'tx_1'"
    assert await scalar(db_url, ones) == 1


async def test_a_consent_that_ended_needs_attention_and_comes_back_when_renewed(
    db_url, make_dashboards_app, clock
):
    fake = sample()
    fake.accounts[0]["status"] = "EXPIRED"
    app = make_dashboards_app(db_url)
    async with running(app, AUTH), client_for(fake) as client:
        sessions = app.state.dashboards.sessions
        finance = lunchflow_collector()
        await finance.collect(client, sessions, clock.now)
        first = await scalar(
            db_url,
            "SELECT status || ':' || last_error FROM finance.connection WHERE provider = 'lloyds'",
        )
        fake.accounts[0]["status"] = "ACTIVE"
        clock.now += timedelta(hours=7)
        await finance.collect(client, sessions, clock.now)

    assert first == "needs_reconsent:consent"
    assert (
        await scalar(db_url, "SELECT status FROM finance.connection WHERE provider = 'lloyds'")
        == "ok"
    )


async def test_a_bank_answering_forbidden_is_that_banks_consent_not_the_key(
    db_url, make_dashboards_app, clock
):
    fake = sample()
    for account in ("601", "602"):
        fake.failures[f"/api/v1/accounts/{account}/balance"] = json_response({"error": "gone"}, 403)
    app = make_dashboards_app(db_url)
    async with running(app, AUTH), client_for(fake) as client:
        await lunchflow_collector().collect(client, app.state.dashboards.sessions, clock.now)

    status = "SELECT status FROM finance.connection WHERE provider = 'PROVIDER'"
    assert await scalar(db_url, status.replace("PROVIDER", "revolut")) == "needs_reconsent"
    assert await scalar(db_url, status.replace("PROVIDER", "lloyds")) == "ok"


async def test_a_refused_key_marks_every_bank_and_waits(db_url, make_dashboards_app, clock):
    fake = sample()
    app = make_dashboards_app(db_url)
    async with running(app, AUTH), client_for(fake) as client:
        sessions = app.state.dashboards.sessions
        finance = lunchflow_collector()
        await finance.collect(client, sessions, clock.now)
        finance._key = type(finance._key)("wrong")
        clock.now += timedelta(hours=7)
        with pytest.raises(UpstreamError) as raised:
            await finance.collect(client, sessions, clock.now)
        waiting = await finance.collect(client, sessions, clock.now + timedelta(minutes=5))

    assert raised.value.kind == "auth"
    assert waiting["calls"] == 0
    states = await scalar(
        db_url, "SELECT string_agg(DISTINCT status || last_error, ',') FROM finance.connection"
    )
    assert states == "needs_reconsentauth"


async def test_a_redirect_is_never_followed_and_the_key_is_not_forwarded(
    db_url, make_dashboards_app, clock
):
    seen: list[tuple[str, str | None]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append((request.url.host, request.headers.get("x-api-key")))
        return httpx.Response(308, headers={"location": "https://evil.example/api/v1/accounts"})

    app = make_dashboards_app(db_url)
    async with running(app, AUTH), client_for(handler) as client:
        with pytest.raises(UpstreamError) as raised:
            await lunchflow_collector().collect(client, app.state.dashboards.sessions, clock.now)

    assert raised.value.kind == "bad_status"
    assert [host for host, _ in seen] == ["www.lunchflow.app"]


MANUAL = (
    "INSERT INTO finance.connection (id, provider, ref, status, manual, display_name, brand_bg, "
    "brand_fg) VALUES ('00000000-0000-4000-8000-0000000000bb', 'lloyds', 'manualref', 'ok', true, "
    "'Lloyds', '#006a4d', '#ffffff')",
    "INSERT INTO finance.account (id, connection_id, provider, external_id, name, currency, "
    "balance, balance_at, kind, backfill_done) VALUES (gen_random_uuid(), "
    "'00000000-0000-4000-8000-0000000000bb', 'lloyds', 'manual-1', 'Typed by hand', 'GBP', 99900, "
    "now(), 'current', true)",
)


async def test_a_manual_bank_is_taken_over_and_a_new_manual_one_is_refused(
    db_url, make_dashboards_app, clock
):
    await execute(db_url, *MANUAL)
    fake = sample()
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as http, client_for(fake) as client:
        await lunchflow_collector().collect(client, app.state.dashboards.sessions, clock.now)
        refused = await http.post(
            "/api/dashboards/v1/finance/manual/connections", json={"provider": "lloyds"}
        )

    assert refused.status_code == 422
    count = "SELECT count(*) FROM finance.connection WHERE provider = 'lloyds'"
    assert await scalar(db_url, count) == 1
    kept = await scalar(
        db_url,
        "SELECT archived::text || ':' || balance FROM finance.account "
        "WHERE external_id = 'manual-1'",
    )
    assert kept == "true:99900"
    total = await scalar(
        db_url,
        "SELECT sum(balance) FROM finance.account WHERE provider = 'lloyds' AND NOT archived",
    )
    assert total == 123456  # only the connector's balance counts


async def test_a_connector_bank_is_not_stale_after_a_day_but_is_after_two(
    db_url, make_dashboards_app, clock
):
    fake = sample()
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as http, client_for(fake) as client:
        await lunchflow_collector().collect(client, app.state.dashboards.sessions, clock.now)
        clock.now += timedelta(hours=20)
        fresh = (await http.get(ACCOUNTS_URL)).json()
        clock.now += timedelta(hours=20)
        old = (await http.get(ACCOUNTS_URL)).json()

    assert {c["stale"] for c in fresh["connections"]} == {False}
    assert {c["stale"] for c in old["connections"]} == {True}


async def test_a_connector_bank_read_fine_but_with_no_new_lines_says_since_when(
    db_url, make_dashboards_app, clock
):
    """Seen 2026-12-04: the connector answered without error, but its feed from two banks had
    stopped, so payments were missing with nothing on the page to say why."""
    fake = sample()
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as http, client_for(fake) as client:
        clock.now += timedelta(hours=1)  # Revolut's newest line is now 3 days 1 hour old
        await lunchflow_collector().collect(client, app.state.dashboards.sessions, clock.now)
        shown = (await http.get(ACCOUNTS_URL)).json()

    links = {c["provider"]: c for c in shown["connections"]}
    assert links["revolut"]["stale"] is False  # the read itself is fresh
    assert links["revolut"]["newest_line_at"] == "2026-11-19T12:00:00Z"
    assert links["revolut"]["quiet_since"] == "2026-11-19T12:00:00Z"
    assert links["lloyds"]["newest_line_at"] == "2026-11-21T12:00:00Z"
    assert links["lloyds"]["quiet_since"] is None
    await execute(db_url, "UPDATE finance.connection SET status = 'needs_reconsent'")
    async with running(make_dashboards_app(db_url), AUTH) as http:
        ended = (await http.get(ACCOUNTS_URL)).json()
    # a bank that needs consent already says so: no second, quieter reason
    assert {c["quiet_since"] for c in ended["connections"]} == {None}


async def test_the_owners_own_map_and_unknown_banks(db_url, make_dashboards_app, clock):
    fake = sample()
    app = make_dashboards_app(db_url)
    own = parse_provider_map('{"example credit": "my-union"}')
    async with running(app, AUTH), client_for(fake) as client:
        fake.balances["701"] = {"balance": {"amount": 55.5, "currency": "GBP"}}
        await lunchflow_collector(own).collect(client, app.state.dashboards.sessions, clock.now)
    assert (
        await scalar(db_url, "SELECT count(*) FROM finance.connection WHERE provider = 'my-union'")
        == 1
    )
    assert provider_for("Some New Bank Ltd", {}) == "some-new-bank-ltd"
    assert provider_for("Lloyds Business", {}) == "lloyds"
    assert provider_for("Revolut", own) == "revolut"
    assert parse_provider_map("not json") == {}
    assert parse_provider_map("[1]") == {}
    assert parse_provider_map('{"a": "Bad Id", "": "x", "b": 3}') == {}
    assert secret_like("GB00TEST12345678901234")
    assert secret_like("1234 5678 9012")
    assert not secret_like("Account 1")
    assert not secret_like(5)
    assert transaction_id("tx_1") == "tx_1"
    assert transaction_id("a b/c").startswith("h")
    assert transaction_id(42) == "42"
    for bad in (True, None, ""):
        with pytest.raises(UpstreamError):
            transaction_id(bad)


async def test_a_rate_limit_pauses_and_nothing_private_reaches_the_log(
    db_url, make_dashboards_app, clock, caplog
):
    caplog.set_level(logging.DEBUG)
    sentinel = "TEXT-SENTINEL-6612"
    fake = sample()
    fake.txs["501"] = [lf_tx("tx_s", "2026-11-20", -76543.21, sentinel)]
    state = {"limited": 0}
    original = fake.__call__

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/transactions") and state["limited"] == 0:
            state["limited"] = 1
            body = {"error": sentinel + FakeLunchFlow.KEY}
            return json_response(body, 429, {"retry-after": "90"})
        return original(request)

    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as http, client_for(handler) as client:
        manager = CollectorManager(
            app.state.dashboards,
            [lunchflow_collector()],
            client,
            clock,
            interval=1,
            lock_key=FINANCE_LOCK_KEY,
        )
        await manager.tick()
        clock.now += timedelta(hours=7)
        await manager.tick()
        await http.get(ACCOUNTS_URL)

    limited = [r for r in caplog.records if getattr(r, "event", "") == "collector.upstream_error"]
    assert [(r.kind, r.paused_s) for r in limited] == [("rate_limited", 90)]
    joined = "\n".join(f"{r.getMessage()} {vars(r)}" for r in caplog.records)
    for leaked in (sentinel, FakeLunchFlow.KEY, IBAN_NAME, "76543", "TEST1234"):
        assert leaked not in joined


def only_lloyds(raw: dict | None = None, amount: str = "437.03") -> FakeLunchFlow:
    fake = FakeLunchFlow(
        [lf_account(501, 77, "Lloyds Personal", "Account 1")],
        {"501": [lf_tx("tx_1", "2026-11-20", -4.5)]},
    )
    body: dict = {"balance": {"amount": float(amount), "currency": "GBP"}}
    if raw is not None:
        body["raw"] = raw
    fake.balances["501"] = body
    return fake


def gocardless(*balances: tuple[str, str, bool]) -> dict:
    return {
        "gocardless": {
            "balances": [
                {
                    "balanceAmount": {"amount": amount, "currency": "GBP"},
                    "balanceType": kind,
                    "creditLimitIncluded": included,
                }
                for kind, amount, included in balances
            ]
        }
    }


ACCOUNT_STATE = (
    "SELECT balance::text || ':' || balance_basis || ':' || coalesce(available_amount::text, '-') "
    "FROM finance.account WHERE provider = 'lloyds'"
)


async def read_once(db_url, make_dashboards_app, clock, fake):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as http, client_for(fake) as client:
        await lunchflow_collector().collect(client, app.state.dashboards.sessions, clock.now)
        return (await http.get(ACCOUNTS_URL)).json()["accounts"][0]


async def test_a_booked_balance_without_the_credit_limit_is_the_ledger(
    db_url, make_dashboards_app, clock
):
    raw = gocardless(("interimAvailable", "437.03", True), ("interimBooked", "-1500.12", False))
    shown = await read_once(db_url, make_dashboards_app, clock, only_lloyds(raw))
    assert await scalar(db_url, ACCOUNT_STATE) == "-150012:ledger:43703"
    assert (shown["balance"], shown["balance_basis"]) == (-150012, "ledger")


async def test_a_booked_balance_that_includes_the_limit_is_not_a_ledger(
    db_url, make_dashboards_app, clock
):
    raw = gocardless(("interimBooked", "437.03", True), ("closingBooked", "-1500.12", False))
    await read_once(db_url, make_dashboards_app, clock, only_lloyds(raw))
    assert await scalar(db_url, ACCOUNT_STATE) == "-150012:ledger:43703"  # the closing one


async def test_an_untyped_figure_is_the_ledger_balance_by_default(
    db_url, make_dashboards_app, clock
):
    shown = await read_once(db_url, make_dashboards_app, clock, only_lloyds())
    assert await scalar(db_url, ACCOUNT_STATE) == "43703:ledger:43703"
    assert (shown["balance_basis"], shown["available_minor"]) == ("ledger", 43703)
    assert shown["figure_includes_overdraft"] is False


async def test_only_a_typed_available_balance_is_marked_available(
    db_url, make_dashboards_app, clock
):
    raw = gocardless(("interimAvailable", "437.03", True))
    shown = await read_once(db_url, make_dashboards_app, clock, only_lloyds(raw))
    assert await scalar(db_url, ACCOUNT_STATE) == "43703:available:43703"
    assert (shown["balance_basis"], shown["available_minor"]) == ("available", 43703)


async def test_an_overdraft_limit_changes_no_balance_unless_the_figure_includes_it(
    db_url, make_dashboards_app, clock
):
    fake = only_lloyds()
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as http, client_for(fake) as client:
        sessions = app.state.dashboards.sessions
        finance = lunchflow_collector()
        await finance.collect(client, sessions, clock.now)
        account = (await http.get(ACCOUNTS_URL)).json()["accounts"][0]
        target = f"{ACCOUNTS_URL}/{account['id']}"
        patched = await http.patch(target, json={"overdraft_limit": 190_000})
        plain = await scalar(db_url, ACCOUNT_STATE)
        switched = await http.patch(target, json={"figure_includes_overdraft": True})
        first = await scalar(db_url, ACCOUNT_STATE)
        clock.now += timedelta(hours=7)
        await finance.collect(client, sessions, clock.now)
        again = await scalar(db_url, ACCOUNT_STATE)
        off = await http.patch(target, json={"figure_includes_overdraft": False})
        last = await scalar(db_url, ACCOUNT_STATE)
        refused = await http.patch(target, json={"figure_includes_overdraft": None})

    assert patched.status_code == 200
    assert plain == "43703:ledger:43703"  # a limit is a limit: the balance stays
    assert patched.json()["available_minor"] == 43703 + 190_000
    assert switched.json()["balance_basis"] == "derived"
    assert first == again == "-146297:derived:43703"  # 437.03 less a 1,900 limit
    assert off.json()["figure_includes_overdraft"] is False
    assert last == "43703:ledger:43703"
    assert refused.status_code == 422


async def test_a_settled_line_with_a_new_id_takes_over_its_hold_and_the_rest_are_dropped(
    db_url, make_dashboards_app, clock
):
    fake = FakeLunchFlow(
        [lf_account(501, 77, "Lloyds Personal", "Account 1")],
        {
            "501": [
                lf_tx("p1", "2026-11-21", -8.0, "Bike Hire", pending=True),
                lf_tx("q1", "2026-11-21", -9.0, "Corner Cafe", pending=True),
            ]
        },
    )
    app = make_dashboards_app(db_url)
    async with running(app, AUTH), client_for(fake) as client:
        sessions = app.state.dashboards.sessions
        finance = lunchflow_collector()
        await finance.collect(client, sessions, clock.now)
        held = await scalar(
            db_url, "SELECT id::text FROM finance.transaction WHERE external_id = 'p1'"
        )
        fake.txs["501"] = [
            lf_tx("s1", "2026-11-23", -8.0, "BIKE HIRE LTD"),
            lf_tx("r1", "2026-11-20", -9.5, "Corner Cafe"),
        ]
        clock.now += timedelta(hours=7)
        counts = await finance.collect(client, sessions, clock.now)

    assert counts["added"] == 1  # r1 only
    settled = await scalar(
        db_url,
        "SELECT id::text || ':' || pending::text FROM finance.transaction WHERE external_id = 's1'",
    )
    assert settled == f"{held}:false"  # the same row, settled in place
    dropped = await scalar(
        db_url,
        "SELECT pending::text || declined::text FROM finance.transaction WHERE external_id = 'q1'",
    )
    assert dropped == "falsetrue"
    assert await scalar(db_url, "SELECT count(*) FROM finance.transaction") == 3


LEAKY = "OWNER-SENTINEL-9035"
ATTENTION_URL = "/api/dashboards/v1/finance/attention"
SUMMARY_URL = "/api/dashboards/v1/finance/summary"


def with_raw(row: dict, **raw: object) -> dict:
    return {**row, "raw": {"gocardless": {"ownerName": LEAKY, "scan": LEAKY, **raw}}}


async def test_one_odd_row_is_skipped_and_a_null_id_gets_a_stable_key(
    db_url, make_dashboards_app, clock
):
    nameless = lf_tx("x", "2026-11-21", -8.0, "Bike Hire", pending=True)
    nameless["id"] = None
    fake = sample()
    fake.txs["501"] = [
        nameless,
        {**lf_tx("bad_date", "x", -1.0), "date": None},
        {**lf_tx("bad_amount", "2026-11-20", -1.0), "amount": "much"},
        "not a row",
        lf_tx("tx_1", "2026-11-20", -4.5),
    ]
    app = make_dashboards_app(db_url)
    async with running(app, AUTH), client_for(fake) as client:
        sessions = app.state.dashboards.sessions
        finance = lunchflow_collector()
        counts = await finance.collect(client, sessions, clock.now)
        clock.now += timedelta(hours=7)
        again = await finance.collect(client, sessions, clock.now)

    assert counts["skipped"] >= 3  # three rows, plus the account without a currency
    ids = await scalar(
        db_url,
        "SELECT string_agg(t.external_id, ',' ORDER BY t.external_id) FROM finance.transaction t "
        "JOIN finance.account a ON a.id = t.account_id WHERE a.external_id = 'lf-501'",
    )
    assert ids is not None
    first, _, second = str(ids).partition(",")
    assert second == "tx_1"
    assert first.startswith("n")
    assert again["added"] == 0  # the same synthetic key: nothing new


async def test_a_settled_line_replaces_a_pending_one_that_had_no_id(
    db_url, make_dashboards_app, clock
):
    nameless = lf_tx("x", "2026-11-21", -8.0, "Bike Hire", pending=True)
    nameless["id"] = None
    fake = sample()
    fake.txs["501"] = [nameless]
    app = make_dashboards_app(db_url)
    async with running(app, AUTH), client_for(fake) as client:
        sessions = app.state.dashboards.sessions
        finance = lunchflow_collector()
        await finance.collect(client, sessions, clock.now)
        fake.txs["501"] = [lf_tx("real_1", "2026-11-22", -8.0, "Bike Hire")]
        clock.now += timedelta(hours=7)
        await finance.collect(client, sessions, clock.now)

    rows = await scalar(
        db_url,
        "SELECT string_agg(t.external_id || ':' || t.pending::text, ',') "
        "FROM finance.transaction t JOIN finance.account a ON a.id = t.account_id "
        "WHERE a.external_id = 'lf-501'",
    )
    assert rows == "real_1:false"


async def test_one_account_failing_does_not_stop_the_others_and_all_failing_is_an_error(
    db_url, make_dashboards_app, clock
):
    fake = sample()
    fake.failures["/api/v1/accounts/601/transactions"] = json_response({"oops": 1})
    app = make_dashboards_app(db_url)
    async with running(app, AUTH), client_for(fake) as client:
        sessions = app.state.dashboards.sessions
        counts = await lunchflow_collector().collect(client, sessions, clock.now)
        stored = await scalar(
            db_url, "SELECT string_agg(external_id, ',' ORDER BY external_id) FROM finance.account"
        )
        fake.failures = {
            f"/api/v1/accounts/{account}/balance": json_response({}, 500)
            for account in ("501", "601", "602", "701")
        }
        clock.now += timedelta(hours=7)
        with pytest.raises(UpstreamError):
            await lunchflow_collector().collect(client, sessions, clock.now)

    assert counts["failed"] == 1
    assert stored == "lf-501,lf-602"  # 601 failed; 701 has no currency anywhere


async def test_a_big_answer_with_raw_is_not_refused_and_raw_is_read_for_mcc_and_creditor_only(
    db_url, make_dashboards_app, clock
):
    pad = "x" * 600
    rows = [
        with_raw(
            lf_tx(f"big_{n}", "2026-11-20", -1.0, "Shop", pending=False),
            remittanceInformationUnstructured=pad,
        )
        for n in range(4000)
    ]
    rows[0] = with_raw(
        lf_tx("mcc_1", "2026-11-19", -3.0, "Corner Shop"), merchantCategoryCode="5411"
    )
    rows[1] = with_raw(
        {**lf_tx("cred_1", "2026-11-18", -40.0, ""), "merchant": None},
        creditorName="Acme Landlord Ltd",
        resourceId=LEAKY,
    )
    fake = sample()
    fake.txs["501"] = rows
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as http, client_for(fake) as client:
        await lunchflow_collector().collect(client, app.state.dashboards.sessions, clock.now)
        shown = (await http.get(ACCOUNTS_URL)).text
        mcc = await scalar(
            db_url,
            "SELECT category_code || ':' || category FROM finance.transaction "
            "WHERE external_id = 'mcc_1'",
        )
        creditor = await scalar(
            db_url,
            "SELECT counterparty || ':' || category FROM finance.transaction "
            "WHERE external_id = 'cred_1'",
        )
        stored_text = await scalar(
            db_url,
            "SELECT (SELECT count(*) FROM finance.transaction t WHERE t::text LIKE '%SENTINEL%') + "
            "(SELECT count(*) FROM finance.account a WHERE a::text LIKE '%SENTINEL%') + "
            "(SELECT count(*) FROM finance.connection c WHERE c::text LIKE '%SENTINEL%')",
        )

    assert mcc == "5411:groceries"
    assert creditor == "Acme Landlord Ltd:housing_utilities"  # merchant rules first
    assert stored_text == 0
    assert LEAKY not in shown
    assert await scalar(db_url, "SELECT count(*) FROM finance.transaction") >= 4000


async def test_an_unknown_ledger_is_left_out_of_totals_and_asks_for_the_limit(
    db_url, make_dashboards_app, clock
):
    fake = only_lloyds(gocardless(("interimAvailable", "437.03", True)))
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as http, client_for(fake) as client:
        sessions = app.state.dashboards.sessions
        finance = lunchflow_collector()
        await finance.collect(client, sessions, clock.now)
        shown = (await http.get(ACCOUNTS_URL)).json()
        summary = (await http.get(SUMMARY_URL)).json()
        asked = (await http.get(ATTENTION_URL)).json()["items"]
        account = shown["accounts"][0]
        await http.patch(f"{ACCOUNTS_URL}/{account['id']}", json={"overdraft_limit": 0})
        known = (await http.get(ACCOUNTS_URL)).json()["accounts"][0]
        summary_after = (await http.get(SUMMARY_URL)).json()
        asked_after = (await http.get(ATTENTION_URL)).json()["items"]

    assert (account["balance_basis"], account["balance_derived"]) == ("available", False)
    assert account["display_balance_minor"] is None
    assert account["available_minor"] == 43703
    line = summary["currencies"][0]
    assert (line["balance"], line["balance_complete"], summary["display"]["complete"]) == (
        0,
        False,
        False,
    )
    (item,) = [i for i in asked if i["kind"] == "overdrawn"]
    assert "available funds" in item["title"]
    assert "0 if there is none" in item["title"]
    assert (known["balance_basis"], known["balance_derived"], known["balance"]) == (
        "derived",
        True,
        43703,
    )  # a limit of 0: what is reported is the ledger
    assert summary_after["currencies"][0]["balance"] == 43703
    assert summary_after["currencies"][0]["balance_complete"] is True
    assert not [i for i in asked_after if i["kind"] == "overdrawn"]


MANUAL_LIMIT = (
    "INSERT INTO finance.account (id, connection_id, provider, external_id, name, currency, "
    "balance, balance_at, kind, backfill_done, overdraft_limit_override) VALUES "
    "(gen_random_uuid(), '00000000-0000-4000-8000-0000000000bb', 'lloyds', 'manual-1', "
    "'Typed by hand', 'GBP', 99900, now(), 'current', true, 190000)"
)


async def test_the_overdraft_limit_of_the_manual_account_is_carried_over_on_takeover(
    db_url, make_dashboards_app, clock
):
    await execute(db_url, MANUAL[0], MANUAL_LIMIT)
    fake = only_lloyds()
    app = make_dashboards_app(db_url)
    async with running(app, AUTH), client_for(fake) as client:
        await lunchflow_collector().collect(client, app.state.dashboards.sessions, clock.now)

    state = await scalar(
        db_url,
        "SELECT balance::text || ':' || balance_basis || ':' || overdraft_limit_override::text "
        "FROM finance.account WHERE external_id = 'lf-501'",
    )
    assert state == "43703:ledger:190000"  # the limit is carried; the figure is the ledger


async def test_a_skipped_row_names_its_field_and_json_type_but_never_a_value(
    db_url, make_dashboards_app, clock, caplog
):
    caplog.set_level(logging.DEBUG)
    sentinel = "VALUE-SENTINEL-2291"
    fake = sample()
    fake.txs["501"] = [
        {**lf_tx("a", "2026-11-20", -1.0), "date": None},
        {**lf_tx("b", "2026-11-20", -1.0), "amount": sentinel},
        {**lf_tx("c", "2026-11-20", -1.0), "amount": True},
        sentinel,
        lf_tx("ok", "2026-11-20", -4.5),
    ]
    app = make_dashboards_app(db_url)
    async with running(app, AUTH), client_for(fake) as client:
        await lunchflow_collector().collect(client, app.state.dashboards.sessions, clock.now)

    skipped = {
        (r.field, r.json_type): r.count
        for r in caplog.records
        if getattr(r, "event", "") == "finance.lunchflow_rows_skipped"
    }
    assert skipped == {
        ("date", "null"): 1,
        ("amount", "string"): 1,
        ("amount", "boolean"): 1,
        ("row", "string"): 1,
    }
    assert sentinel not in "\n".join(f"{r.getMessage()} {vars(r)}" for r in caplog.records)


async def test_a_failing_account_is_logged_by_kind_only(db_url, make_dashboards_app, clock, caplog):
    caplog.set_level(logging.DEBUG)
    fake = sample()
    fake.failures["/api/v1/accounts/601/transactions"] = json_response({"oops": 1})
    app = make_dashboards_app(db_url)
    async with running(app, AUTH), client_for(fake) as client:
        await lunchflow_collector().collect(client, app.state.dashboards.sessions, clock.now)

    (failed,) = [
        r for r in caplog.records if getattr(r, "event", "") == "finance.lunchflow_account_failed"
    ]
    assert (failed.account, failed.kind, failed.status) == ("601", "bad_json", 200)


TODAY_URL = "/api/dashboards/v1/today?scope=money"


async def test_the_money_page_never_presents_available_funds_as_owned_money(
    db_url, make_dashboards_app, clock
):
    fake = sample()
    fake.accounts = [
        lf_account(501, 77, "Lloyds Personal", "Account 1"),
        lf_account(601, 88, "Revolut", "Main"),
    ]
    for key, amount in (("501", "437.03"), ("601", "20.00")):  # typed available funds only
        fake.balances[key] = {
            "balance": {"amount": float(amount), "currency": "GBP"},
            "raw": gocardless(("interimAvailable", amount, True)),
        }
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as http, client_for(fake) as client:
        sessions = app.state.dashboards.sessions
        await lunchflow_collector().collect(client, sessions, clock.now)
        before = (await http.get(TODAY_URL)).json()
        accounts = (await http.get(ACCOUNTS_URL)).json()["accounts"]
        lloyds = next(a for a in accounts if a["provider"] == "lloyds")
        await http.patch(f"{ACCOUNTS_URL}/{lloyds['id']}", json={"overdraft_limit": 190_000})
        after = (await http.get(TODAY_URL)).json()

    def facts(body: dict, provider: str) -> dict:
        return next(r["facts"] for r in body["today"] if r["facts"]["provider"] == provider)

    # both banks report available funds only: nothing is owned money yet
    assert facts(before, "lloyds")["balances"] == []
    assert facts(before, "lloyds")["available"] == [{"currency": "GBP", "amount": 43703}]
    assert facts(before, "lloyds")["unknown_accounts"] == 1
    assert facts(before, "lloyds")["source"] == "lunchflow"
    assert before["summary"]["facts"]["complete"] is False
    assert before["summary"]["facts"]["total"] == 0
    # a limit makes the Lloyds ledger known (437.03 less 1,900.00); Revolut is still unknown
    assert facts(after, "lloyds")["balances"] == [{"currency": "GBP", "amount": -146297}]
    assert facts(after, "lloyds")["available"] == []
    assert facts(after, "lloyds")["unknown_accounts"] == 0
    assert facts(after, "revolut")["unknown_accounts"] == 1
    assert after["summary"]["facts"]["complete"] is False
    assert after["summary"]["facts"]["total"] == -146297
