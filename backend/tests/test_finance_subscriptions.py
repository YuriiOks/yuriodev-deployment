"""Subscription tracking: discovery of the paying account, the status of each subscription, the
category a match gives a line, the untracked candidates, and the MCP and assistant tools.

Today is 22 November 2026 (`finance_support.NOW`); the Main account is in hryvnia, Euro in euro.
Every name and amount is invented.
"""

import json
import uuid

import pytest
from mcp import Client

from src.dashboards.assistant.tools import Ctx, tools_for
from src.dashboards.finance.maintenance import recompute_categories
from src.dashboards.finance.subscriptions import monthly_equivalent, period_days
from tests.dashboards_support import AUTH, running, scalar
from tests.finance_support import ACC_A, ACC_B, NOW, at, cat, seed, seed_rates, tx

pytestmark = pytest.mark.anyio

BASE = "/api/dashboards/v1/finance"
MAIN = str(ACC_A)


async def add(client, name, amount, due, **extra):
    """A monthly subscription in dollars that no account is named for."""
    values = {
        "name": name,
        "amount": amount,
        "currency": "USD",
        "kind": "subscription",
        "frequency": "monthly",
        "next_payment_date": due,
        **extra,
    }
    response = await client.post(f"{BASE}/recurring", json=values)
    assert response.status_code == 201, response.text
    return response.json()


async def report(client):
    response = await client.get(f"{BASE}/subscriptions")
    assert response.status_code == 200, response.text
    return response.json()


async def add_transactions(app, *rows):
    async with app.state.dashboards.sessions() as session, session.begin():
        session.add_all(rows)


def by_name(body):
    return {s["name"]: s for s in body["subscriptions"]}


# ---- pure rules -----------------------------------------------------------------------------


def test_the_monthly_equivalent_follows_the_cadence_and_rounds_half_to_even():
    assert monthly_equivalent(999, "monthly", 1) == 999
    assert monthly_equivalent(3_000, "monthly", 3) == 1_000  # quarterly
    assert monthly_equivalent(1_200, "yearly", 1) == 100
    assert monthly_equivalent(1_230, "yearly", 1) == 102  # 102.5 goes to the even figure
    assert monthly_equivalent(1_000, "weekly", 1) == 4_333
    assert monthly_equivalent(1_000, "weekly", 2) == 2_167
    assert monthly_equivalent(100, "daily", 1) == 3_042
    assert monthly_equivalent(500, "once", 1) is None
    assert (period_days("monthly", 1), period_days("yearly", 2), period_days("once", 1)) == (
        31,
        732,
        31,
    )


# ---- discovery ------------------------------------------------------------------------------


async def test_charges_on_one_account_link_the_payment_and_are_remembered(
    db_url, make_dashboards_app
):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client:
        await seed(app)
        await seed_rates(app)
        await add_transactions(
            app,
            tx(60, ACC_A, at(10, 5), -84_000, "Example Hosting"),
            tx(61, ACC_A, at(11, 5), -86_000, "Example Hosting", category_code="5734"),
        )
        made = await add(client, "Example Hosting", 2_100, "2026-12-05")
        first = await report(client)
        second = await report(client)
        linked = await scalar(
            db_url, f"SELECT account_id FROM finance.recurring WHERE id = '{made['id']}'"
        )
        matches = await scalar(db_url, "SELECT count(*) FROM finance.recurring_match")
        marked = await scalar(
            db_url, "SELECT category FROM finance.transaction WHERE external_id = 'ext-61'"
        )

    item = by_name(first)["Example Hosting"]
    assert str(linked) == MAIN
    assert matches == 2  # one line per period, remembered once
    assert marked == "subscriptions"
    assert item["status"] == "seen"
    assert (item["account_id"], item["provider"]) == (MAIN, "sample")
    # a dollar plan, booked in hryvnia: the bank's own figure and currency are reported
    assert (item["last_matched_on"], item["last_matched_amount"]) == ("2026-11-05", 86_000)
    assert item["last_matched_currency"] == "UAH"
    assert (item["amount"], item["currency"], item["monthly_amount"]) == (2_100, "USD", 2_100)
    assert item["display_monthly_amount"] == 1_680
    totals = first["totals"]
    assert totals["planned_per_month"]["by_currency"] == [{"currency": "USD", "amount": 2_100}]
    assert totals["planned_per_month"]["display_amount"] == 1_680
    assert totals["seen_this_month"]["by_currency"] == [{"currency": "UAH", "amount": 86_000}]
    assert totals["seen_this_month"]["display_amount"] == 1_720
    assert totals["not_seen_per_month"]["by_currency"] == []
    assert totals["counts"] == {"seen": 1}
    assert first["display"]["currency"] == "GBP"
    assert second["subscriptions"] == first["subscriptions"]  # idempotent


