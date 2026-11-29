"""Lunch Flow, a paid connector to the owner's own banks, through its REST API.

Sources (read on 2026-11-29): https://docs.lunchflow.app/llms-full.txt (the "REST API" destination
and the API reference index) and the answers the owner's own account gave. What this relies on:

- `https://lunchflow.app/api/v1` answers 308 to `https://www.lunchflow.app/api/v1`: the `www` host
  is the fixed one, redirects stay off, the key is sent in the `x-api-key` header of each request.
- `GET /accounts` -> `{accounts: [{id, connection_id, name, institution_name, institution_logo,
  provider, status, ...}], total}`; several accounts of one bank share a `connection_id`.
  `GET /accounts/{id}/balance` and `GET /accounts/{id}/transactions` (`include_pending=true`,
  `include_raw=true`; a transaction has `id`, `amount` (a decimal number, money out negative),
  `currency`, `date`, `merchant`, `description`, a pending flag). The reference says `from`/`to`
  filter by date, the destination FAQ says date filtering is not available (all accessible
  transactions come back, about 90 days for GoCardless): `from`/`to` are sent and the answer is
  filtered again here, so both readings give the same result.
- Lunch Flow refreshes a bank about once a day and a PSD2 consent lasts 90 days: the collector
  reads at most `READS_PER_DAY` times a day (never asks Lunch Flow to refresh), and an account
  whose `status` says the consent ended, or a bank that answers 401/403/410, puts that bank's
  connection in `needs_reconsent` (the existing `reconsent` attention item, naming the bank).
- No rate limit is published. Requests are `CALL_GAP` apart; a 429 pauses through the manager.

One collector, many banks: each account goes to a connection of the underlying bank's provider id
(`provider_for`: a built-in table of public brands by name prefix, then the owner's own
`LUNCHFLOW_PROVIDER_MAP`, else a slug of the name), `connection.source` = `lunchflow`. A manual
connection of that provider is taken over like Starling's and Wise's (`takeover.py`).

Privacy: an account's `name` may be a bare IBAN or a holder's name, so it is never stored or shown;
the display name is built from the institution and the currency, and only the last four digits of
an IBAN-like value are kept (the column only holds four digits). The logo URL is never fetched.
Nothing is logged but counts and kinds.
"""

import asyncio
import hashlib
import json
import re
import uuid
from collections.abc import Awaitable, Callable, Mapping, Sequence
from datetime import UTC, date, datetime, time, timedelta
from typing import Any

import httpx
from pydantic import SecretStr
from sqlalchemy import case, literal_column, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from src.core.http import UpstreamError
from src.dashboards.finance.base import TransactionData
from src.dashboards.finance.brands import BRANDS, Brand
from src.dashboards.finance.categories import categorize, merchant_name
from src.dashboards.finance.models import Account, Connection, Transaction
from src.dashboards.finance.parsing import bad, iso_code, last4, safe_id, text
from src.dashboards.finance.readonly import LUNCHFLOW_HOST, bank_get
from src.dashboards.finance.takeover import take_over_manual
from src.dashboards.finance.wise import minor_units

SOURCE = "lunchflow"
READS_PER_DAY = 4
READ_EVERY = timedelta(hours=24 / READS_PER_DAY)
CALL_GAP = timedelta(seconds=2)
HISTORY = timedelta(days=100)  # asked for; the service returns about 90 days
INSERT_CHUNK = 500
# Public brands by lower-case name prefix. A bank that must not be named in the repository has no
# entry: the owner maps it in `LUNCHFLOW_PROVIDER_MAP` (a secret setting), else it gets a slug.
KNOWN_PREFIXES = (
    ("lloyds", "lloyds"),
    ("barclays", "barclays"),
    ("aqua", "aqua"),
    ("revolut", "revolut"),
    ("paypal", "paypal"),
)
ENDED = ("expir", "revok", "suspend", "error", "inactive", "renew", "reauth", "disconnect", "fail")
IBAN_LIKE = re.compile(r"[A-Za-z]{2}\d{2}[A-Za-z0-9 ]{10,40}")
NUMBER_LIKE = re.compile(r"[0-9][0-9 \-]{7,}")
CREDIT_HINTS = ("credit", "card")


def slug(name: str) -> str:
    cleaned = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:32].strip("-")
    return cleaned or "bank"


