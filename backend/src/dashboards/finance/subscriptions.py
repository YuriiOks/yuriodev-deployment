"""Subscription tracking: find the account that pays each recurring payment, check the charges
against the bank's lines, and report what was seen and what was not.

The owner's recurring payments are his own notes; most carry no paying account, so the matching of
`recurring_service.roll_forward` never ran for them. `discover` looks, for every active payment
with no account, for its charges in all open accounts the dashboard reads (money out, not declined,
not internal, text only: `recurring.text_matches`, never the amount or the currency, a 21 dollar
plan is booked in pounds and prices change) over roughly the last three periods. Charges on one
account link the payment to it (so `roll_forward` matches it from then on) and the charges found are
remembered as matches of their own periods; charges on several accounts, or none, link nothing and
are reported. Nothing is guessed and a payment the owner linked is never touched.

`subscriptions_report` is the one function REST, MCP and the assistant call: it runs `discover`
and `roll_forward` (writes inside a read, idempotent, like `roll_forward` before it) and answers
with the active subscriptions and their status, totals, and `untracked` candidates: charges of the
last 13 months that match no recurring payment, grouped and scored by `detection`. It creates
nothing for them.
"""

import uuid
from collections import defaultdict
from collections.abc import Mapping, Sequence
from datetime import date, datetime, timedelta, tzinfo
from fractions import Fraction
from typing import Literal

from pydantic import BaseModel, ConfigDict
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql import Select

from src.dashboards.finance.categories import merchant_name
from src.dashboards.finance.detection import Frequency, analyse, normalise_merchant
from src.dashboards.finance.fx import Display
from src.dashboards.finance.models import Account, Recurring, RecurringMatch, Transaction
from src.dashboards.finance.recurring import (
    EARLY_DAYS,
    LATE_DAYS,
    frequency_of,
    grace_end,
    squash,
    text_matches,
)
from src.dashboards.finance.recurring_service import (
    _data_to,
    _outcome,
    _reach,
    paid_figure,
    roll_forward,
)
from src.dashboards.finance.schemas import DisplayOut, display_fields
from src.dashboards.finance.service import day_start
from src.dashboards.service import guarded

PERIODS_LOOKED_BACK = 3
LOOKBACK_FLOOR_DAYS = 30
MIN_NEEDLE = 4  # letters and digits a name needs to be looked for in every account
MAX_MATCH_TEXT = 80  # the column's length
LOOKBACK_CAP_DAYS = 400
UNTRACKED_DAYS = 400  # about 13 months: enough for a yearly charge to repeat
MAX_UNTRACKED = 50

Status = Literal["seen", "late", "missed", "not_seen", "ambiguous"]
Outcome = tuple[Literal["linked", "ambiguous", "none"], tuple[uuid.UUID, ...]]

_RESPONSE = ConfigDict(extra="forbid", frozen=True)


# ---- pure rules ---------------------------------------------------------------------------------


def period_days(frequency: str, interval: int) -> int:
    """About how many days one period of a payment is (a month 31, a year 366)."""
    base = {"daily": 1, "weekly": 7, "monthly": 31, "yearly": 366}.get(frequency, 31)
    return base * max(interval, 1)


def monthly_equivalent(amount: int, frequency: str, interval: int) -> int | None:
    """What a payment costs per month, in its own currency and minor units (rounded half to
    even); None for one that happens once."""
    step = max(interval, 1)
    per = {
        "daily": Fraction(amount * 365, 12 * step),
        "weekly": Fraction(amount * 52, 12 * step),
        "monthly": Fraction(amount, step),
        "yearly": Fraction(amount, 12 * step),
    }.get(frequency)
    return None if per is None else round(per)


def lookback_days(row: Recurring) -> int:
    span = period_days(frequency_of(row.kind, row.frequency), row.frequency_interval)
    return min(max(PERIODS_LOOKED_BACK * span, LOOKBACK_FLOOR_DAYS), LOOKBACK_CAP_DAYS)