async def test_charges_on_several_accounts_link_nothing_and_say_so(db_url, make_dashboards_app):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client:
        await seed(app)
        await add_transactions(
            app,
            tx(60, ACC_A, at(11, 5), -9_000, "Acme Streaming"),
            tx(61, ACC_B, at(11, 6), -900, "Acme Streaming"),
        )
        made = await add(client, "Acme Streaming", 999, "2026-12-05")
        body = await report(client)
        linked = await scalar(
            db_url, f"SELECT account_id FROM finance.recurring WHERE id = '{made['id']}'"
        )

    item = by_name(body)["Acme Streaming"]
    assert linked is None
    assert item["status"] == "ambiguous"
    assert item["account_id"] is None
    assert item["candidate_account_ids"] == [MAIN, str(ACC_B)]
    assert body["totals"]["ambiguous_per_month"]["by_currency"] == [
        {"currency": "USD", "amount": 999}
    ]
    assert body["totals"]["not_seen_per_month"]["by_currency"] == []


async def test_a_subscription_with_no_charge_is_not_seen_and_the_gap_is_its_plan(
    db_url, make_dashboards_app
):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client:
        await seed(app)
        await add(client, "Ghost Plan", 500, "2026-12-05")
        await add(client, "Other Ghost", 700, "2026-12-06", currency="GBP", frequency="yearly")
        body = await report(client)
        listed = (await client.get(f"{BASE}/recurring")).json()["recurring"]

    assert {s["status"] for s in body["subscriptions"]} == {"not_seen"}
    gap = body["totals"]["not_seen_per_month"]["by_currency"]
    assert gap == [{"currency": "GBP", "amount": 58}, {"currency": "USD", "amount": 500}]
    assert body["totals"]["counts"] == {"not_seen": 2}
    assert all(r["account_id"] is None and r["evidence"] is None for r in listed)


async def test_a_payment_the_owner_linked_is_never_moved_and_other_kinds_are_not_reported(
    db_url, make_dashboards_app
):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client:
        await seed(app)
        await add_transactions(
            app,
            tx(60, ACC_A, at(11, 5), -9_000, "Linked Plan"),
            tx(61, ACC_A, at(11, 6), -7_000, "Acme Electric"),
        )
        mine = await add(client, "Linked Plan", 999, "2026-12-20", account_id=str(ACC_B))
        other = await add(client, "Acme Electric", 5_000, "2026-12-20", kind="utility")
        body = await report(client)
        account = await scalar(
            db_url, f"SELECT account_id FROM finance.recurring WHERE id = '{mine['id']}'"
        )
        # every payment with no account is looked for, but only subscriptions are reported
        electric = await scalar(
            db_url, f"SELECT account_id FROM finance.recurring WHERE id = '{other['id']}'"
        )
        electric_line = await scalar(
            db_url, "SELECT category FROM finance.transaction WHERE external_id = 'ext-61'"
        )

    assert str(account) == str(ACC_B)
    assert str(electric) == MAIN
    assert electric_line != "subscriptions"  # a utility's line is not marked
    assert list(by_name(body)) == ["Linked Plan"]
    assert by_name(body)["Linked Plan"]["status"] == "not_seen"


