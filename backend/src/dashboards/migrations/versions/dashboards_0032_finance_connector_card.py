"""Finance: the owner's own say on a connector account's kind and credit limit.

A connector (Lunch Flow) sends no credit limit and, for a card-only issuer, no usable account type,
so the collector can get the kind wrong and cannot know the limit. `account.kind_override`
(`credit_card` or `current`, null = the collector's own rule) and `account.credit_limit_override`
(minor units, null = not set) are written only by the owner (`PATCH /finance/accounts/{id}`) and by
no collector; the collector keeps them on every read and writes `kind` and `credit_limit` from them.

Revision ID: dashboards_0032
Revises: dashboards_0031
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "dashboards_0032"
down_revision: str | Sequence[str] | None = "dashboards_0031"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "account", sa.Column("kind_override", sa.String(16), nullable=True), schema="finance"
    )
    op.add_column(
        "account",
        sa.Column("credit_limit_override", sa.BigInteger(), nullable=True),
        schema="finance",
    )
    # false: the bank's untyped figure is the ledger balance; true: it includes the overdraft.
    op.add_column(
        "account",
        sa.Column(
            "figure_includes_overdraft", sa.Boolean(), server_default=sa.false(), nullable=False
        ),
        schema="finance",
    )