def _open_accounts() -> Select[uuid.UUID]:
    return select(Account.id).where(Account.archived.is_(False))


def _needle(row: Recurring) -> tuple[str, bool]:
    return row.match_text or row.name, row.match_text is None


def _names(row: Recurring, line: Transaction) -> bool:
    needle, reverse = _needle(row)
    return text_matches(needle, line.counterparty, line.description, reverse=reverse)


def _discovery_needle(row: Recurring) -> str | None:
    """What discovery looks for: `match_text`, else the name (which must fit `match_text`, where
    it is stored when the payment is linked), at least four letters and digits long."""
    needle = row.match_text or row.name
    if len(squash(needle)) < MIN_NEEDLE or len(needle) > MAX_MATCH_TEXT:
        return None
    return needle


def _discovered(needle: str, line: Transaction) -> bool:
    """Forward only: the needle inside the line's text, never the counterparty inside the name
    (a payment "Acme One" must not take every charge of "Acme")."""
    return text_matches(needle, line.counterparty, line.description, reverse=False)


def _gap(row: Recurring, line: Transaction) -> int:
    figure = paid_figure(row, line)
    return 0 if figure is None else abs(figure - row.amount)


# ---- discovery ----------------------------------------------------------------------------------


def _remember(
    session: AsyncSession,
    row: Recurring,
    found: Sequence[Transaction],
    used: set[uuid.UUID],
    taken: set[tuple[uuid.UUID, date]],
    now: datetime,
    zone: tzinfo,
) -> None:
    """Keep the charges found when a payment was linked as matches of their own periods (one line
    per period, the closest to the recorded amount; newest first among equals), so the report can
    say when it was last seen and the lines count as subscriptions. A line in the window of the
    next due date is left to `roll_forward`."""
    today = now.astimezone(zone).date()
    span = period_days(frequency_of(row.kind, row.frequency), row.frequency_interval)
    due = row.next_payment_date
    chosen: dict[int, Transaction] = {}
    for line in found:  # newest first
        day = line.booked_at.astimezone(zone).date()
        if line.id in used or (row.id, day) in taken:
            continue
        if due is not None and (day - due).days in range(-EARLY_DAYS, LATE_DAYS + 1):
            continue
        slot = (today - day).days // span
        best = chosen.get(slot)
        if best is None or _gap(row, line) < _gap(row, best):
            chosen[slot] = line
    lines = sorted(chosen.values(), key=lambda t: (t.booked_at, str(t.id)))
    for line in lines:
        day = line.booked_at.astimezone(zone).date()
        session.add(RecurringMatch(recurring_id=row.id, due_date=day, transaction_id=line.id))
        used.add(line.id)
        taken.add((row.id, day))
        if row.kind == "subscription":
            line.category = "subscriptions"
    if not lines:
        return
    latest = lines[-1]
    day = latest.booked_at.astimezone(zone).date()
    if row.last_matched_on is None or row.last_matched_on < day:
        row.last_matched_on = day
        row.last_paid_on = day
        row.last_charged_amount = paid_figure(row, latest)
        row.last_transaction_id = latest.id
        _outcome(row, "1")