def parse_provider_map(value: str | None) -> dict[str, str]:
    """The owner's `{"<lower-case name prefix>": "<provider id>"}`; anything malformed is ignored
    (never a startup error, never logged)."""
    if not value:
        return {}
    try:
        data = json.loads(value)
    except ValueError:
        return {}
    if not isinstance(data, dict):
        return {}
    found: dict[str, str] = {}
    for key, target in data.items():
        valid = isinstance(key, str) and isinstance(target, str) and key.strip()
        if valid and re.fullmatch(r"[a-z0-9][a-z0-9-]{0,31}", target):
            found[key.strip().lower()] = target
    return found


def provider_for(institution: str, own: Mapping[str, str]) -> str:
    lowered = " ".join(institution.lower().split())
    for prefix, target in own.items():
        if lowered.startswith(prefix):
            return target
    for prefix, target in KNOWN_PREFIXES:
        if lowered.startswith(prefix):
            return target
    return slug(lowered)


def secret_like(value: object) -> bool:
    """True for an IBAN or an account number, which is never shown."""
    if not isinstance(value, str):
        return False
    return bool(IBAN_LIKE.fullmatch(value.strip()) or NUMBER_LIKE.fullmatch(value.strip()))


def tail_digits(value: object) -> str | None:
    return last4(re.sub(r"\s|-", "", value)) if isinstance(value, str) else None


def mask_of(row: Mapping[str, Any]) -> str | None:
    """The last four digits of an account number the answer carries, else of a `name` that is
    itself an IBAN or number (the only part of it that is kept)."""
    for key in ("iban", "account_number", "accountNumber"):
        if (tail := tail_digits(row.get(key))) is not None:
            return tail
    return tail_digits(row.get("name")) if secret_like(row.get("name")) else None


def consent_ended(status: object) -> bool:
    return isinstance(status, str) and any(word in status.lower() for word in ENDED)


def amount_of(value: object) -> object:
    if isinstance(value, dict):
        for key in ("amount", "value", "balance"):
            if key in value:
                return value[key]
    return value


def rows_of(body: Any, key: str) -> list[Any]:
    rows = body.get(key) if isinstance(body, dict) else body
    if not isinstance(rows, list):
        raise bad()
    return rows


def parse_day(value: object) -> date:
    if not isinstance(value, str):
        raise bad()
    try:
        return date.fromisoformat(value[:10])
    except ValueError:
        raise bad() from None


def transaction_id(value: object) -> str:
    """The stable id as the key; one that is not URL-safe or long becomes its hash."""
    raw = value if isinstance(value, str) else str(value) if isinstance(value, int) else ""
    if not raw or isinstance(value, bool):
        raise bad()
    try:
        return safe_id(raw)
    except UpstreamError:
        return "h" + hashlib.sha256(raw.encode()).hexdigest()[:32]


def parse_transaction(row: Any, currency: str) -> TransactionData:
    if not isinstance(row, dict):
        raise bad()
    day = parse_day(row.get("date"))
    amount = minor_units(row.get("amount"), currency)
    pending = row.get("isPending", row.get("is_pending", row.get("pending"))) is True
    merchant = text(row.get("merchant"), 200)
    description = text(row.get("description"), 500) or merchant or ""
    return TransactionData(
        external_id=transaction_id(row.get("id")),
        booked_at=datetime.combine(day, time(12, 0), tzinfo=UTC),
        amount=amount,
        currency=currency,
        original_amount=None,
        original_currency=None,
        description=description,
        counterparty=merchant,
        category_code=None,
        balance_after=None,
        pending=pending,
        category=categorize("lunchflow", None, amount, False, merchant_name(merchant, description)),
    )


