"""A repayment of the owner's own credit card, read through a connector: money out of a current
account and equal money in on a card, one the only candidate of the other, is a move between own
accounts, not spending. Everything is invented."""

from datetime import UTC, datetime

import pytest

from src.dashboards.finance.maintenance import pair_connector_repayments
from tests.dashboards_support import AUTH, execute, running, scalar
from tests.finance_support import ACC_A, ACC_C, seed

pytestmark = pytest.mark.anyio

NOW = datetime(2026, 11, 22, 12, 0, tzinfo=UTC)
ROW = (
    "INSERT INTO finance.transaction (id, account_id, external_id, booked_at, amount, currency, "
    "description, category) VALUES (gen_random_uuid(), '{acc}', '{ext}', '{day} 10:00+00', "
    "{amount}, 'UAH', '{text}', 'other')"
)
CARD = (
    "UPDATE finance.account SET kind = 'credit_card' "
    "WHERE id = '00000000-0000-0000-0000-00000000000c'"
)
STATE = (
    "SELECT string_agg(external_id || '=' || internal_transfer::text || '/' || category, ',' "
    "ORDER BY external_id) FROM finance.transaction WHERE external_id LIKE 'rp-%'"
)


async def test_a_card_repayment_is_paired_once_and_an_ambiguous_one_is_left(
    db_url, make_dashboards_app
):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH):
        await seed(app)
        await execute(
            db_url,
            "UPDATE finance.connection SET source = 'lunchflow'",
            CARD,
        )
        lines = [
            (ACC_A, "rp-out-1", "2026-11-18", -50_001, "CARD REPAYMENT"),
            (ACC_C, "rp-in-1", "2026-11-20", 50_001, "PAYMENT RECEIVED"),
            (ACC_A, "rp-out-2", "2026-11-18", -70_002, "CARD REPAYMENT"),
            (ACC_C, "rp-in-2a", "2026-11-19", 70_002, "PAYMENT RECEIVED"),
            (ACC_C, "rp-in-2b", "2026-11-20", 70_002, "PAYMENT RECEIVED"),
            (ACC_A, "rp-far", "2026-10-01", -90_003, "CARD REPAYMENT"),
            (ACC_C, "rp-far-in", "2026-11-20", 90_003, "PAYMENT RECEIVED"),
        ]
        for acc, ext, day, amount, text in lines:
            await execute(
                db_url, ROW.format(acc=acc, ext=ext, day=day, amount=amount, text=text)
            )
        first = await pair_connector_repayments(app.state.dashboards.sessions, NOW)
        state = await scalar(db_url, STATE)
        again = await pair_connector_repayments(app.state.dashboards.sessions, NOW)

    assert (first, again) == (1, 0)
    assert state == (
        "rp-far=false/other,rp-far-in=false/other,rp-in-1=true/transfers,"
        "rp-in-2a=false/other,rp-in-2b=false/other,rp-out-1=true/transfers,rp-out-2=false/other"
    )


async def test_nothing_is_paired_for_accounts_that_are_not_read_by_a_connector(
    db_url, make_dashboards_app
):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH):
        await seed(app)
        await execute(db_url, CARD)
        await execute(
            db_url, ROW.format(acc=ACC_A, ext="rp-out", day="2026-11-18", amount=-5_004, text="x")
        )
        await execute(
            db_url, ROW.format(acc=ACC_C, ext="rp-in", day="2026-11-19", amount=5_004, text="x")
        )
        pairs = await pair_connector_repayments(app.state.dashboards.sessions, NOW)

    assert pairs == 0
