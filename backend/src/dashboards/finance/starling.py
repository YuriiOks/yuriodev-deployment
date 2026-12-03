"""Starling Bank, through its developer API, with the owner's own personal access token.

Sources (read on 2026-11-29): https://developer.starlingbank.com/docs, the personal access token
page of the developer portal, and the OpenAPI document that portal publishes,
https://api.starlingbank.com/api/openapi.json. What this module relies on:

- Host `api.starlingbank.com`, `Authorization: Bearer <token>`. A personal access token is made
  in the developer portal for the owner's own accounts and is bound to OAuth scopes; it can only
  do what its scopes allow and these calls are all GET. Scopes used: `account:read`,
  `account-list:read`, `balance:read`, `transaction:read`, `space:read` and, optionally,
  `account-identifier:read` (for the last four digits of the account number).
- `GET /api/v2/accounts`: `accountUid`, `accountType` (PRIMARY, ADDITIONAL, SAVINGS, LOAN,
  FIXED_TERM_DEPOSIT), `defaultCategory` (the category of the main balance and its feed),
  `currency`, `createdAt`, `name`.
- `GET /api/v2/accounts/{uid}/balance`: `effectiveBalance` (settled plus pending outgoing: what the
  app shows, like Monzo's balance) and `clearedBalance`, both for the main account only, without
  spaces; `acceptedOverdraft`; amounts are `{currency, minorUnits}`.
- `GET /api/v2/account/{uid}/spaces`: `savingsGoals` (`target`, `totalSaved`, `state`) and
  `spendingSpaces` (`balance`, `state`): the pots, with a goal amount for a savings goal.
- The feed: `GET /api/v2/feed/account/{uid}/category/{cat}?changesSince=` (items created or changed
  since, within one year) and `.../transactions-between?minTransactionTimestamp=&
  maxTransactionTimestamp=` (at most one year). An item has `direction` IN/OUT, `amount`,
  `sourceAmount`, `status` (UPCOMING, UPCOMING_CANCELLED, PENDING, REVERSED, SETTLED, DECLINED,
  REFUNDED, RETRYING, ACCOUNT_CHECK), `transactionTime`, `settlementTime`, `counterPartyType`,
  `counterPartyName`, `reference`, `spendingCategory`, `source`. Neither is paged.
- Rate limits: none are published for personal access tokens (the 100-per-window figure in the
  docs is for open-banking providers). Requests are one second apart and a 429 pauses the
  collector for its `Retry-After` through the manager.

Not kept: addresses, notes, receipts, photos, counterparty account numbers. The identifiers call
yields at most the last four digits of the account number.
"""

import asyncio
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
from pydantic import SecretStr

from src.core.http import UpstreamError
from src.dashboards.finance.base import AccountData, ProviderDefaults, TransactionData
from src.dashboards.finance.categories import categorize, merchant_name, second_name
from src.dashboards.finance.parsing import (
    bad,
    iso_code,
    last4,
    parse_time,
    safe_id,
    text,
    whole,
)
from src.dashboards.finance.readonly import STARLING_HOST, bank_get

RECENT = timedelta(minutes=5)  # a window that ends this close to now is asked by `changesSince`
CHANGES_LIMIT = timedelta(days=360)  # `changesSince` must be within one year
PENDING = frozenset({"PENDING", "UPCOMING", "RETRYING", "ACCOUNT_CHECK"})
NOT_MONEY = frozenset({"DECLINED", "REVERSED", "UPCOMING_CANCELLED"})
TYPE_KINDS = {
    "PRIMARY": ("current", "Personal"),
    "ADDITIONAL": ("current", "Additional"),
    "SAVINGS": ("savings", "Savings"),
    "FIXED_TERM_DEPOSIT": ("savings", "Fixed term"),
}


def stamp(moment: datetime) -> str:
    return moment.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%S.000Z")