class LunchFlowCollector:
    name = SOURCE

    def __init__(
        self,
        api_key: SecretStr,
        own_providers: Mapping[str, str] | None = None,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
    ) -> None:
        self._key = api_key
        self._own = dict(own_providers or {})
        self._sleep = sleep
        self._next_read: datetime | None = None

    def _headers(self) -> dict[str, str]:
        return {"x-api-key": self._key.get_secret_value()}

    async def _get(
        self, client: httpx.AsyncClient, path: str, params: dict[str, str | int] | None = None
    ) -> Any:
        return await bank_get(
            client, LUNCHFLOW_HOST, f"/api/v1{path}", headers=self._headers(), params=params
        )

    async def collect(
        self,
        client: httpx.AsyncClient,
        sessions: async_sessionmaker[AsyncSession],
        now: datetime,
    ) -> dict[str, int]:
        counts = {"calls": 0, "accounts": 0, "added": 0, "updated": 0, "skipped": 0}
        if self._next_read is not None and now < self._next_read:
            return counts
        self._next_read = now + READ_EVERY  # a failure waits as long: no retry storm
        try:
            await self._read(client, sessions, now, counts)
        except UpstreamError as exc:
            if exc.kind == "auth":
                await self._mark_all(sessions, now, "auth")
            raise
        return counts

    async def _read(
        self,
        client: httpx.AsyncClient,
        sessions: async_sessionmaker[AsyncSession],
        now: datetime,
        counts: dict[str, int],
    ) -> None:
        listing = rows_of(await self._get(client, "/accounts"), "accounts")
        counts["calls"] += 1
        seen: set[str] = set()
        for row in listing:
            if not isinstance(row, dict):
                raise bad()
            account_id = safe_id(str(row.get("id")))
            institution = text(row.get("institution_name"), 80) or "Bank"
            provider = provider_for(institution, self._own)
            link_ref = f"lf-{safe_id(str(row.get('connection_id', account_id)))}"
            ended = consent_ended(row.get("status"))
            read: tuple[str, int, list[TransactionData]] | None = None
            if not ended:
                try:
                    read = await self._read_account(client, row, account_id, now, counts)
                except UpstreamError as exc:
                    if exc.kind not in ("auth", "not_found", "bad_status"):
                        raise
                    ended = True  # this bank's consent, not the key: the key worked for the list
            counts["accounts"] += 1
            seen.add(f"lf-{account_id}")
            added, updated = await self._store(
                sessions, row, provider, institution, link_ref, read, ended, now
            )
            counts["added"] += added
            counts["updated"] += updated
            if read is None and not ended:
                counts["skipped"] += 1
        if listing:
            await self._archive_gone(sessions, seen, now)

    async def _read_account(
        self,
        client: httpx.AsyncClient,
        row: dict[str, Any],
        account_id: str,
        now: datetime,
        counts: dict[str, int],
    ) -> tuple[str, int, list[TransactionData]] | None:
        await self._sleep(CALL_GAP.total_seconds())
        balance = await self._get(client, f"/accounts/{account_id}/balance")
        counts["calls"] += 1
        await self._sleep(CALL_GAP.total_seconds())
        start = (now - HISTORY).date().isoformat()
        params: dict[str, str | int] = {
            "include_pending": "true",
            "from": start,
            "to": now.date().isoformat(),
        }
        body = await self._get(client, f"/accounts/{account_id}/transactions", params)
        counts["calls"] += 1
        rows = rows_of(body, "transactions")
        currency = self._currency(row, balance, rows)
        if currency is None:
            return None  # no currency anywhere: nothing is guessed
        minor = minor_units(amount_of(amount_of(balance)), currency)
        floor = (now - HISTORY).date()
        items = [
            item
            for item in (parse_transaction(r, currency) for r in rows)
            if item.booked_at.date() >= floor
        ]
        return currency, minor, items

    @staticmethod
    def _currency(row: dict[str, Any], balance: Any, rows: list[Any]) -> str | None:
        candidates: list[object] = []
        if isinstance(balance, dict):
            inner = balance.get("balance")
            candidates.append(balance.get("currency"))
            candidates.append(inner.get("currency") if isinstance(inner, dict) else None)
        candidates.append(row.get("currency"))
        candidates.extend(r.get("currency") for r in rows if isinstance(r, dict))
        for value in candidates:
            if isinstance(value, str) and re.fullmatch(r"[A-Z]{3}", value):
                return iso_code(value)
        return None

    async def _store(
        self,
        sessions: async_sessionmaker[AsyncSession],
        row: dict[str, Any],
        provider: str,
        institution: str,
        link_ref: str,
        read: tuple[str, int, list[TransactionData]] | None,
        ended: bool,
        now: datetime,
    ) -> tuple[int, int]:
        if read is None and not ended:
            return 0, 0  # nothing usable came back: no connection is made for it
        brand = BRANDS.get(provider)
        shown = brand.name if brand else institution
        async with sessions() as session, session.begin():
            connection = await self._connection(session, provider, link_ref, shown, brand, now)
            if ended:
                if connection.status == "ok":
                    connection.status_changed_at = now
                connection.status = "needs_reconsent"
                connection.last_error = "consent"
                return 0, 0
            if read is None:
                return 0, 0
            currency, balance, items = read
            mask = mask_of(row)
            kind_text = str(row.get("type", row.get("account_type", ""))).lower()
            kind = "credit_card" if any(h in kind_text for h in CREDIT_HINTS) else "current"
            external = f"lf-{safe_id(str(row.get('id')))}"
            values = {
                "name": f"{shown} · {currency}",
                "type": None,
                "currency": currency,
                "mask_last4": mask,
                "balance": balance,
                "credit_limit": 0,
                "balance_at": now,
                "kind": kind,
                "label": None,
                "name_generated": True,
                "archived": False,
                "synced_until": now,
                "backfill_done": True,
                "updated_at": now,
            }
            statement = insert(Account).values(
                connection_id=connection.id, provider=provider, external_id=external, **values
            )
            account_id = await session.scalar(
                statement.on_conflict_do_update(
                    index_elements=[Account.provider, Account.external_id], set_=values
                ).returning(Account.id)
            )
            if account_id is None:
                raise bad()
            added, updated = await upsert_transactions(session, account_id, items)
            await take_over_manual(session, provider, connection.id, now)
            connection.last_ok_at = now
            if connection.status != "ok":
                connection.status = "ok"
                connection.status_changed_at = now
            connection.last_error = None
        return added, updated

    async def _connection(
        self,
        session: AsyncSession,
        provider: str,
        link_ref: str,
        shown: str,
        brand: Brand | None,
        now: datetime,
    ) -> Connection:
        await session.execute(
            insert(Connection)
            .values(
                provider=provider,
                ref=link_ref,
                source=SOURCE,
                status_changed_at=now,
                display_name=None if brand else shown[:60],
            )
            .on_conflict_do_nothing(index_elements=[Connection.provider, Connection.ref])
        )
        connection = (
            await session.scalars(
                select(Connection).where(
                    Connection.provider == provider, Connection.ref == link_ref
                )
            )
        ).one()
        connection.source = SOURCE
        return connection

    async def _archive_gone(
        self, sessions: async_sessionmaker[AsyncSession], seen: set[str], now: datetime
    ) -> None:
        """An account Lunch Flow no longer lists is archived (kept), never deleted."""
        async with sessions() as session, session.begin():
            await session.execute(
                update(Account)
                .where(
                    Account.external_id.like("lf-%"),
                    Account.external_id.not_in(seen),
                    Account.archived.is_(False),
                )
                .values(archived=True, updated_at=now)
            )

    async def _mark_all(
        self, sessions: async_sessionmaker[AsyncSession], now: datetime, kind: str
    ) -> None:
        """The key itself was refused: every bank read through it needs attention."""
        async with sessions() as session, session.begin():
            for link in (
                await session.scalars(select(Connection).where(Connection.source == SOURCE))
            ).all():
                if link.status == "ok":
                    link.status = "needs_reconsent"
                    link.status_changed_at = now
                link.last_error = kind