@guarded
async def discover(session: AsyncSession, now: datetime, zone: tzinfo) -> dict[uuid.UUID, Outcome]:
    """Link every active payment with no paying account to the one account its charges are on.
    Returns, per payment that had none, `linked`, `ambiguous` (charges on several accounts: the
    accounts are named) or `none`. Idempotent: a payment that has an account is not looked at."""
    rows = (
        await session.scalars(
            select(Recurring)
            .where(Recurring.is_active.is_(True), Recurring.account_id.is_(None))
            .order_by(Recurring.name, Recurring.id)
            .with_for_update()
        )
    ).all()
    if not rows:
        return {}
    since = now - timedelta(days=max(lookback_days(row) for row in rows))
    lines = (
        await session.scalars(
            select(Transaction)
            .where(
                Transaction.account_id.in_(_open_accounts()),
                Transaction.booked_at >= since,
                Transaction.amount < 0,
                Transaction.declined.is_(False),
                Transaction.internal_transfer.is_(False),
            )
            .order_by(Transaction.booked_at.desc(), Transaction.id)
        )
    ).all()
    used: set[uuid.UUID] = set(await session.scalars(select(RecurringMatch.transaction_id)))
    taken = {
        (m.recurring_id, m.due_date)
        for m in await session.scalars(
            select(RecurringMatch).where(RecurringMatch.recurring_id.in_([r.id for r in rows]))
        )
    }
    result: dict[uuid.UUID, Outcome] = {}
    for row in rows:
        cutoff = now - timedelta(days=lookback_days(row))
        needle = _discovery_needle(row)
        found = (
            []
            if needle is None
            else [t for t in lines if t.booked_at >= cutoff and _discovered(needle, t)]
        )
        accounts = tuple(sorted({t.account_id for t in found}, key=str))
        if not accounts:
            result[row.id] = ("none", ())
        elif len(accounts) > 1:
            result[row.id] = ("ambiguous", accounts)
        else:
            row.account_id = accounts[0]
            if not row.match_text and needle is not None:
                # What was looked for is kept, so that `roll_forward` matches this payment the
                # same way (forward only) and never by a counterparty inside its name.
                row.match_text = needle
            row.updated_at = now
            result[row.id] = ("linked", accounts)
            _remember(session, row, found, used, taken, now, zone)
    await session.commit()
    return result


# ---- the report ---------------------------------------------------------------------------------


class MoneyByCurrency(BaseModel):
    model_config = _RESPONSE

    currency: str
    amount: int


class MoneyTotal(BaseModel):
    """A sum per currency, and in the display currency (each currency's part converted once;
    `complete` is false when one had no rate and is left out of `display_amount`)."""

    model_config = _RESPONSE

    by_currency: list[MoneyByCurrency]
    display_amount: int
    complete: bool


class SubscriptionItem(BaseModel):
    model_config = _RESPONSE

    id: uuid.UUID
    name: str
    amount: int  # each time, positive, in `currency`
    currency: str
    frequency: str
    frequency_interval: int
    monthly_amount: int | None  # per month in `currency`; null for a payment that happens once
    next_payment_date: date | None
    account_id: uuid.UUID | None  # the paying account; null when none could be told
    provider: str | None
    status: Status
    candidate_account_ids: list[uuid.UUID]  # `ambiguous`: the accounts its charges are on
    category: str | None  # the owner's own free-text category of the payment
    last_matched_on: date | None
    # The last matched charge as the bank booked it (its own currency, which can differ from the
    # plan's: a dollar plan is booked in pounds).
    last_matched_amount: int | None
    last_matched_currency: str | None
    display_monthly_amount: int | None
    converted: bool


class SubscriptionTotals(BaseModel):
    model_config = _RESPONSE

    planned_per_month: MoneyTotal  # every active subscription's monthly equivalent
    seen_this_month: MoneyTotal  # what matched charges of this month came to (bank amounts)
    not_seen_per_month: MoneyTotal  # planned per month of the `not_seen` ones: the gap
    ambiguous_per_month: MoneyTotal  # planned per month of the `ambiguous` ones
    counts: dict[str, int]  # subscriptions per status


class UntrackedItem(BaseModel):
    """A candidate subscription found in the bank's lines (nothing is created for it)."""

    model_config = _RESPONSE

    name: str  # the normalised merchant name
    currency: str
    count: int
    frequency: Frequency
    confidence: float  # 0 to 1: how regular the charges are
    first_date: date
    last_date: date
    last_amount: int  # positive, as booked
    display_last_amount: int | None
    converted: bool
    provider: str | None  # of the account the last charge was on
    category: str  # the last charge's category