class StarlingProvider(ProviderDefaults):
    name = "starling"
    ref = "personal"
    min_call_gap = timedelta(seconds=1)
    refresh_every = timedelta(minutes=20)
    max_window = timedelta(days=90)
    page_limit = 10**9  # the feed answers are not paged
    full_history = True
    statement_less_types = frozenset({"pot"})

    def __init__(
        self,
        token: SecretStr,
        clock: Callable[[], datetime],
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
    ) -> None:
        self._token = token
        self._clock = clock
        self._sleep = sleep
        self._categories: dict[str, str] = {}  # account uid -> its default category
        self._masks: dict[str, str | None] = {}

    def _headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self._token.get_secret_value()}"}

    async def _get(
        self, client: httpx.AsyncClient, path: str, params: dict[str, str | int] | None = None
    ) -> Any:
        return await bank_get(client, STARLING_HOST, path, headers=self._headers(), params=params)

    async def _pause(self) -> None:
        await self._sleep(self.min_call_gap.total_seconds())

    async def fetch_accounts(self, client: httpx.AsyncClient) -> list[AccountData]:
        listing = parse_listing(await self._get(client, "/api/v2/accounts"))
        accounts: list[AccountData] = []
        for row in listing:
            uid = row["uid"]
            self._categories[uid] = row["category"]
            await self._pause()
            balance = await self._get(client, f"/api/v2/accounts/{uid}/balance")
            if uid not in self._masks:
                await self._pause()
                self._masks[uid] = await self._mask(client, uid)
            accounts.append(parse_account(row, balance, self._masks[uid]))
            await self._pause()
            spaces = await self._get(client, f"/api/v2/account/{uid}/spaces")
            accounts.extend(parse_spaces(spaces, uid))
        return accounts

    async def _mask(self, client: httpx.AsyncClient, uid: str) -> str | None:
        """The last four digits of the account number; None without the optional scope."""
        try:
            body = await self._get(client, f"/api/v2/accounts/{uid}/identifiers")
        except UpstreamError as exc:
            if exc.kind in ("auth", "not_found", "bad_status", "bad_json"):
                return None
            raise
        return last4(body.get("accountIdentifier")) if isinstance(body, dict) else None

    async def fetch_statement(
        self,
        client: httpx.AsyncClient,
        external_id: str,
        currency: str,
        start: datetime,
        end: datetime,
    ) -> list[TransactionData]:
        category = self._categories.get(external_id)
        if category is None:  # the collector refreshes the accounts first; this is a safety net
            await self.fetch_accounts(client)
            category = self._categories.get(external_id)
            if category is None:
                raise UpstreamError("not_found", 404)
        base = f"/api/v2/feed/account/{external_id}/category/{category}"
        now = self._clock()
        if end >= now - RECENT and start >= now - CHANGES_LIMIT:
            body = await self._get(client, base, {"changesSince": stamp(start)})
        else:
            params: dict[str, str | int] = {
                "minTransactionTimestamp": stamp(start),
                "maxTransactionTimestamp": stamp(end),
            }
            body = await self._get(client, f"{base}/transactions-between", params)
        return parse_feed(body, currency)


def money(value: object) -> tuple[str, int]:
    """`{currency, minorUnits}` as (alpha code, whole minor units)."""
    if not isinstance(value, dict):
        raise bad()
    return iso_code(value.get("currency")), whole(value.get("minorUnits"))


def parse_listing(body: Any) -> list[dict[str, Any]]:
    rows = body.get("accounts") if isinstance(body, dict) else None
    if not isinstance(rows, list):
        raise bad()
    found: list[dict[str, Any]] = []
    for row in rows:
        if not isinstance(row, dict):
            raise bad()
        kind = text(row.get("accountType"), 32) or "PRIMARY"
        if kind == "LOAN":  # a loan is not an account to spend from
            continue
        created = row.get("createdAt")
        found.append(
            {
                "uid": safe_id(row.get("accountUid")),
                "category": safe_id(row.get("defaultCategory")),
                "currency": iso_code(row.get("currency")),
                "type": kind,
                "created": parse_time(created) if isinstance(created, str) else None,
            }
        )
    return found


