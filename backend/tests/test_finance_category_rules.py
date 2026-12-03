"""Categories for lines the bank sent no code for, bank charges and own-name transfers, and the
owner's rules per payee (precedence: a line's own override, the owner's rule, the bank's code, the
merchant tables, other). Every merchant is public and every person invented."""

import uuid

import pytest
from mcp import Client

from src.dashboards.finance.categories import categorize, set_owner_names
from src.dashboards.finance.maintenance import recompute_categories
from tests.dashboards_support import AUTH, execute, running, scalar
from tests.finance_support import ACC_A, seed

pytestmark = pytest.mark.anyio

BASE = "/api/dashboards/v1/finance"
CAFE = str(uuid.UUID(int=1002))  # "Corner Cafe", eating_out by its code

# A realistic month of an aggregator account: no code on any line.
CONNECTOR_LINES = [
    ("TESCO STORES 3456 LONDON", -4_550, "groceries"),
    ("SAINSBURYS S/MKT", -2_300, "groceries"),
    ("UBER *TRIP HELP.UBER.COM", -1_250, "transport"),
    ("UBER *EATS", -2_199, "eating_out"),
    ("DELIVEROO", -1_800, "eating_out"),
    ("MCDONALDS 1042", -690, "eating_out"),
    ("GREGGS PLC", -350, "eating_out"),
    ("TFL TRAVEL CH", -620, "transport"),
    ("TRAINLINE", -4_200, "transport"),
    ("OCTOPUS ENERGY", -9_000, "housing_utilities"),
    ("THAMES WATER", -3_100, "housing_utilities"),
    ("COMMUNITY FIBRE", -2_500, "housing_utilities"),
    ("KLARNA*ACME TOYS", -3_999, "shopping"),
    ("KLARNA*DELIVEROO", -1_100, "eating_out"),
    ("AMAZON.CO.UK*2K4TG", -1_999, "shopping"),
    ("EBAY O*12-34567", -2_450, "shopping"),
    ("PAYPAL *PAYIN3", -5_000, "debt"),
    ("NETFLIX.COM", -1_099, "subscriptions"),
    ("ODEON CINEMAS", -1_450, "entertainment"),
    ("PUREGYM LTD", -2_499, "health"),
    ("OVERDRAFT INTEREST CHARGED", -312, "fees"),
    ("MONTHLY ACCOUNT FEE", -500, "fees"),
    ("UDEMY ONLINE COURSE", -1_299, "education"),
    ("MRS A PRIVATE TUTOR", -4_000, "education"),
    ("J SMITH", -2_000, "other"),  # a person: only the owner's rule can say
    ("UNKNOWN SHOP", -900, "other"),
]


@pytest.mark.parametrize(("text", "amount", "expected"), CONNECTOR_LINES)
def test_a_line_with_no_bank_code_is_sorted_by_the_merchant_tables(text, amount, expected):
    assert categorize("lloyds", None, amount, False, text) == expected


def test_most_of_a_connector_month_leaves_other():
    moved = [t for t, a, _ in CONNECTOR_LINES if categorize("lloyds", None, a, False, t) != "other"]
    assert (len(moved), len(CONNECTOR_LINES)) == (24, 26)


def test_the_banks_own_code_beats_the_broader_table():
    assert categorize("monobank", "5411", -100, False, "Greggs Bakery") == "groceries"
    assert categorize("lloyds", None, -100, False, "Greggs Bakery") == "eating_out"
    assert categorize("lloyds", None, -100, False, "Corner Cafe") == "other"  # too generic


def test_money_in_is_never_sorted_by_name():
    assert categorize("lloyds", None, 5_000, False, "TESCO STORES 3456") == "income"


