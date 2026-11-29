"""The Starling and Wise collectors against a real Postgres and each bank faked in the shapes of
its documentation: accounts, pots, pagination, incremental sync, the history walk and its resume,
refused tokens, rate limits, the manual takeover and what never reaches a log."""

import logging
from datetime import timedelta

import httpx
import pytest
from pydantic import SecretStr

from src.core.http import UpstreamError
from src.dashboards.collectors.manager import FINANCE_LOCK_KEY, CollectorManager
from tests.banks_support import (
    ACCOUNT,
    GOAL,
    STARLING_KEY,
    WISE_KEY,
    FakeStarling,
    FakeWise,
    activity,
    sl_item,
    starling_collector,
    when,
    wise_collector,
)
from tests.collectors_support import json_response
from tests.dashboards_support import AUTH, execute, running, scalar
from tests.finance_support import drive

pytestmark = pytest.mark.anyio

CURSOR = "SELECT backfilled_from FROM finance.account WHERE kind = 'current'"
NO_MASK = "SELECT mask_last4 IS NULL FROM finance.account WHERE kind = 'current'"
MANUAL_URL = "/api/dashboards/v1/finance/manual/connections"


def client_for(handler):
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


STARLING_ITEMS = [
    sl_item("a0000000-0000-4000-8000-000000000001", when(11, 20), 450, name="Corner Cafe"),
    sl_item(
        "a0000000-0000-4000-8000-000000000002",
        when(11, 18),
        1234,
        name="Tesco Express",
        category="SHOPPING",
    ),
    sl_item(
        "a0000000-0000-4000-8000-000000000003",
        when(11, 15),
        250_000,
        out=False,
        name="Globex Ltd",
        category="INCOME",
        source="FASTER_PAYMENTS_IN",
        kind="SENDER",
        reference="Salary",
    ),
    sl_item(
        "a0000000-0000-4000-8000-000000000004",
        when(11, 14),
        999,
        status="DECLINED",
        name="Gadget Shop",
        category="SHOPPING",
    ),
    sl_item(
        "a0000000-0000-4000-8000-000000000005",
        when(11, 10),
        5_000,
        name=None,
        reference=None,
        category="SAVING",
        kind="CATEGORY",
        source="INTERNAL_TRANSFER",
    ),
    sl_item(
        "a0000000-0000-4000-8000-000000000006",
        when(11, 21),
        800,
        status="PENDING",
        name="Bike Hire",
        category="TRANSPORT",
        currency="GBP",
        source_amount=("EUR", 920),
    ),
    sl_item("a0000000-0000-4000-8000-000000000007", when(7, 10), 3_300, name="Old Bakery"),
    sl_item("a0000000-0000-4000-8000-000000000008", when(4, 5), 12_000, name="Spring Garage"),
]


def sql_tx(uid: str, column: str) -> str:
    return "SELECT COLUMN FROM finance.transaction WHERE external_id = 'UID'".replace(
        "COLUMN", column
    ).replace("UID", uid)


async def test_starling_reads_accounts_pots_the_feed_and_walks_back_to_the_opening_date(
    db_url, make_dashboards_app, clock
):
    fake = FakeStarling(STARLING_ITEMS)
    app = make_dashboards_app(db_url)
    async with running(app, AUTH), client_for(fake) as client:
        finance = starling_collector(clock)
        results = await drive(finance, client, app.state.dashboards.sessions, clock, 6)

    assert [r["calls"] for r in results] == [1, 1, 1, 1, 0, 0]
    assert results[0]["accounts"] == 3  # the account and its two pots; the loan is left out
    account = await scalar(
        db_url,
        "SELECT balance::text || ':' || overdraft_limit::text || ':' || mask_last4 || ':' || kind"
        " || ':' || label FROM finance.account WHERE external_id = 'ACCOUNT'".replace(
            "ACCOUNT", ACCOUNT
        ),
    )
    assert account == "125050:50000:5678:current:Personal"  # effective, without the spaces
    pot = await scalar(
        db_url,
        "SELECT p.goal_amount::text || ':' || p.balance::text || ':' || p.kind || ':' || "
        "(p.parent_account_id = a.id)::text FROM finance.account p JOIN finance.account a "
        "ON a.external_id = 'ACCOUNT' WHERE p.external_id = 'GOAL'".replace(
            "ACCOUNT", ACCOUNT
        ).replace("GOAL", GOAL),
    )
    assert pot == "200000:45000:pot:true"
    assert await scalar(db_url, "SELECT count(*) FROM finance.transaction") == 8
    assert await scalar(db_url, "SELECT backfill_done FROM finance.account WHERE kind = 'current'")
    feed = fake.feed_calls()
    assert [("changesSince" in c[3]) for c in feed] == [True, False, False]
    assert all(c[0] == "GET" and c[1] == "api.starlingbank.com" for c in fake.calls)
    # oldest window ended at the opening date: the last item (April) was reached
    assert await scalar(db_url, sql_tx("a0000000-0000-4000-8000-000000000008", "amount")) == -12000