class SubscriptionsOut(BaseModel):
    model_config = _RESPONSE

    as_of: date
    display: DisplayOut
    subscriptions: list[SubscriptionItem]
    totals: SubscriptionTotals
    untracked: list[UntrackedItem]


def _total(parts: Mapping[str, int], display: Display) -> MoneyTotal:
    shown = {currency: display.convert(amount, currency) for currency, amount in parts.items()}
    return MoneyTotal(
        by_currency=[MoneyByCurrency(currency=c, amount=parts[c]) for c in sorted(parts)],
        display_amount=sum(v for v in shown.values() if v is not None),
        complete=all(v is not None for v in shown.values()),
    )


def _status(
    row: Recurring,
    outcome: Outcome | None,
    today: date,
    reach: dict[uuid.UUID, date | None],
) -> Status:
    if row.account_id is None:
        return "ambiguous" if outcome is not None and outcome[0] == "ambiguous" else "not_seen"
    due = row.next_payment_date
    if due is not None and today > due:
        over = grace_end(due)
        return "missed" if today > over and _data_to(reach, row, over) else "late"
    last = row.last_matched_on
    if last is None:
        return "not_seen"
    span = period_days(frequency_of(row.kind, row.frequency), row.frequency_interval)
    return "seen" if (today - last).days <= span + LATE_DAYS else "missed"


async def _untracked(
    session: AsyncSession, now: datetime, zone: tzinfo, display: Display
) -> list[UntrackedItem]:
    """Candidates the owner has not entered: money-out lines of the last 13 months that match no
    recurring payment, grouped by normalised merchant name and currency, kept when a group has
    two charges or more, or one whose category is already `subscriptions`; best first."""
    today = now.astimezone(zone).date()
    lines = (
        await session.scalars(
            select(Transaction)
            .where(
                Transaction.account_id.in_(_open_accounts()),
                Transaction.booked_at >= day_start(today - timedelta(days=UNTRACKED_DAYS), zone),
                Transaction.amount < 0,
                Transaction.declined.is_(False),
                Transaction.internal_transfer.is_(False),
                Transaction.id.not_in(select(RecurringMatch.transaction_id)),
            )
            .order_by(Transaction.booked_at, Transaction.id)
        )
    ).all()
    tracked = (await session.scalars(select(Recurring).where(Recurring.is_active.is_(True)))).all()
    groups: dict[tuple[str, str], list[Transaction]] = defaultdict(list)
    for line in lines:
        name = normalise_merchant(merchant_name(line.counterparty, line.description))
        if name and not any(_names(row, line) for row in tracked):
            groups[(name, line.currency)].append(line)
    wanted = {
        key: members
        for key, members in groups.items()
        if len(members) >= 2 or _category_of(members[-1]) == "subscriptions"
    }
    last_accounts = {members[-1].account_id for members in wanted.values()}
    named = await session.execute(
        select(Account.id, Account.provider).where(Account.id.in_(last_accounts))
    )
    providers = {account_id: provider for account_id, provider in named.all()}
    found: list[UntrackedItem] = []
    for (name, currency), members in wanted.items():
        days = [m.booked_at.astimezone(zone).date() for m in members]
        frequency, confidence = analyse(days, [-m.amount for m in members])
        last = members[-1]
        found.append(
            UntrackedItem(
                name=name,
                currency=currency,
                count=len(members),
                frequency=frequency,
                confidence=confidence,
                first_date=days[0],
                last_date=days[-1],
                last_amount=-last.amount,
                display_last_amount=display.convert(-last.amount, currency),
                converted=display.converted(currency),
                provider=providers.get(last.account_id),
                category=_category_of(last),
            )
        )
    found.sort(key=lambda u: (-u.confidence, -u.last_date.toordinal(), u.name, u.currency))
    return found[:MAX_UNTRACKED]


def _category_of(line: Transaction) -> str:
    by_rule = getattr(line, "rule_category", None)
    return line.category_override or by_rule or line.category or "other"