# ---- statuses -------------------------------------------------------------------------------


async def test_a_linked_subscription_is_late_then_missed_as_the_attention_rules_say(
    db_url, make_dashboards_app
):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client:
        await seed(app)
        await add(client, "Late Plan", 999, "2026-11-21", account_id=MAIN, currency="UAH")
        await add(client, "Gone Plan", 999, "2026-11-10", account_id=MAIN, currency="UAH")
        body = await report(client)

    states = {name: s["status"] for name, s in by_name(body).items()}
    assert states == {"Late Plan": "late", "Gone Plan": "missed"}


# ---- a plan in another currency -------------------------------------------------------------


async def test_a_dollar_plan_booked_in_hryvnia_on_its_account_is_matched(
    db_url, make_dashboards_app
):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client:
        await seed(app)
        await add_transactions(app, tx(60, ACC_A, at(11, 21), -86_000, "Example Hosting"))
        made = await add(client, "Example Hosting", 2_100, "2026-11-20", account_id=MAIN)
        after = (await client.get(f"{BASE}/recurring/{made['id']}")).json()
        attention = (await client.get(f"{BASE}/attention")).json()

    assert after["next_payment_date"] == "2026-12-20"
    assert after["last_paid_on"] == "2026-11-21"
    assert after["last_charged_amount"] is None  # the figure is in hryvnia: not the plan's
    assert "amount_changed" not in [i["kind"] for i in attention["items"]]


async def test_the_current_charge_of_a_discovered_payment_is_matched_not_remembered_twice(
    db_url, make_dashboards_app
):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client:
        await seed(app)
        await add_transactions(
            app,
            tx(60, ACC_A, at(10, 21), -85_000, "Example Hosting"),
            tx(61, ACC_A, at(11, 21), -86_000, "Example Hosting"),
        )
        made = await add(client, "Example Hosting", 2_100, "2026-11-20")
        body = await report(client)
        matches = await scalar(db_url, "SELECT count(*) FROM finance.recurring_match")
        after = (await client.get(f"{BASE}/recurring/{made['id']}")).json()

    assert matches == 2  # October remembered, November matched by the roll-forward
    assert after["next_payment_date"] == "2026-12-20"
    assert after["evidence"]["last_matched_on"] == "2026-11-21"
    assert by_name(body)["Example Hosting"]["status"] == "seen"


# ---- marking --------------------------------------------------------------------------------


async def test_a_matched_subscription_line_is_a_subscription_everywhere_and_survives_recompute(
    db_url, make_dashboards_app
):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client:
        await seed(app)
        # MCC 5734 is shopping: only the match makes the first line a subscription
        await add_transactions(
            app,
            tx(60, ACC_A, at(11, 21), -86_000, "Zeta Widgets", category_code="5734"),
            tx(61, ACC_A, at(11, 22), -1_000, "Zeta Widgets Extra", category_code="5734"),
        )
        await add(client, "Zeta Widgets", 2_100, "2026-11-20", account_id=MAIN)
        await report(client)
        await recompute_categories(app.state.dashboards.sessions)
        lines = (await client.get(f"{BASE}/transactions?category=subscriptions")).json()
        categories = (await client.get(f"{BASE}/categories?month=2026-11")).json()
        stored = [
            await scalar(
                db_url, f"SELECT category FROM finance.transaction WHERE external_id = 'ext-{n}'"
            )
            for n in (60, 61)
        ]

    assert stored == ["subscriptions", "shopping"]  # one line paid the due date; recompute kept it
    assert {t["description"] for t in lines["transactions"]} >= {"Zeta Widgets"}
    uah = next(c for c in categories["currencies"] if c["currency"] == "UAH")
    spent = {row["category"]: row["spent"] for row in uah["categories"]}
    assert spent["subscriptions"] >= 86_000
    assert spent["shopping"] == 1_000


