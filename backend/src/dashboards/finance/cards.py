"""A credit card read through a connector: its balance, and the repair of cards stored as current.

The connector (Lunch Flow) sends no credit limit and, for a card-only issuer, no balance type: its
number is the booked amount OWED with its sign (negative = owed), i.e. a ledger balance that does
not include any credit limit. The house convention for a card is that its balance already counts
the limit: `balance = credit_limit + owed_signed`, so `balance - credit_limit` is what is owed and
`available_minor` is what is left of the limit. The limit is the owner's own figure
(`account.credit_limit_override`); without it the limit is 0 and the page says "limit not set".
"""

import logging

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from src.dashboards.finance.brands import is_card_only
from src.dashboards.finance.models import Account, Connection

logger = logging.getLogger("yuriodev.finance")

SOURCE = "lunchflow"
CARD_KINDS = ("credit_card", "current")  # what the owner may set on a connector account


def card_balance(
    ledger: int | None, number: int, typed: bool, limit: int | None
) -> tuple[int, str]:
    """(balance, basis) of a connector card. `ledger` is a typed booked balance of the raw payload,
    `number` the API's own figure, `typed` whether the raw payload carried any typed balance. A
    typed booked balance, or an answer with no typed balance at all, is the amount owed with its
    sign (ledger). Only typed available funds are not known to be owed: the old rule stands."""
    base = limit or 0
    if ledger is not None:
        return base + ledger, "ledger"
    if not typed:
        return base + number, "ledger"
    return number, "available"


def owed_of(row: Account) -> int:
    """The signed amount owed (negative = owed) a stored connector account stands for."""
    if row.balance_basis != "ledger" and row.available_amount is not None:
        return row.available_amount
    return row.balance - row.credit_limit


def make_card(row: Account) -> None:
    """Turn a stored connector account into a credit card: the owner's overdraft figure, which was
    the only way to type a number there, becomes his credit limit, and the balance is worked out
    again from what is owed. Idempotent."""
    owed = owed_of(row)
    if row.credit_limit_override is None and row.overdraft_limit_override is not None:
        row.credit_limit_override = row.overdraft_limit_override
    row.overdraft_limit_override = None
    row.kind = "credit_card"
    row.credit_limit = row.credit_limit_override or 0
    if row.balance_basis != "ledger" and row.available_amount is not None:
        row.balance_basis = "ledger"
    row.balance = row.credit_limit + owed


async def repair_connector_cards(sessions: async_sessionmaker[AsyncSession]) -> int:
    """Connector accounts of a card-only issuer that were stored as `current` become credit cards
    (the owner's own kind, if he set one, always wins), without waiting for the next connector
    read. Runs after the migrations; a no-op once nothing is left to change. Returns the count."""
    async with sessions() as session, session.begin():
        count = await _repair(session)
    if count:
        logger.info(
            "connector cards repaired",
            extra={"event": "finance.connector_cards_repaired", "count": count},
        )
    return count


async def _repair(session: AsyncSession) -> int:
    rows = (
        await session.scalars(
            select(Account)
            .join(Connection, Connection.id == Account.connection_id)
            .where(
                Connection.source == SOURCE,
                Account.kind == "current",
                Account.kind_override.is_(None),
            )
            .with_for_update(of=Account)
        )
    ).all()
    count = 0
    for row in rows:
        if is_card_only(row.provider):
            make_card(row)
            count += 1
    return count
