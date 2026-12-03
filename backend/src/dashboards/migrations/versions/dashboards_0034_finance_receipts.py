"""Finance: e-mail receipts read from Gmail (read-only) and the consent that allows it.

`gmail_token` is the single consent row of the receipts reader. `receipt` holds what was parsed
out of one message of an allowed sender (never the body). `transaction.receipt_category` is what
a matched receipt says the line is; no collector writes it.

Revision ID: dashboards_0034
Revises: dashboards_0033
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "dashboards_0034"
down_revision: str | Sequence[str] | None = "dashboards_0033"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "finance"


def upgrade() -> None:
    stamp = sa.DateTime(timezone=True)
    op.add_column(
        "transaction", sa.Column("receipt_category", sa.String(24), nullable=True), schema=SCHEMA
    )
    op.create_table(
        "gmail_token",
        sa.Column("id", sa.SmallInteger(), nullable=False),
        sa.Column("access_token", sa.Text(), nullable=True),
        sa.Column("refresh_token", sa.Text(), nullable=False),
        sa.Column("expires_at", stamp, nullable=False),
        sa.Column("revoked_at", stamp, nullable=True),
        sa.Column("synced_until", stamp, nullable=True),
        sa.Column("last_ok_at", stamp, nullable=True),
        sa.Column("last_error", sa.String(40), nullable=True),
        sa.Column("updated_at", stamp, server_default=sa.func.now(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.CheckConstraint("id = 1", name="ck_gmail_token_single"),
        schema=SCHEMA,
    )
    op.create_table(
        "receipt",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("message_id", sa.String(64), nullable=False),
        sa.Column("source", sa.String(8), nullable=False),
        sa.Column("kind", sa.String(8), nullable=False),
        sa.Column("received_at", stamp, nullable=False),
        sa.Column("paid_on", sa.Date(), nullable=False),
        sa.Column("merchant", sa.String(120), nullable=True),
        sa.Column("reference", sa.String(40), nullable=True),
        sa.Column("amount", sa.BigInteger(), nullable=True),
        sa.Column("currency", sa.String(3), nullable=True),
        sa.Column("items", sa.Text(), nullable=True),
        sa.Column("transaction_id", sa.Uuid(), nullable=True),
        sa.Column("created_at", stamp, server_default=sa.func.now(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.ForeignKeyConstraint(
            ["transaction_id"], [f"{SCHEMA}.transaction.id"], ondelete="SET NULL"
        ),
        sa.UniqueConstraint("message_id", name="uq_receipt_message_id"),
        sa.UniqueConstraint("transaction_id", name="uq_receipt_transaction_id"),
        sa.CheckConstraint("source IN ('uber', 'amazon', 'klarna')", name="ck_receipt_source"),
        sa.CheckConstraint(
            "kind IN ('trip', 'eats', 'order', 'plan', 'upcoming', 'payment', 'ignored')",
            name="ck_receipt_kind",
        ),
        sa.CheckConstraint(
            "currency IS NULL OR currency ~ '^[A-Z]{3}$'", name="ck_receipt_currency"
        ),
        sa.CheckConstraint("(amount IS NULL) = (currency IS NULL)", name="ck_receipt_amount_pair"),
        schema=SCHEMA,
    )