async def test_the_owners_category_beats_the_mark(db_url, make_dashboards_app):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client:
        await seed(app)
        await add_transactions(app, tx(60, ACC_A, at(11, 21), -86_000, "Example Hosting"))
        await add(client, "Example Hosting", 2_100, "2026-11-20", account_id=MAIN)
        await report(client)
        line = uuid.UUID(int=1060)
        changed = await client.patch(f"{BASE}/transactions/{line}", json={"category": "shopping"})
        shopping = (await client.get(f"{BASE}/transactions?category=shopping")).json()
        marked = (await client.get(f"{BASE}/transactions?category=subscriptions")).json()

    assert changed.status_code == 200, changed.text
    assert "Example Hosting" in {t["description"] for t in shopping["transactions"]}
    assert "Example Hosting" not in {t["description"] for t in marked["transactions"]}


# ---- untracked ------------------------------------------------------------------------------


async def test_charges_that_look_like_subscriptions_and_match_nothing_are_candidates(
    db_url, make_dashboards_app
):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client:
        await seed(app)
        await seed_rates(app)
        await add_transactions(
            app,
            tx(70, ACC_A, at(10, 28), -999, "Mystery Video", **cat("subscriptions")),
            tx(71, ACC_A, at(10, 10), -4_500, "Gym Example"),
            tx(72, ACC_A, at(11, 10), -4_600, "Gym Example"),
            tx(73, ACC_A, at(11, 12), -300, "Corner Shop"),
            tx(74, ACC_A, at(11, 3), -500, "Tracked Radio", **cat("subscriptions")),
            tx(75, ACC_A, at(8, 1), -700, "Ancient Video", **cat("subscriptions")),
        )
        await add(client, "Tracked Radio", 500, "2026-12-03")
        body = await report(client)

    found = {u["counterparty"]: u for u in body["untracked"]}
    assert [u["counterparty"] for u in body["untracked"]] == [
        "Gym Example",
        "Subscription 100% fun",
        "Mystery Video",
    ]
    assert found["Gym Example"]["reason"] == "repeats"
    assert (found["Gym Example"]["count"], found["Gym Example"]["last_amount"]) == (2, 4_600)
    assert found["Gym Example"]["currency"] == "UAH"
    assert found["Gym Example"]["display_last_amount"] == 92
    assert found["Mystery Video"]["reason"] == "category"
    assert list(by_name(body)) == ["Tracked Radio"]  # nothing was created for the candidates


# ---- MCP and assistant ----------------------------------------------------------------------


async def test_the_mcp_tool_answers_with_the_same_report(db_url, make_dashboards_app):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client, Client(app.state.mcp) as mcp:
        await seed(app)
        await add(client, "Ghost Plan", 500, "2026-12-05")
        result = await mcp.call_tool("finance_subscriptions", {})
        rest = await report(client)

    body = json.loads(result.content[0].text)
    assert result.is_error is False
    assert body == rest


async def test_the_assistant_reads_subscriptions_on_the_money_and_personal_pages(
    db_url, make_dashboards_app
):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client:
        await seed(app)
        await add(client, "Ghost Plan", 500, "2026-12-05", icon_url="https://example.test/a.png")
        ctx = Ctx(app.state.dashboards, "money", NOW, app.state.zone, "GBP")
        out = await tools_for("money")["subscriptions"].run(ctx, {})

    assert "subscriptions" in tools_for("personal")
    assert "subscriptions" not in tools_for("work-1")
    assert tools_for("work-2") == {}
    assert not tools_for("money")["subscriptions"].write
    item = out["subscriptions"][0]
    assert (item["name"], item["status"]) == ("Ghost Plan", "not_seen")
    assert "account_id" not in item  # empty fields are left out
    assert out["totals"]["not_seen_per_month"]["by_currency"] == [
        {"currency": "USD", "amount": 500}
    ]
