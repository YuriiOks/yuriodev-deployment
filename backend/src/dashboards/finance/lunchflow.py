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
import logging
import re
import uuid
from collections import Counter
from collections.abc import Awaitable, Callable, Mapping, Sequence
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal, InvalidOperation
from typing import Any

import httpx
from pydantic import SecretStr
from sqlalchemy import case, literal_column, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from src.core.http import MAX_BODY_BYTES, UpstreamError
from src.dashboards.finance.base import TransactionData
from src.dashboards.finance.brands import BRANDS, Brand, is_card_only
from src.dashboards.finance.cards import card_balance
from src.dashboards.finance.categories import categorize, merchant_name, second_name
from src.dashboards.finance.maintenance import pair_connector_repayments
from src.dashboards.finance.models import Account, Connection, Transaction
from src.dashboards.finance.parsing import bad, iso_code, last4, safe_id, text
from src.dashboards.finance.readonly import LUNCHFLOW_HOST, bank_get
from src.dashboards.finance.takeover import take_over_manual
from src.dashboards.finance.wise import minor_units

logger = logging.getLogger("yuriodev.finance")

SOURCE = "lunchflow"
READS_PER_DAY = 4
READ_EVERY = timedelta(hours=24 / READS_PER_DAY)
CALL_GAP = timedelta(seconds=2)
MAX_ANSWER = 8 * 1024 * 1024  # two years of lines with their raw payload is over a megabyte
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


BOOKED = ("interimBooked", "closingBooked")  # a booked balance, best first
AVAILABLE = ("interimAvailable", "forwardAvailable")


def raw_balances(value: Any, found: list[dict[str, Any]] | None = None) -> list[dict[str, Any]]:
    """Every object of the raw provider payload that is a balance (`balanceType` and
    `balanceAmount`), wherever the payload nests them."""
    found = [] if found is None else found
    if isinstance(value, dict):
        if "balanceType" in value and "balanceAmount" in value:
            found.append(value)
        else:
            for item in value.values():
                raw_balances(item, found)
    elif isinstance(value, list):
        for item in value:
            raw_balances(item, found)
    return found


def decimal_of(value: object) -> object:
    """A GoCardless amount is a string ("-1500.12"): the same exact Decimal as a JSON number."""
    if isinstance(value, str):
        try:
            return Decimal(value.strip())
        except InvalidOperation:
            raise bad() from None
    return value


def balances_of(body: Any, currency: str) -> tuple[int | None, int]:
    """(ledger, available) in minor units. The API's own number is AVAILABLE funds (it includes an
    arranged overdraft); a ledger balance is taken only from a booked balance of the raw payload
    that does not include the credit limit."""
    available = minor_units(amount_of(amount_of(body)), currency)
    raw = body.get("raw") if isinstance(body, dict) else None
    found = [
        item
        for item in raw_balances(raw)
        if isinstance(item["balanceAmount"], dict)
        and item["balanceAmount"].get("currency", currency) == currency
    ]

    def minor(item: dict[str, Any]) -> int:
        return minor_units(decimal_of(item["balanceAmount"].get("amount")), currency)

    ledger: int | None = None
    for wanted in BOOKED:
        hit = next(
            (
                i
                for i in found
                if i["balanceType"] == wanted and i.get("creditLimitIncluded") is not True
            ),
            None,
        )
        if hit is not None:
            ledger = minor(hit)
            break
    for wanted in AVAILABLE:
        hit = next((i for i in found if i["balanceType"] == wanted), None)
        if hit is not None:
            available = minor(hit)
            break
    return ledger, available


def has_typed_balance(body: Any, currency: str) -> bool:
    """True when the raw payload carries a typed balance in this currency. Without one the API's
    own number is all there is (for a card: the amount owed, with its sign)."""
    raw = body.get("raw") if isinstance(body, dict) else None
    return any(
        isinstance(item["balanceAmount"], dict)
        and item["balanceAmount"].get("currency", currency) == currency
        for item in raw_balances(raw)
    )


def shown_balance(
    ledger: int | None, number: int, typed: bool, includes: bool, override: int | None
) -> tuple[int, str]:
    """(balance, basis) of a current account. A typed booked balance is the ledger. An UNTYPED
    number is the ledger by default (nothing proves it includes an arranged overdraft); when the
    owner says the bank's figure already includes his overdraft, the ledger is that figure less his
    limit (`derived`). A typed available balance is the one case of known available funds: less the
    owner's limit when he has set one (`derived`), else marked `available` (ledger unknown)."""
    if ledger is not None:
        return ledger, "ledger"
    if typed:
        if override is not None:
            return number - override, "derived"
        return number, "available"
    if includes and override is not None:
        return number - override, "derived"
    return number, "ledger"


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


