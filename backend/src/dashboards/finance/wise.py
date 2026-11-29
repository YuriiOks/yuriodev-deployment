"""Wise, through its public API, with the owner's own personal API token.

Sources (read on 2026-11-29): https://docs.wise.com/guides/developer/auth-and-security/
personal-api-token.md, https://docs.wise.com/guides/developer/auth-and-security/sca-and-2fa.md and
the reference pages https://docs.wise.com/api-reference/legacy/{profile/profilelist,
balance/balancelist,activity/activitylist,balance-statement/balancestatementget}.md. What this
module relies on:

- Host `api.wise.com`, `Authorization: Bearer <token>`. The token is made by the owner in Wise
  (Settings -> Integrations and tools -> API tokens, "read only"); the personal-token page lists
  the calls it was built for (quotes, recipients, transfers) and says other endpoints may be
  refused: a refusal is a 401/403 and shows as a link that needs attention, nothing is retried.
- `GET /v2/profiles`: the personal profile and any business profile (`id`, `type`).
- `GET /v4/profiles/{id}/balances?types=STANDARD,SAVINGS`: one STANDARD balance per currency and
  any number of SAVINGS balances (jars). `amount.value` is a decimal number in the balance's own
  currency (the dashboard converts for display itself), `visible`, `name`, `creationTime`.
- Transactions: the balance statement (`/v1/profiles/{id}/balance-statements/{balance}/
  statement.json`) is SCA protected for profiles registered outside the US, AU, NZ, SG, CA and
  MY: it answers 403 until a signed one-time-token challenge is done, which a headless collector
  cannot do, and this module does NOT try to get round that. What a plain token may read is the
  activity list, `GET /v1/profiles/{id}/activities?since=&until=&size=&nextCursor=` (cursor
  paged, `size` up to 100). Its amounts are display text ("12.50 GBP") and its titles carry
  `<positive>`/`<negative>` tags, so a line is kept only when the amount parses exactly, its
  direction is certain (a tag, a sign or an unambiguous type) and its currency is one of the
  profile's balances; anything else is skipped, never guessed. The card's last four digits are
  not in this API's answers, so accounts carry none.
- Rate limits: none are published for personal tokens; a 429 carries `Retry-After` (the
  collector pauses for it). Requests are two seconds apart.
"""

import asyncio
import hashlib
import re
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime, timedelta
from decimal import Decimal, InvalidOperation
from typing import Any

import httpx
from pydantic import SecretStr

from src.core.http import UpstreamError
from src.dashboards.finance.base import AccountData, ProviderDefaults, TransactionData
from src.dashboards.finance.categories import categorize, merchant_name
from src.dashboards.finance.fx import exponent
from src.dashboards.finance.parsing import bad, iso_code, parse_time, text
from src.dashboards.finance.readonly import WISE_HOST, bank_get

PAGE = 100
MAX_PAGES = 60
MAX_MINOR = 10**15
TAG = re.compile(r"<[^>]*>")
AMOUNT = re.compile(r"\s*([+-]?)\s*([0-9][0-9,]*(?:\.[0-9]+)?)\s*([A-Z]{3})\s*")
INCOMING = frozenset(
    {
        "BALANCE_DEPOSIT",
        "BALANCE_INTEREST",
        "BALANCE_CASHBACK",
        "CARD_CASHBACK",
        "REWARD",
        "FEE_REFUND",
        "EXCESS_REFUND",
        "ACQUIRING_PAYMENT",
    }
)
OUTGOING = frozenset(
    {
        "CARD_PAYMENT",
        "CASH_WITHDRAWAL",
        "TRANSFER",
        "BATCH_TRANSFER",
        "DIRECT_DEBIT_TRANSACTION",
        "BALANCE_HOLD_FEE",
        "BALANCE_ASSET_FEE",
        "SCHEDULED_SEND_ORDER",
        "CLAIMABLE_SEND_ORDER",
        "CARD_ORDER",
        "BANK_DETAILS_ORDER",
    }
)
OWN_MOVES = frozenset({"AUTO_CONVERSION", "INTERBALANCE"})
PENDING = frozenset({"IN_PROGRESS", "UPCOMING", "REQUIRES_ATTENTION"})


def stamp(moment: datetime) -> str:
    return moment.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%S.000Z")