async def test_starling_rows_status_category_and_money(db_url, make_dashboards_app, clock):
    fake = FakeStarling(STARLING_ITEMS[:6])
    app = make_dashboards_app(db_url)
    async with running(app, AUTH), client_for(fake) as client:
        await drive(starling_collector(clock), client, app.state.dashboards.sessions, clock, 2)

    async def row(n: int) -> str:
        return await scalar(
            db_url,
            "SELECT amount::text || '|' || category || '|' || pending::text || '|' || "
            "declined::text || '|' || internal_transfer::text || '|' || "
            "coalesce(original_amount::text || original_currency, '-') FROM finance.transaction "
            "WHERE external_id = 'a0000000-0000-4000-8000-00000000000N'".replace("N", str(n)),
        )

    assert await row(1) == "-450|eating_out|false|false|false|-"
    assert await row(2) == "-1234|groceries|false|false|false|-"  # the merchant rule wins
    assert await row(3) == "250000|income|false|false|false|-"
    assert (await row(4)).startswith("-999|shopping|false|true|")  # declined, never pending
    assert await row(5) == "-5000|transfers|false|false|true|-"  # between own spaces
    assert await row(6) == "-800|transport|true|false|false|-920EUR"
    cp = await scalar(db_url, sql_tx("a0000000-0000-4000-8000-000000000001", "counterparty"))
    assert cp == "Corner Cafe"


async def test_starling_pending_settles_and_incremental_sync_uses_changes_since(
    db_url, make_dashboards_app, clock
):
    uid = "a0000000-0000-4000-8000-000000000009"
    fake = FakeStarling([sl_item(uid, when(11, 21), 800, status="PENDING", name="Bike Hire")])
    app = make_dashboards_app(db_url)
    async with running(app, AUTH), client_for(fake) as client:
        sessions = app.state.dashboards.sessions
        finance = starling_collector(clock)
        await drive(finance, client, sessions, clock, 2)
        assert await scalar(db_url, sql_tx(uid, "pending")) is True
        fake.items[0] = sl_item(uid, when(11, 21), 800, status="SETTLED", name="Bike Hire")
        fake.items[0]["updatedAt"] = "2026-11-22T13:00:00.000Z"
        clock.now += timedelta(minutes=25)
        results = await drive(finance, client, sessions, clock, 3)

    assert sum(r["updated"] for r in results) >= 1
    assert await scalar(db_url, sql_tx(uid, "pending")) is False
    assert await scalar(db_url, "SELECT count(*) FROM finance.transaction") == 1
    recent = [c for c in fake.feed_calls() if "changesSince" in c[3]]
    assert len(recent) >= 2


async def test_starling_a_failed_window_is_resumed_and_no_identifiers_scope_is_fine(
    db_url, make_dashboards_app, clock
):
    fake = FakeStarling(STARLING_ITEMS)
    fake.identifiers_forbidden = True
    app = make_dashboards_app(db_url)
    async with running(app, AUTH), client_for(fake) as client:
        sessions = app.state.dashboards.sessions
        finance = starling_collector(clock)
        await drive(finance, client, sessions, clock, 3)  # accounts, newest, first backfill
        before = await scalar(db_url, CURSOR)
        fake.failures = [json_response({"errors": []}, 500)]
        with pytest.raises(UpstreamError):
            await finance.collect(client, sessions, clock.now)
        clock.now += timedelta(seconds=90)
        same = await scalar(db_url, CURSOR)
        await drive(finance, client, sessions, clock, 2)

    assert same == before  # nothing moved on the failure
    assert await scalar(db_url, NO_MASK)
    assert await scalar(db_url, "SELECT backfill_done FROM finance.account WHERE kind = 'current'")
    assert await scalar(db_url, "SELECT count(*) FROM finance.transaction") == 8


async def test_starling_refused_token_needs_attention_without_a_retry_storm(
    db_url, make_dashboards_app, clock
):
    fake = FakeStarling([])
    app = make_dashboards_app(db_url)
    async with running(app, AUTH), client_for(fake) as client:
        sessions = app.state.dashboards.sessions
        finance = starling_collector(clock)
        finance._provider._token = SecretStr("wrong")
        with pytest.raises(UpstreamError) as raised:
            await finance.collect(client, sessions, clock.now)
        clock.now += timedelta(minutes=5)
        waiting = await finance.collect(client, sessions, clock.now)

    assert raised.value.kind == "auth"
    assert waiting["calls"] == 0
    status = await scalar(db_url, "SELECT status || ':' || last_error FROM finance.connection")
    assert status == "needs_reconsent:auth"
    assert len(fake.calls) == 1