def synthetic_id(account_id: str, row: dict[str, Any], day: date, amount: int, text_: str) -> str:
    """A stable key for a line the service sent without an id (seen on a pending one): the
    account, day, amount, text and pending flag. The line is replaced by `match_settled` when its
    posted version arrives under a real id."""
    pending = row.get("isPending", row.get("is_pending", row.get("pending"))) is True
    basis = f"{account_id}|{day}|{amount}|{text_}|{pending}"
    return "n" + hashlib.sha256(basis.encode()).hexdigest()[:32]


def raw_provider(row: dict[str, Any]) -> dict[str, Any]:
    raw = row.get("raw")
    inner = raw.get("gocardless") if isinstance(raw, dict) else None
    return inner if isinstance(inner, dict) else {}


def parse_transaction(row: Any, currency: str, account_id: str = "") -> TransactionData:
    """One line. Only `merchantCategoryCode` and `creditorName` are read from the raw provider
    payload; everything else in it (owner name, account identifiers, references) is ignored."""
    if not isinstance(row, dict):
        raise bad()
    day = parse_day(row.get("date"))
    amount = minor_units(row.get("amount"), currency)
    pending = row.get("isPending", row.get("is_pending", row.get("pending"))) is True
    inner = raw_provider(row)
    creditor = text(inner.get("creditorName"), 200)
    merchant = text(row.get("merchant"), 200) or creditor
    description = text(row.get("description"), 500) or merchant or ""
    mcc = inner.get("merchantCategoryCode")
    code = str(mcc) if isinstance(mcc, int | str) and not isinstance(mcc, bool) else None
    code = code if code and code.isdigit() and len(code) <= 4 else None
    raw_id = row.get("id")
    key = (
        synthetic_id(account_id, row, day, amount, description)
        if raw_id is None or raw_id == ""
        else transaction_id(raw_id)
    )
    return TransactionData(
        external_id=key,
        booked_at=datetime.combine(day, time(12, 0), tzinfo=UTC),
        amount=amount,
        currency=currency,
        original_amount=None,
        original_currency=None,
        description=description,
        counterparty=merchant,
        category_code=code,
        balance_after=None,
        pending=pending,
        category=categorize(
            "lunchflow",
            code,
            amount,
            False,
            merchant_name(merchant, description),
            second_name(merchant, description),
        ),
    )


def json_type(value: object) -> str:
    """The JSON type name of a decoded value (never the value itself)."""
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "boolean"
    if isinstance(value, int | float | Decimal):
        return "number"
    if isinstance(value, str):
        return "string"
    return "object" if isinstance(value, dict) else "array" if isinstance(value, list) else "other"


def failing_field(row: Any, currency: str) -> tuple[str, str]:
    """Which field of an unreadable row is wrong: its name and JSON type, to diagnose from the
    log without a value ever reaching it."""
    if not isinstance(row, dict):
        return "row", json_type(row)
    checks: tuple[tuple[str, Callable[[Any], object]], ...] = (
        ("date", parse_day),
        ("amount", lambda value: minor_units(value, currency)),
    )
    for name, check in checks:
        try:
            check(row.get(name))
        except UpstreamError:
            return name, json_type(row.get(name))
    return "other", "unknown"


def parse_rows(
    rows: list[Any], currency: str, account_id: str
) -> tuple[list[TransactionData], int, Counter[tuple[str, str]]]:
    """Every line that can be understood, how many could not (one odd row is skipped and counted,
    never fatal for the answer) and which field and JSON type failed, by count."""
    items: dict[str, TransactionData] = {}
    failed: Counter[tuple[str, str]] = Counter()
    for row in rows:
        try:
            item = parse_transaction(row, currency, account_id)
        except UpstreamError:
            failed[failing_field(row, currency)] += 1
            continue
        items[item.external_id] = item
    return list(items.values()), sum(failed.values()), failed


