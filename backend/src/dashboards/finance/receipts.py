"""Receipt e-mails (Uber, Amazon, Klarna) turned into data that enriches the bank lines.

- `parse` is pure: a decoded message in, parsed fields out. Nothing of the body is stored, only
  the fields of `Parsed` and the Gmail message id. A message of an allowed sender that is not a
  receipt (a sign-in code, an advert) is kept as `kind='ignored'` so it is not fetched again.
- `match_receipts` links a receipt to one bank line by amount, currency and a window of days. It
  is idempotent: a linked receipt and a used line are never looked at again. An Uber receipt sets
  the line's `receipt_category` (`transport` for a trip, `eating_out` for Uber Eats), which sits
  below the owner's override and above the bank's code (`service.effective_category`).
- A Klarna plan becomes one `finance.recurring` row (`external_ref` `klarna:<reference>`, an
  instalment debt), created once and then owned by the recurring machinery and the owner: that is
  how its next payment reaches `/finance/upcoming`, the attention list and the debts.
- `ReceiptsCollector` runs in the finance loop; a failure only fails its own tick.

Never log a subject, merchant, item, amount or reference: counts and error kinds only.
"""

import json
import logging
import re
import uuid
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from typing import Any

import httpx
from mcp.server.mcpserver import MCPServer
from pydantic import BaseModel, ConfigDict, SecretStr
from sqlalchemy import and_, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from src.core.http import UpstreamError
from src.dashboards.finance import gmail
from src.dashboards.finance.gmail import Message
from src.dashboards.finance.models import GmailToken, Receipt, Recurring, Transaction

logger = logging.getLogger("yuriodev.finance")

SYMBOLS = {"£": "GBP", "€": "EUR", "$": "USD"}
MONEY = re.compile(r"([£€$])\s?(\d{1,3}(?:,\d{3})+|\d+)\.(\d{2})(?!\d)")
STRIP_TOKEN = re.compile(
    r"(?P<paid>\bPaid)|(?P<day>\d{1,2}) (?P<month>[A-Z][a-z]{2})(?![a-z])|" + MONEY.pattern
)
MONTHS = {
    name: number
    for number, name in enumerate(
        ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"), 1
    )
}
ORDER_ID = re.compile(r"\b\d{3}-\d{7}-\d{7}\b")
REFERENCE = re.compile(r"^[A-Za-z0-9-]{4,40}$")
CATEGORY = {"trip": "transport", "eats": "eating_out"}
KEYWORDS = {"uber": ("uber",), "amazon": ("amazon", "amzn"), "klarna": ("klarna",)}
FIRST_LOOKBACK = timedelta(days=90)
OVERLAP = timedelta(days=2)
EVERY = timedelta(minutes=30)
RETRY = timedelta(minutes=10)
BATCH = 20
MATCH_BEFORE = timedelta(days=2)
MATCH_AFTER = timedelta(days=5)
MATCH_AGE = timedelta(days=120)


@dataclass(frozen=True)
class Plan:
    reference: str
    merchant: str
    currency: str
    instalment: int
    next_due: date
    total_installments: int
    completed: int | None
    total_owed: int | None
    remaining: int | None


@dataclass(frozen=True)
class Parsed:
    kind: str
    paid_on: date
    merchant: str | None = None
    reference: str | None = None
    amount: int | None = None
    currency: str | None = None
    items: tuple[str, ...] = ()
    plan: Plan | None = None


def money(text: str | None) -> tuple[int, str] | None:
    """The first amount in `text` as exact minor units and its currency, or None."""
    found = MONEY.search(text or "")
    return _minor(found.group(1), found.group(2), found.group(3)) if found else None


def _minor(symbol: str, units: str, cents: str) -> tuple[int, str]:
    return int(units.replace(",", "")) * 100 + int(cents), SYMBOLS[symbol]