class WiseProvider(ProviderDefaults):
    name = "wise"
    ref = "personal"
    min_call_gap = timedelta(seconds=2)
    refresh_every = timedelta(minutes=20)
    max_window = timedelta(days=90)
    page_limit = 10**9  # a window's pages are walked inside `fetch_statement`
    full_history = True
    statement_less_types = frozenset({"pot"})

    def __init__(
        self,
        token: SecretStr,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
    ) -> None:
        self._token = token
        self._sleep = sleep
        self._profile_of: dict[str, int] = {}  # balance id -> its profile
        self._currencies: dict[int, frozenset[str]] = {}  # profile -> its STANDARD currencies

    def _headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self._token.get_secret_value()}"}

    async def _get(
        self, client: httpx.AsyncClient, path: str, params: dict[str, str | int] | None = None
    ) -> Any:
        return await bank_get(client, WISE_HOST, path, headers=self._headers(), params=params)

    async def fetch_accounts(self, client: httpx.AsyncClient) -> list[AccountData]:
        profiles = parse_profiles(await self._get(client, "/v2/profiles"))
        accounts: list[AccountData] = []
        for profile_id, business in profiles:
            await self._sleep(self.min_call_gap.total_seconds())
            body = await self._get(
                client, f"/v4/profiles/{profile_id}/balances", {"types": "STANDARD,SAVINGS"}
            )
            found = parse_balances(body, business)
            for account in found:
                self._profile_of[account.external_id] = profile_id
            self._currencies[profile_id] = frozenset(a.currency for a in found if a.kind != "pot")
            accounts.extend(found)
        return accounts

    async def fetch_statement(
        self,
        client: httpx.AsyncClient,
        external_id: str,
        currency: str,
        start: datetime,
        end: datetime,
    ) -> list[TransactionData]:
        profile_id = self._profile_of.get(external_id)
        if profile_id is None:
            raise UpstreamError("not_found", 404)
        known = self._currencies.get(profile_id, frozenset())
        found: dict[str, TransactionData] = {}
        cursor: str | None = None
        for _ in range(MAX_PAGES):
            params: dict[str, str | int] = {
                "since": stamp(start),
                "until": stamp(end),
                "size": PAGE,
            }
            if cursor:
                params["nextCursor"] = cursor
            body = await self._get(client, f"/v1/profiles/{profile_id}/activities", params)
            rows = body.get("activities") if isinstance(body, dict) else None
            if not isinstance(rows, list):
                raise bad()
            for row in rows:
                item = parse_activity(row, currency, known)
                if item is not None:
                    found[item.external_id] = item
            next_cursor = body.get("cursor")
            if not isinstance(next_cursor, str) or not next_cursor or not rows:
                return list(found.values())
            cursor = next_cursor
            await self._sleep(self.min_call_gap.total_seconds())
        raise UpstreamError("too_large", 200)


def parse_profiles(body: Any) -> list[tuple[int, bool]]:
    if not isinstance(body, list):
        raise bad()
    found: list[tuple[int, bool]] = []
    for row in body:
        if not isinstance(row, dict):
            raise bad()
        profile_id = row.get("id")
        if not isinstance(profile_id, int) or isinstance(profile_id, bool) or profile_id <= 0:
            raise bad()
        found.append((profile_id, str(row.get("type", "")).upper() == "BUSINESS"))
    return found


def minor_units(value: object, currency: str) -> int:
    """A decimal number of the answer as exact minor units; one with more decimals than the
    currency has, a bool or a huge one is refused."""
    if isinstance(value, bool) or not isinstance(value, int | float | Decimal):
        raise bad()
    try:
        exact = value if isinstance(value, Decimal) else Decimal(repr(value))
        scaled = exact * (10 ** exponent(currency))
    except InvalidOperation:
        raise bad() from None
    if scaled != scaled.to_integral_value() or abs(scaled) >= MAX_MINOR:
        raise bad()
    return int(scaled)