async def upsert_transactions(
    session: AsyncSession, account_id: uuid.UUID, items: list[TransactionData]
) -> tuple[int, int]:
    """Write the lines by (account, id): a line seen again is updated (a pending one settles); a
    pending line the service no longer lists was dropped by the bank and is marked so."""
    if not items:
        return 0, 0
    rows = [
        {
            "account_id": account_id,
            "external_id": i.external_id,
            "booked_at": i.booked_at,
            "amount": i.amount,
            "currency": i.currency,
            "original_amount": None,
            "original_currency": None,
            "description": i.description,
            "counterparty": i.counterparty,
            "category_code": None,
            "balance_after": None,
            "pending": i.pending,
            "internal_transfer": False,
            "declined": False,
            "settled_at": None,
            "category": i.category,
            "time_known": False,
        }
        for i in items
    ]
    added = updated = 0
    for index in range(0, len(rows), INSERT_CHUNK):
        chunk = insert(Transaction).values(rows[index : index + INSERT_CHUNK])
        fresh: dict[str, Any] = {
            name: chunk.excluded[name]
            for name in rows[0]
            if name not in ("account_id", "external_id", "internal_transfer", "declined")
        }
        fresh["category"] = case(
            (Transaction.internal_transfer, Transaction.category), else_=chunk.excluded.category
        )
        outcome: Sequence[Any] = (
            await session.execute(
                chunk.on_conflict_do_update(
                    index_elements=[Transaction.account_id, Transaction.external_id], set_=fresh
                ).returning(literal_column("(xmax = 0)"))
            )
        ).all()
        added += sum(1 for (is_new,) in outcome if is_new)
        updated += sum(1 for (is_new,) in outcome if not is_new)
    oldest = min(i.booked_at for i in items)
    await session.execute(
        update(Transaction)
        .where(
            Transaction.account_id == account_id,
            Transaction.pending.is_(True),
            Transaction.declined.is_(False),
            Transaction.booked_at >= oldest,
            Transaction.external_id.not_in([i.external_id for i in items]),
        )
        .values(declined=True, pending=False)
    )
    return added, updated