def after_label(text: str, *labels: str) -> tuple[int, str] | None:
    """The first amount that follows one of the labels (tried in order) within a short distance."""
    for label in labels:
        found = re.search(rf"\b{re.escape(label)}\b[^£€$]{{0,80}}?{MONEY.pattern}", text)
        if found:
            return _minor(found.group(1), found.group(2), found.group(3))
    return None


def _pair(found: tuple[int, str] | None) -> tuple[int | None, str | None]:
    return found if found is not None else (None, None)


def _lines(text: str) -> list[str]:
    return [line.strip() for line in text.splitlines() if line.strip().strip("-")]


def field(lines: list[str], label: str) -> str | None:
    """The line under the line that is exactly `label`."""
    for index, line in enumerate(lines[:-1]):
        if line == label:
            return lines[index + 1]
    return None


def parse(message: Message) -> Parsed:
    day = message.received_at.date()
    if message.source == "uber":
        return _uber(message, day)
    if message.source == "amazon":
        return _amazon(message, day)
    return _klarna(message, day)


def _uber(message: Message, day: date) -> Parsed:
    subject = message.subject.lower()
    if "uber eats" in subject:
        kind = "eats"
    elif "trip with uber" in subject:
        kind = "trip"
    else:
        return Parsed("ignored", day)
    amount, currency = _pair(after_label(message.text, "Total"))
    merchant = "Uber Eats" if kind == "eats" else "Uber"
    return Parsed(kind, day, merchant, amount=amount, currency=currency)


def _amazon(message: Message, day: date) -> Parsed:
    if not message.subject.startswith("Ordered:"):
        return Parsed("ignored", day)
    items: list[str] = []
    title = re.search(r"'(.{1,200}?)'", message.subject)
    if title:
        items.append(title.group(1))
    more = re.search(r"and (\d{1,3}) more item", message.subject)
    if more:
        items.append(f"+{more.group(1)} more")
    order = ORDER_ID.search(message.text)
    amount, currency = _pair(after_label(message.text, "Order Total", "Grand Total", "Total"))
    reference = order.group(0) if order else None
    return Parsed("order", day, "Amazon", reference, amount, currency, tuple(items))


def _strip(text: str) -> tuple[list[str | tuple[int, str]], list[tuple[int, str]]]:
    """Klarna's schedule strip: its labels (`"paid"` or a (day, month) pair) and as many amounts.
    The strip is the first run of two or more labels directly followed by at least as many
    amounts; sentences around it hold amounts but no labels."""
    labels: list[str | tuple[int, str]] = []
    amounts: list[tuple[int, str]] = []
    for token in STRIP_TOKEN.finditer(text):
        if token.group("paid") or token.group("day"):
            if amounts:
                if len(labels) >= 2 and len(amounts) >= len(labels):
                    break
                labels, amounts = [], []
            if token.group("paid"):
                labels.append("paid")
            else:
                labels.append((int(token.group("day")), token.group("month")))
        elif labels:
            amounts.append(_minor(token.group(4), token.group(5), token.group(6)))
    if len(labels) < 2 or len(amounts) < len(labels):
        return [], []
    return labels, amounts[: len(labels)]


def _on_or_after(day: int, month: str, start: date) -> date | None:
    number = MONTHS.get(month)
    if number is None:
        return None
    for year in (start.year, start.year + 1):
        try:
            found = date(year, number, day)
        except ValueError:
            continue
        if found >= start:
            return found
    return None