def parse_account(row: dict[str, Any], balance: Any, mask: str | None) -> AccountData:
    if not isinstance(balance, dict):
        raise bad()
    effective = money(balance.get("effectiveBalance"))[1]
    kind, label = TYPE_KINDS.get(row["type"], ("current", "Account"))
    overdraft: int | None = None
    if balance.get("acceptedOverdraft") is not None:
        overdraft = money(balance["acceptedOverdraft"])[1]
    return AccountData(
        external_id=row["uid"],
        name=f"{label} account {row['currency']}",
        type=row["type"].lower(),
        currency=row["currency"],
        mask_last4=mask,
        balance=effective,
        credit_limit=0,
        opened_at=row["created"],
        kind=kind,
        overdraft_limit=overdraft if kind == "current" and overdraft else None,
        label=label,
        name_generated=True,
    )


def parse_spaces(body: Any, parent: str) -> list[AccountData]:
    """Savings goals and spending spaces as pots of the account (active ones only)."""
    if not isinstance(body, dict):
        raise bad()
    pots: list[AccountData] = []
    for row in body.get("savingsGoals") or []:
        if not isinstance(row, dict):
            raise bad()
        if row.get("state") not in (None, "ACTIVE"):
            continue
        currency, saved = money(row.get("totalSaved"))
        goal = money(row["target"])[1] if row.get("target") else None
        pots.append(pot(row.get("savingsGoalUid"), row.get("name"), currency, saved, parent, goal))
    for row in body.get("spendingSpaces") or []:
        if not isinstance(row, dict):
            raise bad()
        if row.get("state") not in (None, "ACTIVE"):
            continue
        currency, held = money(row.get("balance"))
        pots.append(pot(row.get("spaceUid"), row.get("name"), currency, held, parent, None))
    return pots


def pot(
    uid: object, name: object, currency: str, balance: int, parent: str, goal: int | None
) -> AccountData:
    title = text(name, 100)
    return AccountData(
        external_id=safe_id(uid),
        name=title or f"Space {currency}",
        type="pot",
        currency=currency,
        mask_last4=None,
        balance=balance,
        credit_limit=0,
        kind="pot",
        parent_external_id=parent,
        goal_amount=goal if goal and goal > 0 else None,
        label="Space",
        name_generated=title is None,
    )


def parse_feed(body: Any, account_currency: str) -> list[TransactionData]:
    rows = body.get("feedItems") if isinstance(body, dict) else None
    if not isinstance(rows, list):
        raise bad()
    return [parse_item(row, account_currency) for row in rows]


def parse_item(row: Any, account_currency: str) -> TransactionData:
    if not isinstance(row, dict):
        raise bad()
    currency, minor = money(row.get("amount"))
    if currency != account_currency:  # an account's feed is in its own currency
        raise bad()
    outgoing = row.get("direction") == "OUT"
    if row.get("direction") not in ("IN", "OUT"):
        raise bad()
    amount = -abs(minor) if outgoing else abs(minor)
    original_amount: int | None = None
    original_currency: str | None = None
    if isinstance(row.get("sourceAmount"), dict):
        source_currency, source_minor = money(row["sourceAmount"])
        if source_currency != currency:
            original_amount = -abs(source_minor) if outgoing else abs(source_minor)
            original_currency = source_currency
    status = text(row.get("status"), 24) or ""
    booked_raw = row.get("transactionTime") or row.get("updatedAt")
    settled_raw = row.get("settlementTime")
    settled = parse_time(settled_raw) if isinstance(settled_raw, str) else None
    declined = status in NOT_MONEY
    code = text(row.get("spendingCategory"), 16)
    internal = row.get("counterPartyType") == "CATEGORY" or row.get("source") == "INTERNAL_TRANSFER"
    counterparty = text(row.get("counterPartyName"), 200)
    description = text(row.get("reference"), 500) or text(row.get("counterPartySubEntityName"), 500)
    return TransactionData(
        external_id=safe_id(row.get("feedItemUid")),
        booked_at=parse_time(booked_raw),
        amount=amount,
        currency=account_currency,
        original_amount=original_amount,
        original_currency=original_currency,
        description=description or "",
        counterparty=counterparty,
        category_code=code,
        balance_after=None,
        pending=status in PENDING,
        internal_transfer=internal,
        declined=declined,
        settled_at=settled if status in ("SETTLED", "REFUNDED") else None,
        category=categorize(
            "starling",
            code,
            amount,
            internal,
            merchant_name(counterparty, description),
            second_name(counterparty, description),
        ),
    )