async def test_a_rate_limited_bank_pauses_through_the_manager(
    db_url, make_dashboards_app, clock, caplog
):
    caplog.set_level(logging.DEBUG)
    fake = FakeStarling([])
    original = fake.__call__
    state = {"limited": True}

    def handler(request: httpx.Request) -> httpx.Response:
        if state["limited"]:
            state["limited"] = False
            return json_response({"errors": []}, 429, {"retry-after": "120"})
        return original(request)

    app = make_dashboards_app(db_url)
    async with running(app, AUTH), client_for(handler) as client:
        manager = CollectorManager(
            app.state.dashboards,
            [starling_collector(clock)],
            client,
            clock,
            interval=1,
            lock_key=FINANCE_LOCK_KEY,
        )
        await manager.tick()
        clock.now += timedelta(seconds=30)
        await manager.tick()
        clock.now += timedelta(seconds=100)
        await manager.tick()

    (limited,) = [
        r for r in caplog.records if getattr(r, "event", "") == "collector.upstream_error"
    ]
    assert (limited.kind, limited.status, limited.paused_s) == ("rate_limited", 429, 120)
    assert [getattr(r, "event", "") for r in caplog.records].count("collector.paused") == 1


WISE_ACTIVITIES = [
    activity("1", when(11, 20), "CARD_PAYMENT", "Card transaction at Tesco Express", "12.34 GBP"),
    activity(
        "2", when(11, 19), "BALANCE_DEPOSIT", "<positive>Added 100 GBP</positive>", "100.00 GBP"
    ),
    activity("3", when(11, 18), "TRANSFER", "Sent to a friend", "20.00 EUR", secondary="17.00 GBP"),
    activity("4", when(11, 17), "AUTO_CONVERSION", "Converted", "50.00 GBP"),
    activity("5", when(11, 16), "CARD_PAYMENT", "Odd amount", "1,234.567 GBP"),
    activity("6", when(11, 15), "TRANSFER", "Sending", "5.00 GBP", status="IN_PROGRESS"),
    activity("7", when(11, 14), "CARD_PAYMENT", "Abroad", "5.00 USD", secondary="4.10 GBP"),
    activity("8", when(11, 13), "CARD_PAYMENT", "<positive>Odd</positive>", "1.00 GBP"),
    activity("9", when(11, 12), "CARD_PAYMENT", "Cancelled one", "2.00 GBP", status="CANCELLED"),
]


async def test_wise_reads_balances_jars_and_certain_activities_only(
    db_url, make_dashboards_app, clock
):
    fake = FakeWise(WISE_ACTIVITIES, page=2)
    app = make_dashboards_app(db_url)
    async with running(app, AUTH), client_for(fake) as client:
        results = await drive(wise_collector(), client, app.state.dashboards.sessions, clock, 5)

    assert results[0]["accounts"] == 3
    accounts = await scalar(
        db_url,
        "SELECT string_agg(external_id || ':' || balance || ':' || currency || ':' || kind, ',' "
        "ORDER BY external_id) FROM finance.account",
    )
    assert accounts == "200001:31086:GBP:current,200002:1250:EUR:current,200003:100000:GBP:pot"
    parent = await scalar(
        db_url,
        "SELECT (p.parent_account_id = a.id) FROM finance.account p JOIN finance.account a "
        "ON a.external_id = '200001' WHERE p.external_id = '200003'",
    )
    assert parent is True
    rows = await scalar(
        db_url,
        "SELECT string_agg(a.currency || amount || ':' || category || ':' || pending::text || ':' "
        "|| declined::text || ':' || coalesce(original_amount::text || original_currency, '-'), "
        "',' ORDER BY booked_at) FROM finance.transaction t JOIN finance.account a "
        "ON a.id = t.account_id",
    )
    assert rows == (
        "GBP-200:other:false:true:-,"  # cancelled
        "GBP-410:other:false:false:-500USD,"  # abroad: in the balance's currency, USD kept
        "GBP-500:transfers_out:true:false:-,"  # in progress
        "EUR-2000:transfers_out:false:false:-,"
        "GBP10000:income:false:false:-,"
        "GBP-1234:groceries:false:false:-"
    )
    count = await scalar(db_url, "SELECT count(*) FROM finance.transaction")
    assert count == 6  # the conversion, the odd amount and the tag/type clash are skipped
    activity_calls = [c for c in fake.calls if c[2].endswith("/activities")]
    assert any("nextCursor" in c[3] for c in activity_calls)  # paged
    assert not any("balance-statements" in c[2] for c in fake.calls)  # SCA: never asked
    assert all(c[0] == "GET" and c[1] == "api.wise.com" for c in fake.calls)