def _klarna(message: Message, day: date) -> Parsed:
    subject = message.subject.lower()
    lines = _lines(message.text)
    reference = field(lines, "Klarna order reference")
    if "code" in subject or reference is None or not REFERENCE.match(reference):
        return Parsed("ignored", day)
    merchant = (field(lines, "Summary") or "")[:120] or None
    kind = "upcoming" if "upcoming" in subject else "payment" if "received" in subject else "plan"
    head = message.text.split("\nSummary", 1)[0]
    labels, amounts = _strip(head)
    paid_on, amount = day, money(head)
    plan: Plan | None = None
    upcoming: list[tuple[int, date]] = []
    for index, label in enumerate(labels):
        if isinstance(label, tuple):
            due = _on_or_after(label[0], label[1], day - timedelta(days=3))
            if due is not None:
                upcoming.append((index, due))
    paid = [index for index, label in enumerate(labels) if label == "paid"]
    if kind == "plan":
        amount = amounts[paid[0]] if paid else money(field(lines, "Down payment"))
    elif kind == "upcoming" and upcoming:
        paid_on, amount = upcoming[0][1], amounts[upcoming[0][0]]
    if upcoming and merchant:
        plan = _plan(lines, reference, merchant, kind, labels, amounts, paid, upcoming[0])
    value, currency = _pair(amount)
    return Parsed(kind, paid_on, merchant, reference, value, currency, plan=plan)


def _plan(
    lines: list[str],
    reference: str,
    merchant: str,
    kind: str,
    labels: list[str | tuple[int, str]],
    amounts: list[tuple[int, str]],
    paid: list[int],
    nearest: tuple[int, date],
) -> Plan:
    option = field(lines, "Payment option") or ""
    count = re.search(r"Pay in (\d{1,2})\b", option)
    months = re.search(r"Pay over (\d{1,2}) months", option)
    total = len(labels)
    if count:
        total = int(count.group(1))
    elif months:
        total = int(months.group(1)) + 1  # the down payment and one instalment a month
    owed = money(field(lines, "Total"))
    instalment, currency = amounts[nearest[0]]
    whole_strip = len(labels) >= total or kind == "plan"
    settled = sum(amounts[index][0] for index in paid)
    return Plan(
        reference=reference,
        merchant=merchant,
        currency=currency,
        instalment=instalment,
        next_due=nearest[1],
        total_installments=max(total, len(labels)),
        completed=len(paid) if whole_strip else None,
        total_owed=owed[0] if owed else None,
        remaining=max(0, owed[0] - settled) if owed and whole_strip else None,
    )


async def store(session: AsyncSession, message: Message, parsed: Parsed) -> bool:
    """Keep what was parsed (once per message) and, for a new Klarna plan, its payment row."""
    created = await session.execute(
        insert(Receipt)
        .values(
            id=uuid.uuid4(),
            message_id=message.id,
            source=message.source,
            kind=parsed.kind,
            received_at=message.received_at,
            paid_on=parsed.paid_on,
            merchant=parsed.merchant,
            reference=parsed.reference,
            amount=parsed.amount,
            currency=parsed.currency,
            items="\n".join(parsed.items) or None,
        )
        .on_conflict_do_nothing(index_elements=[Receipt.message_id])
        .returning(Receipt.id)
    )
    plan = parsed.plan
    if plan is not None:
        await session.execute(
            insert(Recurring)
            .values(
                id=uuid.uuid4(),
                external_ref=f"klarna:{plan.reference}",
                name=f"Klarna: {plan.merchant}"[:120],
                kind="debt",
                amount=plan.instalment,
                currency=plan.currency,
                frequency="monthly",
                frequency_interval=1,
                next_payment_date=plan.next_due,
                anchor_day=plan.next_due.day,
                is_installment=True,
                total_installments=plan.total_installments,
                completed_installments=plan.completed,
                total_owed=plan.total_owed,
                remaining_balance=plan.remaining,
                creditor="Klarna",
                match_text="klarna",
            )
            .on_conflict_do_nothing(index_elements=[Recurring.external_ref])
        )
    return created.first() is not None


