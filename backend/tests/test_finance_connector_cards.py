"""A credit card read through the Lunch Flow connector: a card-only issuer is a credit card
without a type hint, its untyped number is the amount owed (a ledger), the owner sets its limit
and may set its kind, a card stored as a current account is repaired, and none of it asks for an
overdraft."""

import httpx
import pytest

from src.dashboards.finance.brands import is_card_only
from src.dashboards.finance.cards import card_balance, repair_connector_cards
from src.dashboards.finance.lunchflow import has_typed_balance
from tests.banks_support import FakeLunchFlow, lf_account, lf_tx, lunchflow_collector
from tests.dashboards_support import AUTH, execute, running, scalar

pytestmark = pytest.mark.anyio

ACCOUNTS_URL = "/api/dashboards/v1/finance/accounts"
ATTENTION_URL = "/api/dashboards/v1/finance/attention"
SUMMARY_URL = "/api/dashboards/v1/finance/summary"
STATE = (
    "SELECT kind || ':' || balance_basis || ':' || balance::text || ':' || credit_limit::text "
    "|| ':' || coalesce(credit_limit_override::text, '-') || ':' "
    "|| coalesce(overdraft_limit_override::text, '-') FROM finance.account WHERE provider = '{p}'"
)


def client_for(handler):
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


def issuer(institution: str = "Aqua Card", amount: float = -234.56, raw=None) -> FakeLunchFlow:
    fake = FakeLunchFlow(
        [lf_account(501, 77, institution, "Account 1")],
        {"501": [lf_tx("tx_1", "2026-11-20", -4.5)]},
    )
    body: dict = {"balance": {"amount": amount, "currency": "GBP"}}
    if raw is not None:
        body["raw"] = raw
    fake.balances["501"] = body
    return fake


def typed(kind: str, amount: str, included: bool = False) -> dict:
    return {
        "gocardless": {
            "balances": [
                {
                    "balanceAmount": {"amount": amount, "currency": "GBP"},
                    "balanceType": kind,
                    "creditLimitIncluded": included,
                }
            ]
        }
    }


async def read(db_url, make_dashboards_app, clock, fake, then):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as http, client_for(fake) as client:
        sessions = app.state.dashboards.sessions
        collector = lunchflow_collector()
        await collector.collect(client, sessions, clock.now)
        account = (await http.get(ACCOUNTS_URL)).json()["accounts"][0]
        return await then(http, collector, client, sessions, account)


async def test_card_only_issuers_by_provider_id_and_the_balance_rule():
    for provider in ("aqua", "capital-one", "vanquis-bank"):
        assert is_card_only(provider)
    for provider in ("barclays", "lloyds"):
        assert not is_card_only(provider)
    assert not is_card_only("aquarius")
    assert card_balance(None, -23456, False, None) == (-23456, "ledger")
    assert card_balance(None, -23456, False, 200000) == (176544, "ledger")
    assert card_balance(-1000, 5, True, 200000) == (199000, "ledger")
    assert card_balance(None, 5000, True, 200000) == (5000, "available")
    assert not has_typed_balance({"balance": {"amount": 1}}, "GBP")
    assert has_typed_balance({"raw": typed("interimBooked", "1.00")}, "GBP")
    assert not has_typed_balance({"raw": typed("interimBooked", "1.00")}, "EUR")


async def test_a_card_only_issuer_is_a_credit_card_and_its_number_is_what_is_owed(
    db_url, make_dashboards_app, clock
):
    async def then(http, collector, client, sessions, account):
        asked = (await http.get(ATTENTION_URL)).json()["items"]
        summary = (await http.get(SUMMARY_URL)).json()["currencies"][0]
        return account, asked, summary

    account, asked, summary = await read(db_url, make_dashboards_app, clock, issuer(), then)
    assert (account["kind"], account["balance_basis"]) == ("credit_card", "ledger")
    assert (account["balance"], account["credit_limit"]) == (-23456, 0)
    assert account["own_balance_minor"] == -23456
    assert account["used_percent"] is None
    assert account["display_balance_minor"] is not None
    assert await scalar(db_url, STATE.format(p="aqua")) == "credit_card:ledger:-23456:0:-:-"
    assert not [i for i in asked if i["kind"] in ("overdrawn", "overdraft", "credit_high")]
    assert (summary["balance"], summary["own_balance"], summary["balance_complete"]) == (
        -23456,
        -23456,
        True,
    )


