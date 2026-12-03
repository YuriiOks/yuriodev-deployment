"""Finance: what the language-model review decided about a payee.

`finance.merchant_verdict` keeps one verdict per normalised payee (`transaction.payee_key`): the
category (null when the model was unsure or answered outside the fixed set), its confidence in
percent, the source (`ai`), the model and the time, so each payee is asked about once and every
later line of it reuses the answer. Only payees the rules left in `other` are ever asked about.

Revision ID: dashboards_0038
Revises: dashboards_0037
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "dashboards_0038"
down_revision: str | Sequence[str] | None = "dashboards_0037"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CATEGORIES = (
    "'housing_utilities', 'groceries', 'eating_out', 'transport', 'subscriptions', 'health', "
    "'shopping', 'entertainment', 'debt', 'income', 'transfers', 'transfers_out', 'cash', "
    "'fees', 'education', 'other'"
)


def upgrade() -> None:
    op.create_table(
        "merchant_verdict",
        sa.Column("payee_key", sa.Text(), primary_key=True),
        sa.Column("category", sa.String(24), nullable=True),
        sa.Column("confidence", sa.SmallInteger(), nullable=False),
        sa.Column("source", sa.String(8), server_default="ai", nullable=False),
        sa.Column("model", sa.String(60), nullable=False),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            f"category IS NULL OR category IN ({CATEGORIES})", name="ck_merchant_verdict_category"
        ),
        sa.CheckConstraint("source IN ('ai')", name="ck_merchant_verdict_source"),
        schema="finance",
    )


def downgrade() -> None:
    op.drop_table("merchant_verdict", schema="finance")