def test_an_owners_own_name_makes_a_transfer_and_nobody_elses_does():
    set_owner_names(("Jane Q Example", "x"))
    try:
        assert categorize("lloyds", None, -5_000, False, "JANE Q EXAMPLE") == "transfers"
        assert categorize("lloyds", None, 5_000, False, "Transfer from jane q example") == (
            "transfers"
        )
        assert categorize("lloyds", None, -5_000, False, "JANE QUINN") == "other"
        assert categorize("lloyds", None, -5_000, False, "Example Janet") == "other"
        for written in ("J EXAMPLE", "Mr J Example", "EXAMPLE J", "Example Jane"):
            assert categorize("lloyds", None, -5_000, False, written) == "transfers"
        assert categorize("lloyds", None, -5_000, False, "K EXAMPLE") == "other"
    finally:
        set_owner_names(())
    assert categorize("lloyds", None, -5_000, False, "JANE Q EXAMPLE") == "other"


def test_a_conversion_between_own_pockets_is_not_spending():
    assert categorize("wise", None, -5_000, False, "Currency conversion GBP to EUR") == "transfers"
    assert categorize("wise", None, 5_000, False, "Converted from GBP") == "income"


def test_schools_are_education_by_code():
    assert categorize("monobank", "8220", -100, False) == "education"


async def test_a_rule_per_payee_covers_old_and_new_payments_and_a_line_override_wins(
    db_url, make_dashboards_app
):
    app = make_dashboards_app(db_url)
    other = (
        "INSERT INTO finance.transaction (id, account_id, external_id, booked_at, amount, "
        "currency, description) VALUES (gen_random_uuid(), '{acc}', '{ext}', "
        "'2026-11-18 10:00+00', -700, 'UAH', '{text}')"
    )
    async with running(app, AUTH) as client:
        await seed(app)
        await execute(db_url, other.format(acc=ACC_A, ext="rule-1", text="CORNER CAFE 4471"))
        await execute(db_url, other.format(acc=ACC_A, ext="rule-2", text="Corner Cafe!"))
        before = await client.get(f"{BASE}/transactions", params={"q": "corner cafe"})
        made = await client.patch(
            f"{BASE}/transactions/{CAFE}", json={"category": "health", "apply_to_payee": True}
        )
        listed = await client.get(f"{BASE}/transactions", params={"q": "corner cafe"})
        by_rule = await client.get(f"{BASE}/transactions", params={"category": "health"})
        # a line of its own: its override wins over the rule, and clearing it brings the rule back
        rows = listed.json()["transactions"]
        own = next(r["id"] for r in rows if r["description"].endswith("4471"))
        mine = await client.patch(f"{BASE}/transactions/{own}", json={"category": "shopping"})
        back = await client.patch(f"{BASE}/transactions/{own}", json={"category": None})
        rules = await client.get(f"{BASE}/category-rules")
        report = await client.get(f"{BASE}/categories")
        # a payment that arrives later is covered too
        await execute(db_url, other.format(acc=ACC_A, ext="rule-3", text="CORNER CAFE 9"))
        later = await client.get(f"{BASE}/transactions", params={"category": "health"})
        rule_id = rules.json()["rules"][0]["id"]
        gone = await client.delete(f"{BASE}/category-rules/{rule_id}")
        after = await client.get(f"{BASE}/transactions", params={"category": "health"})
        again = await client.delete(f"{BASE}/category-rules/{rule_id}")
        malformed = await client.delete(f"{BASE}/category-rules/nope")

    assert {r["category"] for r in before.json()["transactions"]} == {"eating_out", "other"}
    assert made.status_code == 200
    assert (made.json()["category"], made.json()["category_overridden"]) == ("health", False)
    assert made.json()["category_by_rule"] is True
    assert len(listed.json()["transactions"]) == 3
    assert {r["category"] for r in listed.json()["transactions"]} == {"health"}
    assert len(by_rule.json()["transactions"]) == 3
    assert (mine.json()["category"], mine.json()["category_overridden"]) == ("shopping", True)
    assert (back.json()["category"], back.json()["category_by_rule"]) == ("health", True)
    (rule,) = rules.json()["rules"]
    assert (rule["payee"], rule["category"], rule["payments"]) == ("corner cafe", "health", 3)
    uah = next(c for c in report.json()["currencies"] if c["currency"] == "UAH")
    assert any(c["category"] == "health" for c in uah["categories"])
    assert len(later.json()["transactions"]) == 4
    assert gone.status_code == 204
    assert [r["category"] for r in after.json()["transactions"]] == []
    assert (again.status_code, malformed.status_code) == (404, 422)