async def test_an_owner_credit_limit_is_kept_on_every_read_and_cleared_by_null(
    db_url, make_dashboards_app, clock
):
    async def then(http, collector, client, sessions, account):
        url = f"{ACCOUNTS_URL}/{account['id']}"
        zero = await http.patch(url, json={"credit_limit": 0})
        set_ = await http.patch(url, json={"credit_limit": 250_000})
        await collector.collect(client, sessions, clock.now)
        again = (await http.get(ACCOUNTS_URL)).json()["accounts"][0]
        asked = (await http.get(ATTENTION_URL)).json()["items"]
        cleared = await http.patch(url, json={"credit_limit": None})
        await collector.collect(client, sessions, clock.now)
        last = (await http.get(ACCOUNTS_URL)).json()["accounts"][0]
        return zero, set_, again, asked, cleared, last

    zero, set_, again, asked, cleared, last = await read(
        db_url, make_dashboards_app, clock, issuer(), then
    )
    assert zero.status_code == 422
    body = set_.json()
    assert (body["balance"], body["credit_limit"], body["own_balance_minor"]) == (
        226_544,
        250_000,
        -23456,
    )
    assert (body["used_percent"], body["available_minor"]) == (9, 226_544)
    assert (again["balance"], again["credit_limit"]) == (226_544, 250_000)
    assert not [i for i in asked if i["kind"] == "credit_high"]  # 9% of the limit
    assert cleared.status_code == 200
    assert (last["balance"], last["credit_limit"], last["used_percent"]) == (-23456, 0, None)


async def test_a_typed_balance_is_still_honoured_on_a_card(db_url, make_dashboards_app, clock):
    async def then(http, collector, client, sessions, account):
        return account

    booked = await read(
        db_url,
        make_dashboards_app,
        clock,
        issuer(raw=typed("interimBooked", "-150.00")),
        then,
    )
    assert (booked["kind"], booked["balance"], booked["balance_basis"]) == (
        "credit_card",
        -15000,
        "ledger",
    )


async def test_the_owner_may_say_what_a_connector_account_is_and_it_stays(
    db_url, make_dashboards_app, clock
):
    async def then(http, collector, client, sessions, account):
        url = f"{ACCOUNTS_URL}/{account['id']}"
        flipped = await http.patch(url, json={"kind": "credit_card"})
        await collector.collect(client, sessions, clock.now)
        kept = (await http.get(ACCOUNTS_URL)).json()["accounts"][0]
        wrong = await http.patch(url, json={"kind": "savings"})
        cleared = await http.patch(url, json={"kind": None})
        name = await http.patch(url, json={"name": "Mine"})
        back = await http.patch(url, json={"kind": "current"})
        await collector.collect(client, sessions, clock.now)
        last = (await http.get(ACCOUNTS_URL)).json()["accounts"][0]
        return flipped, kept, wrong, cleared, name, back, last

    flipped, kept, wrong, cleared, name, back, last = await read(
        db_url, make_dashboards_app, clock, issuer("Lloyds Personal", 437.03), then
    )
    assert flipped.status_code == 200
    assert (kept["kind"], kept["balance"], kept["balance_basis"]) == (
        "credit_card",
        43703,
        "ledger",
    )
    assert (wrong.status_code, cleared.status_code, name.status_code) == (422, 422, 422)
    assert back.status_code == 200
    assert (last["kind"], last["balance_basis"]) == ("current", "available")
    assert await scalar(db_url, "SELECT kind_override FROM finance.account") == "current"


async def test_a_credit_limit_needs_a_credit_card(db_url, make_dashboards_app, clock):
    async def then(http, collector, client, sessions, account):
        return await http.patch(f"{ACCOUNTS_URL}/{account['id']}", json={"credit_limit": 1000})

    refused = await read(
        db_url, make_dashboards_app, clock, issuer("Lloyds Personal", 437.03), then
    )
    assert refused.status_code == 422


async def test_a_card_stored_as_current_is_repaired_once_and_its_limit_moves(
    db_url, make_dashboards_app, clock
):
    async def then(http, collector, client, sessions, account):
        # the state the owner's page had: kind current, the limit typed as an overdraft
        await execute(
            db_url,
            "UPDATE finance.account SET kind = 'current', balance_basis = 'derived', "
            "available_amount = -23456, balance = -523456, credit_limit = 0, "
            "credit_limit_override = NULL, overdraft_limit_override = 500000 "
            "WHERE provider = 'aqua'",
        )
        first = await repair_connector_cards(sessions)
        state = await scalar(db_url, STATE.format(p="aqua"))
        second = await repair_connector_cards(sessions)
        shown = (await http.get(ACCOUNTS_URL)).json()["accounts"][0]
        asked = (await http.get(ATTENTION_URL)).json()["items"]
        return first, state, second, shown, asked

    first, state, second, shown, asked = await read(
        db_url, make_dashboards_app, clock, issuer(), then
    )
    assert (first, second) == (1, 0)
    assert state == "credit_card:ledger:476544:500000:500000:-"
    assert (shown["own_balance_minor"], shown["used_percent"]) == (-23456, 4)
    assert not [i for i in asked if i["kind"] in ("overdrawn", "overdraft")]


async def test_an_owner_who_called_it_current_is_never_repaired(db_url, make_dashboards_app, clock):
    async def then(http, collector, client, sessions, account):
        await http.patch(f"{ACCOUNTS_URL}/{account['id']}", json={"kind": "current"})
        return await repair_connector_cards(sessions)

    assert await read(db_url, make_dashboards_app, clock, issuer(), then) == 0
