"""Finance: say what an account's balance is.

A connector can report the AVAILABLE funds of a current account (an arranged overdraft included)
instead of the ledger balance. `account.balance_basis` is `ledger` (the default: every other
provider), `available` or `derived` (available less the owner's overdraft limit) and
`available_amount` keeps the available figure so the ledger can be derived when the owner sets or
changes the limit.

Revision ID: dashboards_0027
Revises: dashboards_0026
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "dashboards_0027"
down_revision: str | Sequence[str] | None = "dashboards_0026"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "account",
        sa.Column("balance_basis", sa.String(12), server_default="ledger", nullable=False),
        schema="finance",
    )
    op.add_column(
        "account", sa.Column("available_amount", sa.BigInteger(), nullable=True), schema="finance"
    )