async def test_a_rule_needs_a_category_and_a_payee(db_url, make_dashboards_app):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client:
        await seed(app)
        await execute(
            db_url,
            "INSERT INTO finance.transaction (id, account_id, external_id, booked_at, amount, "
            "currency, description) VALUES ('00000000-0000-0000-0000-00000000004d', "
            "'00000000-0000-0000-0000-00000000000a', 'nameless', "
            "'2026-11-18 10:00+00', -1, 'UAH', '12345')",
        )
        none = await client.patch(
            f"{BASE}/transactions/{CAFE}", json={"category": None, "apply_to_payee": True}
        )
        nameless = await client.patch(
            f"{BASE}/transactions/{uuid.UUID(int=77)}",
            json={"category": "health", "apply_to_payee": True},
        )
        loose = await client.patch(
            f"{BASE}/transactions/{CAFE}", json={"category": "health", "apply_to_payee": "yes"}
        )

    assert (none.status_code, nameless.status_code, loose.status_code) == (422, 422, 422)
    assert await scalar(db_url, "SELECT count(*) FROM finance.category_rule") == 0


async def test_the_payee_key_drops_punctuation_numbers_and_case(db_url, make_dashboards_app):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH):
        await seed(app)
        keys = await scalar(
            db_url,
            "SELECT concat_ws('|', finance.payee_key('TESCO STORES 3456', NULL), "
            "finance.payee_key('  ', 'Tesco   Stores, 99 4'), finance.payee_key(NULL, '123'), "
            "finance.payee_key('3d Print Co', ''))",
        )
    assert keys == "tesco stores|tesco stores|3d print co"  # an empty key is null: skipped


async def test_the_startup_pass_moves_connector_lines_out_of_other(db_url, make_dashboards_app):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH):
        await seed(app)
        await execute(
            db_url,
            "UPDATE finance.connection SET source = 'lunchflow'",
            "UPDATE finance.transaction SET category = 'other', category_code = NULL, "
            "counterparty = NULL, description = 'TESCO STORES 3456' WHERE external_id = 'ext-1'",
        )
        moved = await recompute_categories(app.state.dashboards.sessions)
        again = await recompute_categories(app.state.dashboards.sessions)
        state = await scalar(
            db_url, "SELECT category FROM finance.transaction WHERE external_id = 'ext-1'"
        )
    assert state == "groceries"
    assert moved >= 1
    assert again == 0


async def test_the_tools_list_make_and_delete_rules(db_url, make_dashboards_app):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH), Client(app.state.mcp) as mcp:
        await seed(app)
        made = await mcp.call_tool(
            "finance_set_category", {"id": CAFE, "category": "fees", "apply_to_payee": True}
        )
        listed = await mcp.call_tool("finance_category_rules", {})
        rule = listed.content[0].text.split('"id":"')[1].split('"')[0]
        bad = await mcp.call_tool("finance_delete_category_rule", {"id": "nope"})
        gone = await mcp.call_tool("finance_delete_category_rule", {"id": rule})
        empty = await mcp.call_tool("finance_category_rules", {})

    assert '"category":"fees"' in made.content[0].text
    assert '"payee":"corner cafe"' in listed.content[0].text
    assert bad.is_error
    assert '"deleted":true' in gone.content[0].text
    assert empty.content[0].text == '{"rules":[]}'
