"""Finance: two more categories (`fees`, `education`) and the owner's rules per payee.

`transaction.payee_key` is the payee reduced to its lower-case letters and digits (the counterparty
when there is one, else the description; punctuation and whole-number words such as store numbers
dropped), kept by the database itself as a generated column of the immutable function
`finance.payee_key`, so every writer gets it and the rules below always find the same key.
`finance.category_rule` holds one owner's rule per payee key; what a page shows is the line's own
override, else the rule of its payee, else the category worked out by the collector (and, for a
payee left in `other`, the language-model review's verdict kept in `finance.merchant_verdict`).

Revision ID: dashboards_0035
Revises: dashboards_0034
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "dashboards_0035"
down_revision: str | Sequence[str] | None = "dashboards_0034"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CATEGORIES = (
    "'housing_utilities', 'groceries', 'eating_out', 'transport', 'subscriptions', 'health', "
    "'shopping', 'entertainment', 'debt', 'income', 'transfers', 'transfers_out', 'cash', "
    "'fees', 'education', 'other'"
)
OLD_CATEGORIES = (
    "'housing_utilities', 'groceries', 'eating_out', 'transport', 'subscriptions', 'health', "
    "'shopping', 'entertainment', 'debt', 'income', 'transfers', 'transfers_out', 'cash', 'other'"
)
DROP = (
    "DO $$ DECLARE name text; BEGIN "
    "FOR name IN SELECT conname FROM pg_constraint "
    "WHERE conrelid = 'finance.transaction'::regclass AND contype = 'c' "
    "AND pg_get_constraintdef(oid) LIKE '%' || 'COLUMN' || ' IS NULL%' LOOP "
    "EXECUTE format('ALTER TABLE finance.transaction DROP CONSTRAINT %I', name); END LOOP; END $$"
)
PAYEE_KEY = r"""
CREATE FUNCTION finance.payee_key(counterparty text, description text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $fn$
SELECT NULLIF(btrim(regexp_replace(regexp_replace(regexp_replace(
    lower(COALESCE(NULLIF(btrim(counterparty), ''), description, '')),
    '[^a-z0-9]+', ' ', 'g'), '\m[0-9]+\M', ' ', 'g'), ' +', ' ', 'g')), '')
$fn$
"""


def _checks(categories: str) -> None:
    for column in ("category", "category_override"):
        op.execute(DROP.replace("COLUMN", column))
        op.execute(
            f"ALTER TABLE finance.transaction ADD CONSTRAINT ck_transaction_{column}_set "
            f"CHECK ({column} IS NULL OR {column} IN ({categories}))"
        )


def upgrade() -> None:
    _checks(CATEGORIES)
    op.execute(PAYEE_KEY)
    op.execute(
        "ALTER TABLE finance.transaction ADD COLUMN payee_key text "
        "GENERATED ALWAYS AS (finance.payee_key(counterparty, description)) STORED"
    )
    op.create_index(
        "ix_transaction_payee_key", "transaction", ["payee_key"], schema="finance", unique=False
    )
    op.create_table(
        "category_rule",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("payee_key", sa.Text(), nullable=False),
        sa.Column("category", sa.String(24), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.UniqueConstraint("payee_key", name="uq_category_rule_payee_key"),
        sa.CheckConstraint(f"category IN ({CATEGORIES})", name="ck_category_rule_category"),
        schema="finance",
    )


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
    op.drop_table("category_rule", schema="finance")
    op.drop_index("ix_transaction_payee_key", table_name="transaction", schema="finance")
    op.execute("ALTER TABLE finance.transaction DROP COLUMN payee_key")
    op.execute("DROP FUNCTION finance.payee_key(text, text)")
    op.execute(
        "UPDATE finance.transaction SET category = 'other' WHERE category IN ('fees', 'education')"
    )
    op.execute(
        "UPDATE finance.transaction SET category_override = 'other' "
        "WHERE category_override IN ('fees', 'education')"
    )
    _checks(OLD_CATEGORIES)