@guarded
async def subscriptions_report(
    session: AsyncSession, now: datetime, zone: tzinfo, display: Display
) -> SubscriptionsOut:
    """Discover, roll forward, then report (see the module docstring)."""
    outcomes = await discover(session, now, zone)
    await roll_forward(session, now, zone)
    today = now.astimezone(zone).date()
    rows = (
        await session.scalars(
            select(Recurring)
            .where(Recurring.is_active.is_(True), Recurring.kind == "subscription")
            .order_by(Recurring.name, Recurring.id)
        )
    ).all()
    reach = await _reach(session, rows, zone)
    ids = {row.account_id for row in rows if row.account_id}
    named = await session.execute(select(Account.id, Account.provider).where(Account.id.in_(ids)))
    providers = {account_id: provider for account_id, provider in named.all()}
    wanted = {row.last_transaction_id for row in rows if row.last_transaction_id}
    last_lines = await session.scalars(select(Transaction).where(Transaction.id.in_(wanted)))
    booked = {t.id: t for t in last_lines}
    items: list[SubscriptionItem] = []
    planned: dict[str, int] = defaultdict(int)
    gap: dict[str, int] = defaultdict(int)
    unsure: dict[str, int] = defaultdict(int)
    counts: dict[str, int] = defaultdict(int)
    for row in rows:
        outcome = outcomes.get(row.id)
        status = _status(row, outcome, today, reach)
        counts[status] += 1
        frequency = frequency_of(row.kind, row.frequency)
        monthly = monthly_equivalent(row.amount, frequency, row.frequency_interval)
        if monthly is not None:
            planned[row.currency] += monthly
            if status == "not_seen":
                gap[row.currency] += monthly
            elif status == "ambiguous":
                unsure[row.currency] += monthly
        line = booked.get(row.last_transaction_id) if row.last_transaction_id else None
        items.append(
            SubscriptionItem(
                id=row.id,
                name=row.name,
                amount=row.amount,
                currency=row.currency,
                frequency=frequency,
                frequency_interval=row.frequency_interval,
                monthly_amount=monthly,
                next_payment_date=row.next_payment_date,
                account_id=row.account_id,
                provider=providers.get(row.account_id) if row.account_id else None,
                status=status,
                category=row.category,
                candidate_account_ids=list(outcome[1]) if status == "ambiguous" and outcome else [],
                last_matched_on=row.last_matched_on,
                last_matched_amount=None if line is None else abs(line.amount),
                last_matched_currency=None if line is None else line.currency,
                display_monthly_amount=(
                    None if monthly is None else display.convert(monthly, row.currency)
                ),
                converted=display.converted(row.currency),
            )
        )
    first = today.replace(day=1)
    following = (first + timedelta(days=32)).replace(day=1)
    seen_rows = await session.execute(
        select(Transaction.currency, func.sum(-Transaction.amount))
        .join(RecurringMatch, RecurringMatch.transaction_id == Transaction.id)
        .join(Recurring, Recurring.id == RecurringMatch.recurring_id)
        .where(
            Recurring.is_active.is_(True),
            Recurring.kind == "subscription",
            Transaction.booked_at >= day_start(first, zone),
            Transaction.booked_at < day_start(following, zone),
        )
        .group_by(Transaction.currency)
    )
    seen = {currency: int(total) for currency, total in seen_rows.all()}
    currencies = {i.currency for i in items} | set(seen)
    untracked = await _untracked(session, now, zone, display)
    currencies |= {u.currency for u in untracked}
    return SubscriptionsOut(
        as_of=today,
        display=DisplayOut(**display_fields(display, currencies)),
        subscriptions=items,
        totals=SubscriptionTotals(
            planned_per_month=_total(planned, display),
            seen_this_month=_total(seen, display),
            not_seen_per_month=_total(gap, display),
            ambiguous_per_month=_total(unsure, display),
            counts=dict(counts),
        ),
        untracked=untracked,
    )
