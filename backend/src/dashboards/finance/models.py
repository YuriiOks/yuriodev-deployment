"""The tables of the `finance` schema, as migrations `dashboards_0007` to `0009` create them.

The migration also makes two transaction indexes, on `(account_id, booked_at DESC, id DESC)` and
`(booked_at DESC, id DESC)`; they only matter to queries, so they are not declared here.

Kept apart from the task tables: their own declarative base and metadata (schema `finance`), so
nothing here is ever mixed into `src.dashboards.models.Base`. Money is `BigInteger` minor units
plus an ISO 4217 alpha code; there is no float column.
"""

import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Computed,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    MetaData,
    Numeric,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    Uuid,
    false,
    func,
    select,
    true,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, column_property, mapped_column
from sqlalchemy.sql import Select

SCHEMA = "finance"
CONNECTION_STATUSES = ("ok", "needs_reconsent", "paused")
ACCOUNT_KINDS = ("current", "credit_card", "savings", "pot", "business")
OVERDRAFT_KINDS = ("current", "business")  # the only kinds that can have an overdraft


class FinanceBase(DeclarativeBase):
    metadata = MetaData(schema=SCHEMA)


class Connection(FinanceBase):
    """One link to a provider (one token, one consent). `status` is for the page to show."""

    __tablename__ = "connection"
    __table_args__ = (
        UniqueConstraint("provider", "ref", name="uq_connection_provider_ref"),
        CheckConstraint(
            "(brand_bg IS NULL) = (brand_fg IS NULL) AND "
            "(brand_bg IS NULL OR (brand_bg ~ '^#[0-9a-f]{6}$' AND brand_fg ~ '^#[0-9a-f]{6}$'))",
            name="ck_connection_brand",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    provider: Mapped[str] = mapped_column(String(32), nullable=False)
    ref: Mapped[str] = mapped_column(String(64), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="ok")
    status_changed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    last_ok_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_error: Mapped[str | None] = mapped_column(String(32), nullable=True)
    # Entered by hand (migration `dashboards_0015`): no collector reads it, `last_ok_at` is the
    # date its newest data is as of, and the owner may name it and colour it himself.
    manual: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=false())
    display_name: Mapped[str | None] = mapped_column(String(60), nullable=True)
    # The connector a bank is read through (migration `dashboards_0026`): `lunchflow`, else null.
    source: Mapped[str | None] = mapped_column(String(24), nullable=True)
    brand_bg: Mapped[str | None] = mapped_column(String(7), nullable=True)
    brand_fg: Mapped[str | None] = mapped_column(String(7), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class Account(FinanceBase):
    __tablename__ = "account"
    __table_args__ = (
        UniqueConstraint("provider", "external_id", name="uq_account_provider_external_id"),
        CheckConstraint("currency ~ '^[A-Z]{3}$'", name="ck_account_currency"),
        CheckConstraint("mask_last4 ~ '^[0-9]{4}$'", name="ck_account_mask_last4"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    connection_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey(f"{SCHEMA}.connection.id"), nullable=False
    )
    provider: Mapped[str] = mapped_column(String(32), nullable=False)
    external_id: Mapped[str] = mapped_column(String(64), nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    type: Mapped[str | None] = mapped_column(String(32), nullable=True)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    mask_last4: Mapped[str | None] = mapped_column(String(4), nullable=True)
    balance: Mapped[int] = mapped_column(BigInteger, nullable=False)
    credit_limit: Mapped[int] = mapped_column(BigInteger, nullable=False, server_default="0")
    # Where `balance` comes from (migration `dashboards_0027`): `ledger` (booked), `available`
    # (the bank only gave what can be spent, overdraft included: `available_amount`) or `derived`
    # (that figure less the owner's overdraft limit).
    balance_basis: Mapped[str] = mapped_column(String(12), nullable=False, server_default="ledger")
    available_amount: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    balance_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    opened_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # How a page presents it (migration `dashboards_0011`): the kind, a pot's current account and
    # goal, a current account's overdraft, a neutral sub-type label.
    kind: Mapped[str] = mapped_column(String(16), nullable=False, server_default="current")
    parent_account_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey(f"{SCHEMA}.account.id"), nullable=True
    )
    goal_amount: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    overdraft_limit: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    # The owner's own figure (migration `dashboards_0013`), written by no collector: it wins over
    # whatever the bank sends.
    overdraft_limit_override: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    # The owner's say on a connector account (migration `dashboards_0032`), written by no
    # collector: `kind_override` (`credit_card` | `current`) beats the collector's rule for the
    # kind, `credit_limit_override` is the limit of a connector credit card (the connector sends
    # none) and the collector writes `credit_limit` from it on every read.
    kind_override: Mapped[str | None] = mapped_column(String(16), nullable=True)
    credit_limit_override: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    # The owner's switch for a connector current account: the bank's untyped figure already
    # includes his overdraft (false: it is the ledger balance). No collector writes it.
    figure_includes_overdraft: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=false()
    )
    label: Mapped[str | None] = mapped_column(String(60), nullable=True)
    # True when the collector made the name up (from the type and currency): a page writes its own.
    name_generated: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=false())
    archived: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=false())
    synced_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    backfilled_from: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    backfill_done: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=false())
    empty_streak: Mapped[int] = mapped_column(SmallInteger, nullable=False, server_default="0")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class Transaction(FinanceBase):
    __tablename__ = "transaction"
    __table_args__ = (
        UniqueConstraint("account_id", "external_id", name="uq_transaction_account_id_external_id"),
        CheckConstraint("currency ~ '^[A-Z]{3}$'", name="ck_transaction_currency"),
        CheckConstraint(
            "original_currency IS NULL OR original_currency ~ '^[A-Z]{3}$'",
            name="ck_transaction_original_currency",
        ),
        CheckConstraint(
            "(original_amount IS NULL) = (original_currency IS NULL)",
            name="ck_transaction_original_pair",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    account_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey(f"{SCHEMA}.account.id"), nullable=False
    )
    external_id: Mapped[str] = mapped_column(String(64), nullable=False)
    booked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    amount: Mapped[int] = mapped_column(BigInteger, nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    original_amount: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    original_currency: Mapped[str | None] = mapped_column(String(3), nullable=True)
    description: Mapped[str] = mapped_column(String(500), nullable=False, server_default="")
    counterparty: Mapped[str | None] = mapped_column(String(200), nullable=True)
    category_code: Mapped[str | None] = mapped_column(String(16), nullable=True)
    balance_after: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    pending: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=false())
    internal_transfer: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=false())
    declined: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=false())
    settled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # False for a statement line that had only a day: it is booked at noon of that day.
    time_known: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=true())
    # True once the owner set or cleared internal_transfer by hand: a refetch or the pairing of
    # own-card moves never changes it again.
    transfer_locked: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=false())
    # The normalised category (null until worked out) and the owner's override, which no collector
    # writes: what a page shows is the override, else the category, else "other".
    category: Mapped[str | None] = mapped_column(String(24), nullable=True)
    category_override: Mapped[str | None] = mapped_column(String(24), nullable=True)
    # What a matched e-mail receipt says the line is (`receipts.match_receipts`): below the
    # owner's override and his payee rules, above the bank's own code. No collector writes it.
    receipt_category: Mapped[str | None] = mapped_column(String(24), nullable=True)
    # The payee reduced to lower-case letters and digits (migration `dashboards_0035`), kept by the
    # database as a generated column: what an owner's `CategoryRule` matches.
    payee_key: Mapped[str | None] = mapped_column(
        Text, Computed("finance.payee_key(counterparty, description)", persisted=True)
    )
    # The same reduction of the DESCRIPTION first (migration `dashboards_0039`): an aggregator's
    # counterparty is often one generic label shared by hundreds of lines while the description
    # names what was paid, so the AI review asks about this key, not about `payee_key`.
    merchant_key: Mapped[str | None] = mapped_column(
        Text,
        Computed("finance.payee_key(NULLIF(description, ''), counterparty)", persisted=True),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class CategoryRule(FinanceBase):
    """The owner's category for every payment to one payee (`payee_key`). It sits above the
    category a collector worked out and below a line's own override."""

    __tablename__ = "category_rule"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    payee_key: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    category: Mapped[str] = mapped_column(String(24), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


# The category of the owner's rule for a line's payee (null when there is none), as a scalar
# subquery that reads the line it is selected with; every `select(Transaction)` carries it as
# `rule_category`.
RULE_CATEGORY = (
    select(CategoryRule.category)
    .where(CategoryRule.payee_key == Transaction.payee_key)
    .correlate(Transaction)
    .scalar_subquery()
)
Transaction.__mapper__.add_property("rule_category", column_property(RULE_CATEGORY))


class MerchantVerdict(FinanceBase):
    """What the language-model review decided about one merchant (`finance/review.py`, keyed by
    `transaction.merchant_key`): reused by every line of it. `category` is null when the model was
    unsure or answered outside the fixed set: the merchant is flagged for the owner. `version` is
    the prompt and threshold the verdict was made with: a verdict of an older version is asked
    again, and an unsure one is asked again after a while."""

    __tablename__ = "merchant_verdict"

    merchant_key: Mapped[str] = mapped_column(Text, primary_key=True)
    category: Mapped[str | None] = mapped_column(String(24), nullable=True)
    confidence: Mapped[int] = mapped_column(SmallInteger, nullable=False)  # percent
    source: Mapped[str] = mapped_column(String(8), nullable=False, server_default="ai")
    model: Mapped[str] = mapped_column(String(60), nullable=False)
    decided_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    version: Mapped[int] = mapped_column(SmallInteger, nullable=False, server_default="1")


# The review's category for a line's payee (null: none, or unsure), and whether the review was
# unsure about it; each line carries both as `ai_category` and `ai_unsure`.
AI_CATEGORY = (
    select(MerchantVerdict.category)
    .where(MerchantVerdict.merchant_key == Transaction.merchant_key)
    .correlate(Transaction)
    .scalar_subquery()
)
AI_UNSURE = (
    select(MerchantVerdict.merchant_key)
    .where(
        MerchantVerdict.merchant_key == Transaction.merchant_key,
        MerchantVerdict.category.is_(None),
    )
    .correlate(Transaction)
    .exists()
)
Transaction.__mapper__.add_property("ai_category", column_property(AI_CATEGORY))
Transaction.__mapper__.add_property("ai_unsure", column_property(AI_UNSURE))


class FxRate(FinanceBase):
    """The latest rate of a currency against hryvnia (`quote`): units of `quote` per one `base`.
    One row per currency, replaced on every refresh; `as_of` is the source's own time."""

    __tablename__ = "fx_rate"

    base: Mapped[str] = mapped_column(String(3), primary_key=True)
    quote: Mapped[str] = mapped_column(String(3), primary_key=True)
    rate: Mapped[Decimal] = mapped_column(Numeric(24, 12), nullable=False)
    as_of: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    source: Mapped[str] = mapped_column(String(24), nullable=False)
    fetched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class MonzoToken(FinanceBase):
    """Monzo's OAuth state for one connection: owned by the Monzo provider, never selected by the
    API. The tokens are stored as the provider issued them (see deploy/README.md, "Finance")."""

    __tablename__ = "monzo_token"

    connection_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey(f"{SCHEMA}.connection.id"), primary_key=True
    )
    access_token: Mapped[str] = mapped_column(Text, nullable=False)
    refresh_token: Mapped[str | None] = mapped_column(Text, nullable=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    user_id: Mapped[str] = mapped_column(String(64), nullable=False)
    # Set when the API first answered: the owner approved the client in the app. The five
    # minutes in which the whole history can be read start then.
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    approval_deadline: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class MonzoOAuthState(FinanceBase):
    """A consent `state` that was handed out: only its hash is kept, single use, short lived."""

    __tablename__ = "monzo_oauth_state"

    state_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


RECURRING_KINDS = (
    "subscription",
    "debt",
    "utility",
    "insurance",
    "housing",
    "service",
    "one_time",
)
RECURRING_FREQUENCIES = ("once", "daily", "weekly", "monthly", "yearly")


class Recurring(FinanceBase):
    """A payment the owner makes again and again (or once, on a date), entered by hand: through
    the API, the MCP tools or an import. Amounts are minor units of `currency`; `amount` is what
    is paid (positive). `next_payment_date` moves on by itself once a matching transaction is
    seen (see `recurring_service.roll_forward`). Nothing here is ever sent to a bank."""

    __tablename__ = "recurring"
    __table_args__ = (
        UniqueConstraint("external_ref", name="uq_recurring_external_ref"),
        CheckConstraint(
            "kind IN ('subscription', 'debt', 'utility', 'insurance', 'housing', 'service', "
            "'one_time')",
            name="ck_recurring_kind",
        ),
        CheckConstraint(
            "frequency IN ('once', 'daily', 'weekly', 'monthly', 'yearly')",
            name="ck_recurring_frequency",
        ),
        CheckConstraint(
            "frequency_interval BETWEEN 1 AND 366",
            name="ck_recurring_frequency_interval",
        ),
        CheckConstraint("currency ~ '^[A-Z]{3}$'", name="ck_recurring_currency"),
        CheckConstraint("amount >= 0", name="ck_recurring_amount"),
        CheckConstraint(
            "color IS NULL OR color ~ '^#[0-9a-f]{6}$'",
            name="ck_recurring_color",
        ),
        CheckConstraint(
            "icon_url IS NULL OR icon_url ~ '^https://'",
            name="ck_recurring_icon_url",
        ),
        CheckConstraint(
            "reminder_days IS NULL OR reminder_days BETWEEN 0 AND 90",
            name="ck_recurring_reminder_days",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    external_ref: Mapped[str | None] = mapped_column(String(80), nullable=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    amount: Mapped[int] = mapped_column(BigInteger, nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    frequency: Mapped[str] = mapped_column(String(8), nullable=False)
    frequency_interval: Mapped[int] = mapped_column(
        SmallInteger, nullable=False, server_default="1"
    )
    start_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    next_payment_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    payment_type: Mapped[str | None] = mapped_column(String(40), nullable=True)
    payment_mode: Mapped[str | None] = mapped_column(String(40), nullable=True)
    category: Mapped[str | None] = mapped_column(String(40), nullable=True)
    notes: Mapped[str | None] = mapped_column(String(2000), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="true")
    auto_renew: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=false())
    payment_method: Mapped[str | None] = mapped_column(String(80), nullable=True)
    account_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey(f"{SCHEMA}.account.id", ondelete="SET NULL"), nullable=True
    )
    match_text: Mapped[str | None] = mapped_column(String(80), nullable=True)
    reminder_days: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    icon_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    # The image the server fetched from icon_url (a data URI) and the URL that was for.
    icon_data: Mapped[str | None] = mapped_column(Text, nullable=True)
    icon_checked_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    website: Mapped[str | None] = mapped_column(String(255), nullable=True)
    icon_error: Mapped[str | None] = mapped_column(String(40), nullable=True)  # why a fetch failed
    icon_retry_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    icon_manual: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=false())
    color: Mapped[str | None] = mapped_column(String(7), nullable=True)
    is_installment: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=false())
    total_installments: Mapped[int | None] = mapped_column(Integer, nullable=True)
    completed_installments: Mapped[int | None] = mapped_column(Integer, nullable=True)
    total_owed: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    remaining_balance: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    creditor: Mapped[str | None] = mapped_column(String(120), nullable=True)
    target_amount: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    current_saved: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    recipient: Mapped[str | None] = mapped_column(String(120), nullable=True)
    last_paid_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    # Written by the roll-forward (migration `dashboards_0017`): the date a transaction last
    # matched (not the owner saying "paid"), how many instalments were only passed by the schedule
    # (never confirmed by a line), and the outcome of the last three due dates ("1" matched).
    last_matched_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    # The day of the month the dates keep (31 stays 31 through February); migration `0018`.
    anchor_day: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    assumed_installments: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    recent_outcomes: Mapped[str] = mapped_column(String(3), nullable=False, server_default="")
    last_charged_amount: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    last_transaction_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey(f"{SCHEMA}.transaction.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class AttentionState(FinanceBase):
    """What the owner did with an attention item (`key` names the condition and its occasion, so a
    new occasion is a new key): dismissed for good, or snoozed until a time."""

    __tablename__ = "attention_state"
    __table_args__ = (
        CheckConstraint("state IN ('dismissed', 'snoozed')", name="ck_attention_state_state"),
        CheckConstraint(
            "state = 'dismissed' OR until IS NOT NULL",
            name="ck_attention_state_until",
        ),
    )

    key: Mapped[str] = mapped_column(String(200), primary_key=True)
    state: Mapped[str] = mapped_column(String(10), nullable=False)
    until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class RecurringMatch(FinanceBase):
    """A transaction that paid one due date of a payment: written when the roll-forward matches
    it, so one transaction can pay one payment once, and a due date is settled once."""

    __tablename__ = "recurring_match"
    __table_args__ = (UniqueConstraint("transaction_id", name="uq_recurring_match_transaction"),)

    recurring_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey(f"{SCHEMA}.recurring.id", ondelete="CASCADE"), primary_key=True
    )
    due_date: Mapped[date] = mapped_column(Date, primary_key=True)
    transaction_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey(f"{SCHEMA}.transaction.id", ondelete="CASCADE"), nullable=False
    )


class GmailToken(FinanceBase):
    """The one Gmail consent (read-only scope): owned by the receipts reader, never selected by
    the API. Stored as issued, like Monzo's pair (see deploy/README.md, "Receipts")."""

    __tablename__ = "gmail_token"
    __table_args__ = (CheckConstraint("id = 1", name="ck_gmail_token_single"),)

    id: Mapped[int] = mapped_column(SmallInteger, primary_key=True)
    access_token: Mapped[str | None] = mapped_column(Text, nullable=True)
    refresh_token: Mapped[str] = mapped_column(Text, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    synced_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_ok_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_error: Mapped[str | None] = mapped_column(String(40), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class Receipt(FinanceBase):
    """What was read out of one receipt e-mail: parsed fields and the message id, never the body.
    `kind='ignored'` is a message of an allowed sender that is not a receipt (kept so it is not
    fetched again). `transaction_id` is the bank line it was matched to, if any."""

    __tablename__ = "receipt"
    __table_args__ = (
        UniqueConstraint("message_id", name="uq_receipt_message_id"),
        UniqueConstraint("transaction_id", name="uq_receipt_transaction_id"),
        CheckConstraint("source IN ('uber', 'amazon', 'klarna')", name="ck_receipt_source"),
        CheckConstraint(
            "kind IN ('trip', 'eats', 'order', 'plan', 'upcoming', 'payment', 'ignored')",
            name="ck_receipt_kind",
        ),
        CheckConstraint("currency IS NULL OR currency ~ '^[A-Z]{3}$'", name="ck_receipt_currency"),
        CheckConstraint("(amount IS NULL) = (currency IS NULL)", name="ck_receipt_amount_pair"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    message_id: Mapped[str] = mapped_column(String(64), nullable=False)
    source: Mapped[str] = mapped_column(String(8), nullable=False)
    kind: Mapped[str] = mapped_column(String(8), nullable=False)
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    # The day the money moves: the due date of an upcoming instalment, else the day received.
    paid_on: Mapped[date] = mapped_column(Date, nullable=False)
    merchant: Mapped[str | None] = mapped_column(String(120), nullable=True)
    reference: Mapped[str | None] = mapped_column(String(40), nullable=True)
    amount: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    currency: Mapped[str | None] = mapped_column(String(3), nullable=True)
    items: Mapped[str | None] = mapped_column(Text, nullable=True)  # one item title per line
    transaction_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey(f"{SCHEMA}.transaction.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


def subscription_match_ids() -> Select[uuid.UUID]:
    """The transactions that paid a recurring payment of kind `subscription` (a line in
    `recurring_match`): they are the category `subscriptions`, whatever the bank's code says."""
    return (
        select(RecurringMatch.transaction_id)
        .join(Recurring, Recurring.id == RecurringMatch.recurring_id)
        .where(Recurring.kind == "subscription")
    )