def parse_balances(body: Any, business: bool) -> list[AccountData]:
    if not isinstance(body, list):
        raise bad()
    rows = [row for row in body if not (isinstance(row, dict) and row.get("visible") is False)]
    standard: dict[str, str] = {}  # currency -> balance id, the parent of a jar
    parsed: list[tuple[dict[str, Any], str, str, int]] = []
    for row in rows:
        if not isinstance(row, dict):
            raise bad()
        balance_id = row.get("id")
        if not isinstance(balance_id, int) or isinstance(balance_id, bool) or balance_id <= 0:
            raise bad()
        amount = row.get("amount")
        if not isinstance(amount, dict):
            raise bad()
        currency = iso_code(row.get("currency"))
        if iso_code(amount.get("currency")) != currency:
            raise bad()
        parsed.append((row, str(balance_id), currency, minor_units(amount.get("value"), currency)))
        if row.get("type") == "STANDARD":
            standard[currency] = str(balance_id)
    accounts: list[AccountData] = []
    for row, external_id, currency, balance in parsed:
        created = row.get("creationTime")
        opened = parse_time(created) if isinstance(created, str) else None
        if row.get("type") == "SAVINGS":
            title = text(row.get("name"), 100)
            accounts.append(
                AccountData(
                    external_id=external_id,
                    name=title or f"Jar {currency}",
                    type="pot",
                    currency=currency,
                    mask_last4=None,
                    balance=balance,
                    credit_limit=0,
                    opened_at=opened,
                    kind="pot",
                    parent_external_id=standard.get(currency),
                    label="Jar",
                    name_generated=title is None,
                )
            )
        else:
            accounts.append(
                AccountData(
                    external_id=external_id,
                    name=f"Wise {currency}",
                    type="standard",
                    currency=currency,
                    mask_last4=None,
                    balance=balance,
                    credit_limit=0,
                    opened_at=opened,
                    kind="business" if business else "current",
                    label="Business" if business else "Personal",
                    name_generated=True,
                )
            )
    return accounts


def amount_text(value: object) -> tuple[str, int, str] | None:
    """('+'|'-'|'', minor units, currency) of display text like "12.50 GBP", or None."""
    if not isinstance(value, str):
        return None
    match = AMOUNT.fullmatch(TAG.sub("", value))
    if match is None:
        return None
    sign, number, currency = match.groups()
    digits = number.replace(",", "")
    places = len(digits.partition(".")[2])
    if places > exponent(currency):
        return None
    return sign, int(Decimal(digits) * (10 ** exponent(currency))), currency


def direction_of(kind: str, title: str, sign: str) -> int | None:
    """+1 money in, -1 money out, None when it is not certain."""
    marks: set[int] = set()
    positive, negative = "<positive>" in title, "<negative>" in title
    if positive and negative:
        return None
    if positive or negative:
        marks.add(1 if positive else -1)
    if sign:
        marks.add(1 if sign == "+" else -1)
    if kind in INCOMING:
        marks.add(1)
    elif kind in OUTGOING:
        marks.add(-1)
    return marks.pop() if len(marks) == 1 else None


def parse_activity(
    row: Any, account_currency: str, known: frozenset[str]
) -> TransactionData | None:
    """One activity as a line of the account of `account_currency`, or None when it belongs
    to another account or cannot be read with certainty."""
    if not isinstance(row, dict):
        raise bad()
    kind = str(row.get("type", ""))
    title = str(row.get("title", ""))
    primary = amount_text(row.get("primaryAmount"))
    secondary = amount_text(row.get("secondaryAmount"))
    chosen = next((a for a in (primary, secondary) if a is not None and a[2] in known), None)
    if chosen is None or chosen[2] != account_currency:
        return None
    direction = direction_of(kind, title, primary[0] if primary is not None else "")
    if direction is None or not isinstance(row.get("id"), str) or not row["id"]:
        return None
    amount = direction * chosen[1]
    original_amount: int | None = None
    original_currency: str | None = None
    if primary is not None and chosen is not primary:
        original_amount, original_currency = direction * primary[1], primary[2]
    status = str(row.get("status", ""))
    description = text(TAG.sub("", title), 500) or ""
    code = kind[:16] or None
    internal = kind in OWN_MOVES
    return TransactionData(
        external_id=hashlib.sha256(row["id"].encode()).hexdigest()[:32],
        booked_at=parse_time(row.get("createdOn")),
        amount=amount,
        currency=account_currency,
        original_amount=original_amount,
        original_currency=original_currency,
        description=description,
        counterparty=None,
        category_code=code,
        balance_after=None,
        pending=status in PENDING,
        internal_transfer=internal,
        declined=status == "CANCELLED",
        settled_at=parse_time(row.get("updatedOn")) if status == "COMPLETED" else None,
        category=categorize("wise", code, amount, internal, merchant_name(None, description)),
    )