# currency, the booked (ledger) balance when the raw payload has one, the API's own figure, whether
# the raw payload carried any typed balance, lines, skipped lines
Read = tuple[str, int | None, int, bool, list[TransactionData], int]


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
        self,
        client: httpx.AsyncClient,
        path: str,
        params: dict[str, str | int] | None = None,
        max_bytes: int = MAX_BODY_BYTES,
    ) -> Any:
        return await bank_get(
            client,
            LUNCHFLOW_HOST,
            f"/api/v1{path}",
            headers=self._headers(),
            params=params,
            max_bytes=max_bytes,
        )

    async def collect(
        self,
        client: httpx.AsyncClient,
        sessions: async_sessionmaker[AsyncSession],
        now: datetime,
    ) -> dict[str, int]:
        counts = {"calls": 0, "accounts": 0, "added": 0, "updated": 0, "skipped": 0, "failed": 0}
        if self._next_read is not None and now < self._next_read:
            return counts
        self._next_read = now + READ_EVERY  # a failure waits as long: no retry storm
        try:
            await self._read(client, sessions, now, counts)
        except UpstreamError as exc:
            if exc.kind == "auth":
                await self._mark_all(sessions, now, "auth")
            raise
        try:
            await pair_connector_repayments(sessions, now)  # a card repayment is not spending
        except Exception as exc:  # never let the pairing break a read
            logger.warning(
                "card repayments not paired",
                extra={"event": "finance.pairing_failed", "error": type(exc).__name__},
            )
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
        failure: UpstreamError | None = None
        for row in listing:
            if not isinstance(row, dict):
                raise bad()
            account_id = safe_id(str(row.get("id")))
            institution = text(row.get("institution_name"), 80) or "Bank"
            provider = provider_for(institution, self._own)
            link_ref = f"lf-{safe_id(str(row.get('connection_id', account_id)))}"
            ended = consent_ended(row.get("status"))
            read: Read | None = None
            failed_here = False
            if not ended:
                try:
                    read = await self._read_account(client, row, account_id, now, counts)
                except UpstreamError as exc:
                    if exc.kind == "rate_limited":
                        raise
                    if exc.kind in ("auth", "not_found", "bad_status"):
                        ended = True  # this bank's consent, not the key: the list worked
                    else:  # one account's answer failed: the others are still read
                        logger.warning(
                            "lunchflow account failed",
                            extra={
                                "event": "finance.lunchflow_account_failed",
                                "collector": SOURCE,
                                "account": account_id,
                                "kind": exc.kind,
                                "status": exc.status,
                            },
                        )
                        counts["failed"] += 1
                        failed_here = True
                        failure = failure or exc
            counts["accounts"] += 1
            seen.add(f"lf-{account_id}")
            if failed_here:
                continue  # its answer failed: nothing is stored for it, the next account is read
            added, updated = await self._store(
                sessions, row, provider, institution, link_ref, read, ended, now
            )
            counts["added"] += added
            counts["updated"] += updated
            counts["skipped"] += read[5] if read else 0
            if read is None and not ended:
                counts["skipped"] += 1
        if listing:
            await self._archive_gone(sessions, seen, now)
        if failure is not None and counts["failed"] >= len(listing):
            raise failure  # every account failed: say so

    async def _read_account(
        self,
        client: httpx.AsyncClient,
        row: dict[str, Any],
        account_id: str,
        now: datetime,
        counts: dict[str, int],
    ) -> Read | None:
        await self._sleep(CALL_GAP.total_seconds())
        balance = await self._get(
            client, f"/accounts/{account_id}/balance", {"include_raw": "true"}
        )
        counts["calls"] += 1
        await self._sleep(CALL_GAP.total_seconds())
        # No `from`/`to`: the reference and the FAQ disagree, and a service that honours them would
        # cut the two years it returns whole; every read gets everything and the lines dedupe.
        body = await self._get(
            client,
            f"/accounts/{account_id}/transactions",
            {"include_pending": "true", "include_raw": "true"},  # raw: MCC and creditor only
            max_bytes=MAX_ANSWER,
        )
        counts["calls"] += 1
        rows = rows_of(body, "transactions")
        currency = self._currency(row, balance, rows)
        if currency is None:
            return None  # no currency anywhere: nothing is guessed
        ledger, available = balances_of(balance, currency)
        typed = has_typed_balance(balance, currency)
        items, skipped, failed = parse_rows(rows, currency, account_id)
        for (field, kind), count in failed.items():
            logger.warning(
                "lunchflow rows skipped",
                extra={
                    "event": "finance.lunchflow_rows_skipped",
                    "collector": SOURCE,
                    "account": account_id,
                    "field": field,
                    "json_type": kind,
                    "count": count,
                },
            )
        return currency, ledger, available, typed, items, skipped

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
        read: Read | None,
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
            currency, ledger, available, typed, items, _ = read
            mask = mask_of(row)
            kind_text = str(row.get("type", row.get("account_type", ""))).lower()
            external = f"lf-{safe_id(str(row.get('id')))}"
            await take_over_manual(session, provider, connection.id, now)
            own_limit, kind_pick, card_limit, includes = (
                await session.execute(
                    select(
                        Account.overdraft_limit_override,
                        Account.kind_override,
                        Account.credit_limit_override,
                        Account.figure_includes_overdraft,
                    ).where(Account.provider == provider, Account.external_id == external)
                )
            ).one_or_none() or (None, None, None, False)
            hinted = any(h in kind_text for h in CREDIT_HINTS) or is_card_only(provider)
            # The owner's own kind beats the collector's rule, on every read.
            kind = kind_pick or ("credit_card" if hinted else "current")
            carried = None
            if kind == "credit_card":
                # A card has a credit limit, not an overdraft: a figure typed as an overdraft
                # limit (before the account was known to be a card) becomes the credit limit.
                if card_limit is None and own_limit is not None:
                    card_limit = own_limit
                balance, basis = card_balance(ledger, available, typed, card_limit)
            else:
                if own_limit is None:
                    carried = await carried_overdraft(session, connection.id, currency)
                override = own_limit if own_limit is not None else carried
                balance, basis = shown_balance(ledger, available, typed, includes, override)
            values = {
                "name": f"{shown} · {currency}",
                "type": None,
                "currency": currency,
                "mask_last4": mask,
                "balance": balance,
                "balance_basis": basis,
                "available_amount": available,
                "credit_limit": (card_limit or 0) if kind == "credit_card" else 0,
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
            if carried is not None:  # the limit the owner had typed on the manual account
                await session.execute(
                    update(Account)
                    .where(Account.id == account_id)
                    .values(overdraft_limit_override=carried)
                )
            if kind == "credit_card" and own_limit is not None:
                await session.execute(  # the figure moved from the overdraft form to the limit
                    update(Account)
                    .where(Account.id == account_id)
                    .values(credit_limit_override=card_limit, overdraft_limit_override=None)
                )
            added, updated = await upsert_transactions(session, account_id, items)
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


MATCH_DAYS = 3


async def carried_overdraft(
    session: AsyncSession, connection_id: uuid.UUID, currency: str
) -> int | None:
    """The overdraft limit the owner had typed on an archived manual current account of this bank
    and currency, when there is exactly one such figure (never a guess between two)."""
    found = (
        await session.scalars(
            select(Account.overdraft_limit_override)
            .where(
                Account.connection_id == connection_id,
                Account.archived.is_(True),
                Account.currency == currency,
                Account.kind.in_(("current", "business")),
                Account.overdraft_limit_override.is_not(None),
                Account.external_id.not_like("lf-%"),
            )
            .distinct()
        )
    ).all()
    return found[0] if len(found) == 1 else None


def same_text(first: str, second: str) -> bool:
    one = " ".join(re.findall(r"[a-z0-9]+", first.lower()))
    two = " ".join(re.findall(r"[a-z0-9]+", second.lower()))
    return bool(one and two and (one == two or one in two or two in one))


async def match_settled(
    session: AsyncSession, account_id: uuid.UUID, items: list[TransactionData]
) -> None:
    """A pending line can come back posted under a new id. A posted line that is new, and a held
    one the service no longer lists with the same amount, within three days and a matching
    description, are one payment: the held row takes the new id (so the upsert settles it in
    place, keeping what the owner did to it) instead of a second row being added."""
    ids = [item.external_id for item in items]
    known: set[str] = set()
    for index in range(0, len(ids), INSERT_CHUNK):
        known.update(
            await session.scalars(
                select(Transaction.external_id).where(
                    Transaction.account_id == account_id,
                    Transaction.external_id.in_(ids[index : index + INSERT_CHUNK]),
                )
            )
        )
    fresh = sorted(
        (i for i in items if not i.pending and i.external_id not in known),
        key=lambda i: i.booked_at,
    )
    if not fresh:
        return
    listed = set(ids)
    held = [
        row
        for row in (
            await session.execute(
                select(
                    Transaction.id,
                    Transaction.external_id,
                    Transaction.amount,
                    Transaction.booked_at,
                    Transaction.description,
                ).where(
                    Transaction.account_id == account_id,
                    Transaction.pending.is_(True),
                    Transaction.declined.is_(False),
                )
            )
        ).all()
        if row.external_id not in listed
    ]
    used: set[uuid.UUID] = set()
    for item in fresh:
        near = [
            (abs((row.booked_at - item.booked_at).total_seconds()), row)
            for row in held
            if row.id not in used
            and row.amount == item.amount
            and abs((row.booked_at - item.booked_at).days) <= MATCH_DAYS
            and same_text(row.description, item.description)
        ]
        if not near:
            continue
        _, best = min(near, key=lambda pair: pair[0])
        used.add(best.id)
        await session.execute(
            update(Transaction)
            .where(Transaction.id == best.id)
            .values(external_id=item.external_id)
        )


async def upsert_transactions(
    session: AsyncSession, account_id: uuid.UUID, items: list[TransactionData]
) -> tuple[int, int]:
    """Write the lines by (account, id): a line seen again is updated (a pending one settles); a
    pending line the service no longer lists was dropped by the bank and is marked so."""
    if not items:
        return 0, 0
    await match_settled(session, account_id, items)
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
            "category_code": i.category_code,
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
