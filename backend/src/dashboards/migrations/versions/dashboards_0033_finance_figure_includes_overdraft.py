"""Finance: the owner's switch on what a connector's untyped figure means.

A connector (Lunch Flow) sends a bare number for most banks. It is the ledger balance by default;
`account.figure_includes_overdraft` (default false for every existing account, written only by the
owner through `PATCH /finance/accounts/{id}`, never by a collector) says that the bank's figure
already includes his overdraft limit, so his balance is the figure less that limit.

Revision ID: dashboards_0033
Revises: dashboards_0032
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "dashboards_0033"
down_revision: str | Sequence[str] | None = "dashboards_0032"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "account",
        sa.Column(
            "figure_includes_overdraft", sa.Boolean(), server_default=sa.false(), nullable=False
        ),
        schema="finance",
    )
