"""The startup pass through the entrypoint the deployed app uses (`app.after_migrate`): a connector
line with no bank code, stored as `other`, whose counterparty is a generic label and whose
description holds the name, leaves `other` with no manual step. Every name is invented or a public
merchant."""

import logging

import pytest

from src.app import after_migrate
from src.dashboards.finance.categories import set_owner_names
from tests.dashboards_support import AUTH, execute, running, scalar
from tests.finance_support import ACC_A, seed

pytestmark = pytest.mark.anyio

ROW = (
    "INSERT INTO finance.transaction (id, account_id, external_id, booked_at, amount, currency, "
    "description, counterparty, category) VALUES (gen_random_uuid(), '{acc}', 'sr-{n:02d}', "
    "'2026-11-18 10:00+00', -1000, 'UAH', '{text}', 'Card payment', 'other')"
)
LINES = [
    ("OCTOPUS ENERGY 4411 LONDON GB", "housing_utilities"),
    ("THAMES WATER SERVICES", "housing_utilities"),
    ("DELIVEROO LONDON", "eating_out"),
    ("AMZN MKTP UK*2K4TG LONDON GB", "shopping"),
    ("KLARNA*ACME TOYS LONDON", "shopping"),
    ("CLEARPAY", "debt"),
    ("DAILY OD INT", "fees"),
    ("OVER LIMIT FEE", "fees"),
    ("J EXAMPLE", "transfers"),
    ("JANE Q EXAMPLE", "transfers"),
    ("UNKNOWN SHOP", "other"),
]
EXPECTED = ",".join(f"sr-{n:02d}={category}" for n, (_, category) in enumerate(LINES))
STORED = (
    "SELECT string_agg(external_id || '=' || category, ',' ORDER BY external_id) "
    "FROM finance.transaction WHERE external_id LIKE 'sr-%'"
)


async def test_the_startup_pass_moves_stored_other_connector_lines_and_says_how_many(
    db_url, make_dashboards_app, caplog
):
    app = make_dashboards_app(db_url)
    set_owner_names(("Jane Q Example",))
    caplog.set_level(logging.INFO)
    try:
        async with running(app, AUTH):
            await seed(app)
            await execute(db_url, "UPDATE finance.connection SET source = 'lunchflow'")
            for n, (text, _) in enumerate(LINES):
                await execute(db_url, ROW.format(acc=ACC_A, n=n, text=text))
            before = await scalar(db_url, STORED)
            await after_migrate(app.state.dashboards.sessions)
            moved = await scalar(db_url, STORED)
            caplog.clear()
            await after_migrate(app.state.dashboards.sessions)
            again = await scalar(db_url, STORED)
            second = [r for r in caplog.records if r.getMessage() == "categories recomputed"]
    finally:
        set_owner_names(())

    assert before == ",".join(f"sr-{n:02d}=other" for n in range(len(LINES)))
    assert moved == EXPECTED
    assert again == EXPECTED
    assert [r.changed for r in second] == [0]  # a second pass changes nothing


async def test_the_pass_logs_one_summary_line_with_counts_and_no_text(
    db_url, make_dashboards_app, caplog
):
    app = make_dashboards_app(db_url)
    caplog.set_level(logging.INFO)
    async with running(app, AUTH):
        await seed(app)
        await execute(db_url, "UPDATE finance.connection SET source = 'lunchflow'")
        for n, (text, _) in enumerate(LINES):
            await execute(db_url, ROW.format(acc=ACC_A, n=n, text=text))
        caplog.clear()
        await after_migrate(app.state.dashboards.sessions)

    lines = [r for r in caplog.records if r.getMessage() == "categories recomputed"]
    assert len(lines) == 1
    assert lines[0].changed >= 8  # the names that no code or counterparty could say
    assert lines[0].looked_at >= lines[0].changed
    for private in ("octopus", "thames", "deliveroo", "klarna", "example"):
        assert private not in caplog.text.lower()