async def match_receipts(session: AsyncSession, now: datetime) -> int:
    """Link each unmatched receipt to the one bank line it paid, if that is certain. A line is
    used once; several equal candidates are only told apart by the sender's name in the line."""
    waiting = (
        await session.scalars(
            select(Receipt)
            .where(
                Receipt.transaction_id.is_(None),
                Receipt.amount.is_not(None),
                Receipt.kind != "ignored",
                Receipt.received_at >= now - MATCH_AGE,
            )
            .order_by(Receipt.received_at)
        )
    ).all()
    linked = 0
    for receipt in waiting:
        start = datetime.combine(receipt.paid_on, time.min, UTC) - MATCH_BEFORE
        end = datetime.combine(receipt.paid_on, time.max, UTC) + MATCH_AFTER
        out = -(receipt.amount or 0)
        rows = (
            await session.scalars(
                select(Transaction)
                .where(
                    Transaction.booked_at.between(start, end),
                    Transaction.declined.is_(False),
                    Transaction.internal_transfer.is_(False),
                    or_(
                        and_(Transaction.amount == out, Transaction.currency == receipt.currency),
                        and_(
                            Transaction.original_amount == out,
                            Transaction.original_currency == receipt.currency,
                        ),
                    ),
                    Transaction.id.not_in(
                        select(Receipt.transaction_id).where(Receipt.transaction_id.is_not(None))
                    ),
                )
                .order_by(Transaction.booked_at, Transaction.id)
            )
        ).all()
        chosen = _choose(list(rows), receipt)
        if chosen is None:
            continue
        receipt.transaction_id = chosen.id
        category = CATEGORY.get(receipt.kind)
        if category is not None:
            chosen.receipt_category = category
        await session.flush()
        linked += 1
    return linked


def _choose(rows: list[Transaction], receipt: Receipt) -> Transaction | None:
    if len(rows) <= 1:
        return rows[0] if rows else None
    words = KEYWORDS[receipt.source]
    named = [
        row
        for row in rows
        if any(word in f"{row.description} {row.counterparty or ''}".lower() for word in words)
    ]
    if not named:
        return None
    return min(named, key=lambda row: abs((row.booked_at - receipt.received_at).total_seconds()))


class ReceiptsCollector:
    """Reads new allowed messages (at most `BATCH` a tick, oldest first), stores what they say and
    matches receipts to bank lines. Without a consent it makes no call at all."""

    name = "receipts"

    def __init__(self, client_id: SecretStr, client_secret: SecretStr) -> None:
        self._id = client_id
        self._secret = client_secret
        self._next_at: datetime | None = None

    async def collect(
        self,
        client: httpx.AsyncClient,
        sessions: async_sessionmaker[AsyncSession],
        now: datetime,
    ) -> dict[str, int]:
        if self._next_at is not None and now < self._next_at:
            return {"calls": 0}
        self._next_at = now + RETRY
        try:
            token = await gmail.usable_token(client, sessions, self._id, self._secret, now)
            if token is None:
                return {"calls": 0}
            return await self._read(client, sessions, token, now)
        except UpstreamError as exc:
            await gmail.note_sync(sessions, now, error=exc.kind[:40])
            raise

    async def _read(
        self,
        client: httpx.AsyncClient,
        sessions: async_sessionmaker[AsyncSession],
        token: str,
        now: datetime,
    ) -> dict[str, int]:
        async with sessions() as session:
            reached = await session.scalar(select(GmailToken.synced_until))
        since = (reached - OVERLAP if reached else now - FIRST_LOOKBACK).date()
        ids = await gmail.list_ids(client, token, since)
        async with sessions() as session:
            known = set(
                await session.scalars(select(Receipt.message_id).where(Receipt.message_id.in_(ids)))
            )
        todo = [ident for ident in reversed(ids) if ident not in known]
        stored = 0
        for ident in todo[:BATCH]:
            message = await gmail.read_message(client, token, ident)
            if message is None:
                continue
            async with sessions() as session, session.begin():
                stored += await store(session, message, parse(message))
        async with sessions() as session, session.begin():
            matched = await match_receipts(session, now)
        done = len(todo) <= BATCH
        await gmail.note_sync(sessions, now, synced_until=now if done else None)
        self._next_at = now + EVERY if done else now
        return {"calls": 1 + min(len(todo), BATCH), "stored": stored, "matched": matched}


class ReceiptOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: uuid.UUID
    source: str
    kind: str
    received_at: datetime
    paid_on: date
    merchant: str | None
    reference: str | None
    amount: int | None
    currency: str | None
    items: list[str]
    transaction_id: uuid.UUID | None


class PlanOut(BaseModel):
    """A Klarna plan as its payment row stands now (`/finance/recurring/{id}` has the rest)."""

    model_config = ConfigDict(extra="forbid")

    id: uuid.UUID
    name: str
    reference: str
    amount: int
    currency: str
    next_payment_date: date | None
    total_installments: int | None
    completed_installments: int | None
    total_owed: int | None
    remaining_balance: int | None


class StatusOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    configured: bool
    connected: bool
    needs_reconsent: bool
    last_ok_at: datetime | None
    last_error: str | None
    senders: list[str]


async def list_receipts(
    session: AsyncSession, limit: int = 100, unmatched_only: bool = False
) -> list[ReceiptOut]:
    """Newest first, never the ignored messages."""
    query = select(Receipt).where(Receipt.kind != "ignored")
    if unmatched_only:
        query = query.where(Receipt.transaction_id.is_(None))
    rows = await session.scalars(query.order_by(Receipt.received_at.desc()).limit(limit))
    return [
        ReceiptOut(
            id=row.id,
            source=row.source,
            kind=row.kind,
            received_at=row.received_at,
            paid_on=row.paid_on,
            merchant=row.merchant,
            reference=row.reference,
            amount=row.amount,
            currency=row.currency,
            items=row.items.split("\n") if row.items else [],
            transaction_id=row.transaction_id,
        )
        for row in rows
    ]


async def list_plans(session: AsyncSession) -> list[PlanOut]:
    """The active Klarna plans, the next payment first."""
    rows = await session.scalars(
        select(Recurring)
        .where(Recurring.external_ref.like("klarna:%"), Recurring.is_active.is_(True))
        .order_by(Recurring.next_payment_date.asc().nulls_last(), Recurring.name)
    )
    return [
        PlanOut(
            id=row.id,
            name=row.name,
            reference=(row.external_ref or "").removeprefix("klarna:"),
            amount=row.amount,
            currency=row.currency,
            next_payment_date=row.next_payment_date,
            total_installments=row.total_installments,
            completed_installments=row.completed_installments,
            total_owed=row.total_owed,
            remaining_balance=row.remaining_balance,
        )
        for row in rows
    ]


async def status(session: AsyncSession, configured: bool) -> StatusOut:
    row = (await session.execute(select(GmailToken))).scalar_one_or_none()
    return StatusOut(
        configured=configured,
        connected=row is not None and row.revoked_at is None,
        needs_reconsent=row is not None and row.revoked_at is not None,
        last_ok_at=row.last_ok_at if row else None,
        last_error=row.last_error if row else None,
        senders=sorted(gmail.SENDERS),
    )


def register_mcp(server: MCPServer[Any], scope: Any) -> None:
    @server.tool(structured_output=False)
    async def finance_receipts(limit: int = 50, unmatched_only: bool = False) -> str:
        """E-mail receipts read from the owner's mailbox (Uber trips and Uber Eats orders, Amazon
        orders with item titles, Klarna payments), newest first: amount in minor units with its
        currency, and the id of the bank transaction each one was matched to (null when none)."""
        async with scope("finance_receipts") as (session, _):
            rows = await list_receipts(session, max(1, min(limit, 200)), unmatched_only)
            return _json({"receipts": [row.model_dump(mode="json") for row in rows]})

    @server.tool(structured_output=False)
    async def finance_payment_plans() -> str:
        """The owner's active Klarna payment plans: instalment and what is left in minor units,
        the next payment date and how many instalments are done. Each is also a recurring
        payment (same id), so it appears in finance_upcoming."""
        async with scope("finance_payment_plans") as (session, _):
            rows = await list_plans(session)
            return _json({"plans": [row.model_dump(mode="json") for row in rows]})


def _json(value: Any) -> str:
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False)
