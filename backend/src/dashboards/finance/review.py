"""A language-model review of the merchants no rule could sort: the last step before `other`.

A line the bank sent no usable code for and the keyword tables could not name rests in `other`.
Here a small model (`CATEGORY_REVIEW_MODEL`, Haiku by default) is asked once per normalised payee,
in batches, and its verdict is stored (`finance.merchant_verdict`: source `ai`, the model, the time)
so every later line of that payee reuses it. Precedence of what a page shows: the line's own
override, the owner's rule for the payee, the bank's code, the keyword tables, this verdict, other.

What leaves the server, per merchant: the payee as normalised for matching (lower-case letters and
digits), its currency and a rough band of the usual amount, all of it money out. No account number,
balance, account id or date, and nothing from an account entered by hand. It runs only where the
assistant may run for the Money page (`Settings.assistant_enabled("money")`: a key in the secrets
file, the `money` scope allowed; `work-2` is never allowed), as a background step that can fail
without touching sync or startup: no key, an API error or a bad answer leaves the lines in `other`.
A verdict that names a category outside the fixed set, or that is not confident, is stored as
"unsure" (no category) so the page can flag it and the payee is not asked again. Request and answer
bodies are never logged.
"""

import asyncio
import json
import logging
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

import httpx
from sqlalchemy import func, or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from src.core.config import Settings
from src.dashboards.assistant.claude_api import ApiError, MessageBuilder, stream_events
from src.dashboards.finance.categories import CATEGORIES
from src.dashboards.finance.models import (
    RULE_CATEGORY,
    Account,
    Connection,
    MerchantVerdict,
    Transaction,
)

logger = logging.getLogger("yuriodev.finance")

TOOL_NAME = "record_categories"
BATCH = 20  # merchants per request
MAX_PER_PASS = 60  # merchants asked about in one pass: a bound on cost
MIN_CONFIDENCE = 70  # percent: a less certain verdict is stored as "unsure"
EVERY_SECONDS = 15 * 60
FIRST_AFTER_SECONDS = 60
MAX_OUTPUT_TOKENS = 2000
OFFERED = tuple(name for name in CATEGORIES if name != "income")  # only money out is reviewed
REVIEW_VERSION = 2  # the prompt and threshold below; version 1 asked about the wrong key
RETRY_UNSURE_DAYS = 14  # an unsure verdict is asked again after this long
SYSTEM = (
    "You sort UK and European bank-statement lines into spending categories. Each item is the "
    "text a bank printed for one payee (the merchant descriptor), lower-cased with punctuation "
    "removed: it may carry a processor prefix (such as klarna, paypal, sq, amzn mktp), a store "
    "code, a city or a country code, and it is often abbreviated. Recognise the real merchant "
    "behind it: a national energy, water, telecom or broadband supplier, a supermarket chain, a "
    "food-delivery or ride-hailing app, a marketplace, a rail or bus operator, a streaming or "
    "software subscription are all well known and deserve a confident answer. Categories: "
    "housing_utilities (rent, mortgage, council tax, energy, water, broadband, mobile, home "
    "insurance), groceries (supermarkets and food shops), eating_out (restaurants, cafes, pubs, "
    "fast food, food delivery), transport (rail, bus, taxi, ride-hailing, fuel, parking, flights), "
    "subscriptions (streaming, software, memberships billed regularly), health (pharmacy, "
    "dentist, optician, gym, therapy), shopping (retail, marketplaces, clothes, electronics, "
    "gifts), entertainment (cinema, events, games, hotels, holidays), debt (loan, credit-card or "
    "instalment-plan repayments), cash (cash withdrawals), fees (bank interest, overdraft and "
    "account charges), education (schools, tuition, courses), transfers (money moved between the "
    "owner's own accounts), transfers_out (payments to other people), other (only when you "
    "truly cannot tell). Give the category and a confidence between 0 and 1. Answer only by "
    "calling the tool once with a verdict for every item; be unsure only when the text really "
    "does not identify the payee, and never guess a person's purpose."
)
TOOL = {
    "name": TOOL_NAME,
    "description": "The category and the confidence for each payee.",
    "input_schema": {
        "type": "object",
        "properties": {
            "verdicts": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "id": {"type": "integer"},
                        "category": {"type": "string", "enum": list(OFFERED)},
                        "confidence": {"type": "number", "minimum": 0, "maximum": 1},
                    },
                    "required": ["id", "category", "confidence"],
                },
            }
        },
        "required": ["verdicts"],
    },
}
BANDS = ((500, "under 5"), (2_000, "5 to 20"), (10_000, "20 to 100"), (50_000, "100 to 500"))


def band(minor: int) -> str:
    """A rough size of a payment in major units (two decimals assumed): never the amount."""
    for limit, name in BANDS:
        if minor < limit:
            return name
    return "over 500"


@dataclass(frozen=True)
class Candidate:
    payee: str
    currency: str
    size: str


