"""Finance: the review asks about the merchant, not about a generic counterparty.

An aggregator's counterparty is often one generic label shared by hundreds of lines while the
description names what was paid, so the first review pass (keyed by `payee_key`, counterparty
first) asked the model about labels no one could sort and stored "unsure" for almost all of
them. `transaction.merchant_key` is the same reduction as `payee_key` with the DESCRIPTION read
first; `finance.merchant_verdict` is keyed by it (the column is renamed), carries a `version` (the
prompt and threshold it was made with), and the verdicts of the first pass, made under the wrong
key, are dropped so they are asked again.

Revision ID: dashboards_0039
Revises: dashboards_0038
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "dashboards_0039"
down_revision: str | Sequence[str] | None = "dashboards_0038"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE finance.transaction ADD COLUMN merchant_key text "
        "GENERATED ALWAYS AS (finance.payee_key(NULLIF(description, ''), counterparty)) STORED"
    )
    op.create_index(
        "ix_transaction_merchant_key",
        "transaction",
        ["merchant_key"],
        schema="finance",
        unique=False,
    )
    op.execute("DELETE FROM finance.merchant_verdict")  # made under the wrong key
    op.alter_column(
        "merchant_verdict", "payee_key", new_column_name="merchant_key", schema="finance"
    )
    op.add_column(
        "merchant_verdict",
        sa.Column("version", sa.SmallInteger(), server_default="1", nullable=False),
        schema="finance",
    )


def downgrade() -> None:
    op.drop_column("merchant_verdict", "version", schema="finance")
    op.alter_column(
        "merchant_verdict", "merchant_key", new_column_name="payee_key", schema="finance"
    )
    op.drop_index("ix_transaction_merchant_key", table_name="transaction", schema="finance")
    op.execute("ALTER TABLE finance.transaction DROP COLUMN merchant_key")