async def test_wise_refusal_of_the_token_is_a_link_that_needs_attention(
    db_url, make_dashboards_app, clock
):
    fake = FakeWise([])
    fake.balance_failures = [json_response({"error": "forbidden"}, 403)]
    app = make_dashboards_app(db_url)
    async with running(app, AUTH), client_for(fake) as client:
        finance = wise_collector()
        with pytest.raises(UpstreamError) as raised:
            await finance.collect(client, app.state.dashboards.sessions, clock.now)

    assert raised.value.kind == "auth"
    assert await scalar(db_url, "SELECT status || last_error FROM finance.connection") == (
        "needs_reconsentauth"
    )


MANUAL = (
    "INSERT INTO finance.connection (id, provider, ref, status, manual, display_name, brand_bg, "
    "brand_fg) VALUES ('00000000-0000-4000-8000-0000000000aa', '{p}', 'manualref', 'ok', true, "
    "'My {p}', '#112233', '#ffffff')",
    "INSERT INTO finance.account (id, connection_id, provider, external_id, name, currency, "
    "balance, balance_at, kind, backfill_done) VALUES (gen_random_uuid(), "
    "'00000000-0000-4000-8000-0000000000aa', '{p}', 'manual-1', 'Typed by hand', 'GBP', 99900, "
    "now(), 'current', true)",
)


async def test_a_manual_bank_is_taken_over_once_the_api_first_reads_it(
    db_url, make_dashboards_app, clock
):
    await execute(db_url, *(statement.format(p="wise") for statement in MANUAL))
    fake = FakeWise([])
    app = make_dashboards_app(db_url)
    async with running(app, AUTH), client_for(fake) as client:
        finance = wise_collector()
        await drive(finance, client, app.state.dashboards.sessions, clock, 3)
        await drive(finance, client, app.state.dashboards.sessions, clock, 1)

    assert await scalar(db_url, "SELECT count(*) FROM finance.connection") == 1
    link = await scalar(
        db_url,
        "SELECT manual::text || ':' || display_name || ':' || brand_bg FROM finance.connection",
    )
    assert link == "false:My wise:#112233"  # the owner's name and colours carried over
    kept = await scalar(
        db_url,
        "SELECT archived::text || ':' || balance FROM finance.account "
        "WHERE external_id = 'manual-1'",
    )
    assert kept == "true:99900"  # not deleted, just archived
    open_total = await scalar(
        db_url,
        "SELECT sum(balance) FROM finance.account WHERE NOT archived AND kind <> 'pot'",
    )
    assert open_total == 31086 + 1250  # only the API's balances count
    assert (
        await scalar(
            db_url,
            "SELECT count(*) FROM finance.account WHERE connection_id = "
            "(SELECT id FROM finance.connection)",
        )
        == 4
    )


async def test_a_manual_bank_with_the_api_connection_present_is_refused(
    db_url, make_dashboards_app, clock
):
    fake = FakeStarling([])
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as http, client_for(fake) as client:
        await drive(starling_collector(clock), client, app.state.dashboards.sessions, clock, 1)
        refused = await http.post(MANUAL_URL, json={"provider": "starling"})
        allowed = await http.post(MANUAL_URL, json={"provider": "barclays"})

    assert refused.status_code == 422
    assert allowed.status_code in (200, 201)


async def test_tokens_and_bank_text_stay_out_of_the_log(db_url, make_dashboards_app, clock, caplog):
    caplog.set_level(logging.DEBUG)
    sentinel = "TEXT-SENTINEL-4471"
    uid = "a0000000-0000-4000-8000-0000000000f1"
    items = [sl_item(uid, when(11, 20), 7_654_321, name=sentinel, reference=sentinel)]
    fake = FakeStarling(items)
    card = activity("s", when(11, 20), "CARD_PAYMENT", f"Card at {sentinel}", "76,543.21 GBP")
    wise = FakeWise([card])

    def route(request: httpx.Request) -> httpx.Response:
        return (wise if request.url.host == "api.wise.com" else fake)(request)

    app = make_dashboards_app(db_url)
    async with running(app, AUTH), client_for(route) as client:
        manager = CollectorManager(
            app.state.dashboards,
            [starling_collector(clock), wise_collector()],
            client,
            clock,
            interval=1,
            lock_key=FINANCE_LOCK_KEY,
        )
        quoted = {"errors": [{"message": sentinel + STARLING_KEY + WISE_KEY}]}
        for failure in (None, json_response(quoted, 500), None):
            fake.failures = [failure]
            wise.failures = [json_response({"error": sentinel + WISE_KEY}, 500)] if failure else []
            clock.now += timedelta(minutes=2)
            await manager.tick()
    joined = "\n".join(f"{r.getMessage()} {vars(r)}" for r in caplog.records)
    for leaked in (sentinel, STARLING_KEY, WISE_KEY, "76,543.21", "7654321"):
        assert leaked not in joined