async def candidates(session: AsyncSession, limit: int, now: datetime) -> list[Candidate]:
    """The merchants (`transaction.merchant_key`: the description read first) that rest in `other`
    with no override or owner rule, on accounts read by a connector or an API (never one entered
    by hand), most frequent first, that have no verdict of the present version, or an unsure one
    older than `RETRY_UNSURE_DAYS`."""
    stale = MerchantVerdict.version < REVIEW_VERSION
    unsure_old = (MerchantVerdict.category.is_(None)) & (
        MerchantVerdict.decided_at < now - timedelta(days=RETRY_UNSURE_DAYS)
    )
    rows = (
        await session.execute(
            select(
                Transaction.merchant_key,
                func.min(Transaction.currency),
                func.avg(func.abs(Transaction.amount)),
            )
            .join(Account, Account.id == Transaction.account_id)
            .join(Connection, Connection.id == Account.connection_id)
            .outerjoin(MerchantVerdict, MerchantVerdict.merchant_key == Transaction.merchant_key)
            .where(
                Connection.manual.is_(False),
                Transaction.merchant_key.is_not(None),
                Transaction.amount < 0,
                Transaction.declined.is_(False),
                Transaction.internal_transfer.is_(False),
                Transaction.category_override.is_(None),
                or_(Transaction.category.is_(None), Transaction.category == "other"),
                RULE_CATEGORY.is_(None),
                or_(MerchantVerdict.merchant_key.is_(None), stale, unsure_old),
            )
            .group_by(Transaction.merchant_key)
            .order_by(func.count(Transaction.id).desc(), Transaction.merchant_key)
            .limit(limit)
        )
    ).all()
    return [Candidate(str(key), str(cur), band(int(avg))) for key, cur, avg in rows if key]


def parse_verdicts(blocks: list[dict[str, Any]], size: int) -> dict[int, tuple[str | None, int]]:
    """`{index: (category or None, confidence percent)}` from the tool call; anything malformed,
    out of the fixed set or not confident is `(None, confidence)`, never a guess."""
    found: dict[int, tuple[str | None, int]] = {}
    for block in blocks:
        if block.get("type") != "tool_use" or block.get("name") != TOOL_NAME:
            continue
        verdicts = block.get("input", {}).get("verdicts")
        for item in verdicts if isinstance(verdicts, list) else []:
            if not isinstance(item, dict):
                continue
            index, category = item.get("id"), item.get("category")
            confidence = item.get("confidence")
            if not isinstance(index, int) or isinstance(index, bool) or not 0 <= index < size:
                continue
            if not isinstance(confidence, int | float) or isinstance(confidence, bool):
                continue
            # asked for 0 to 1; a model that answers on a 0 to 100 scale is read as percent
            scaled = float(confidence) if float(confidence) > 1 else float(confidence) * 100
            percent = max(0, min(100, round(scaled)))
            sure = category in OFFERED and category != "other" and percent >= MIN_CONFIDENCE
            found[index] = (str(category) if sure else None, percent)
    return found


async def _ask(
    client: httpx.AsyncClient, settings: Settings, batch: list[Candidate]
) -> dict[int, tuple[str | None, int]]:
    key = settings.anthropic_api_key
    if key is None:
        return {}
    items = [
        {"id": i, "merchant": c.payee, "currency": c.currency, "usual_amount": c.size}
        for i, c in enumerate(batch)
    ]
    body = {
        "model": settings.category_review_model,
        "max_tokens": MAX_OUTPUT_TOKENS,
        "stream": True,
        "system": SYSTEM,
        "tools": [TOOL],
        "messages": [{"role": "user", "content": json.dumps(items, separators=(",", ":"))}],
    }
    builder = MessageBuilder()
    async for name, data in stream_events(client, key, body):
        builder.feed(name, data)
    return parse_verdicts(builder.content(), len(batch))


async def review_pass(
    sessions: async_sessionmaker[AsyncSession],
    settings: Settings,
    transport: httpx.AsyncBaseTransport | None,
    now: datetime,
) -> int:
    """Ask about the payees still in `other` and store the verdicts; returns how many payees were
    decided. Does nothing (and sends nothing) unless the assistant is enabled for the Money page."""
    if not settings.assistant_enabled("money"):
        return 0
    async with sessions() as session:
        todo = await candidates(session, MAX_PER_PASS, now)
    decided = 0
    timeout = httpx.Timeout(60.0, connect=10.0)
    async with httpx.AsyncClient(timeout=timeout, transport=transport) as client:
        for start in range(0, len(todo), BATCH):
            batch = todo[start : start + BATCH]
            try:
                verdicts = await _ask(client, settings, batch)
            except ApiError as exc:
                logger.warning(
                    "category review stopped",
                    extra={"event": "finance.review_api", "kind": exc.kind, "status": exc.status},
                )
                break
            if not verdicts:
                continue
            async with sessions() as session, session.begin():
                for index, (category, percent) in verdicts.items():
                    values = {
                        "category": category,
                        "confidence": percent,
                        "source": "ai",
                        "model": settings.category_review_model,
                        "decided_at": now,
                        "version": REVIEW_VERSION,
                    }
                    await session.execute(
                        pg_insert(MerchantVerdict)
                        .values(merchant_key=batch[index].payee, **values)
                        .on_conflict_do_update(
                            index_elements=[MerchantVerdict.merchant_key], set_=values
                        )
                    )
            decided += len(verdicts)
    if decided:
        logger.info(
            "category review done", extra={"event": "finance.review_done", "payees": decided}
        )
    return decided


class ReviewWorker:
    """The background step: a pass every quarter of an hour, never raising. Started with the app
    only where the review is enabled; `run_once` is the seam the tests call."""

    def __init__(
        self,
        settings: Settings,
        sessions_of: Callable[[], async_sessionmaker[AsyncSession]],
        transport_of: Callable[[], httpx.AsyncBaseTransport | None],
        clock: Callable[[], datetime],
    ) -> None:
        self._settings = settings
        self._sessions_of = sessions_of
        self._transport_of = transport_of
        self._clock = clock

    async def run_once(self) -> int:
        try:
            return await review_pass(
                self._sessions_of(), self._settings, self._transport_of(), self._clock()
            )
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # a failed review must never reach sync or startup
            logger.warning(
                "category review failed",
                extra={"event": "finance.review_failed", "error": type(exc).__name__},
            )
            return 0

    async def run_forever(self) -> None:
        await asyncio.sleep(FIRST_AFTER_SECONDS)
        while True:
            await self.run_once()
            await asyncio.sleep(EVERY_SECONDS)
