"""Fakes for the Starling and Wise tests: each bank behind MockTransport, in the response shapes
of its documentation (https://api.starlingbank.com/api/openapi.json, https://docs.wise.com).
Everything is invented: made-up merchants, round amounts, ids that are not real ones. Every request
is recorded in `calls` as (method, host, path, params)."""

from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
from pydantic import SecretStr

from src.dashboards.finance.base import FinanceCollector
from src.dashboards.finance.starling import StarlingProvider
from src.dashboards.finance.wise import WiseProvider
from tests.collectors_support import json_response

STARLING_KEY = "starling-test-key-9921"
WISE_KEY = "wise-test-key-5530"
ACCOUNT = "11111111-1111-4111-8111-111111111111"
CATEGORY = "22222222-2222-4222-8222-222222222222"
GOAL = "33333333-3333-4333-8333-333333333333"
SPACE = "44444444-4444-4444-8444-444444444444"


async def no_sleep(seconds: float) -> None:
    return None


def when(month: int, day: int, hour: int = 12) -> datetime:
    return datetime(2026, month, day, hour, 0, tzinfo=UTC)


def iso(moment: datetime) -> str:
    return moment.strftime("%Y-%m-%dT%H:%M:%S.000Z")


def sl_item(
    uid: str,
    moment: datetime,
    minor: int,
    *,
    out: bool = True,
    status: str = "SETTLED",
    name: str | None = "Corner Cafe",
    reference: str | None = "Lunch",
    category: str = "EATING_OUT",
    kind: str = "MERCHANT",
    source: str = "MASTER_CARD",
    currency: str = "GBP",
    source_amount: tuple[str, int] | None = None,
) -> dict[str, Any]:
    row: dict[str, Any] = {
        "feedItemUid": uid,
        "categoryUid": CATEGORY,
        "amount": {"currency": currency, "minorUnits": minor},
        "direction": "OUT" if out else "IN",
        "updatedAt": iso(moment),
        "transactionTime": iso(moment),
        "settlementTime": iso(moment + timedelta(days=1)),
        "source": source,
        "status": status,
        "counterPartyType": kind,
        "spendingCategory": category,
    }
    if name:
        row["counterPartyName"] = name
    if reference:
        row["reference"] = reference
    if source_amount:
        row["sourceAmount"] = {"currency": source_amount[0], "minorUnits": source_amount[1]}
    return row


class FakeStarling:
    def __init__(self, items: list[dict[str, Any]], created: str = "2026-03-01T09:00:00.000Z"):
        self.items = items
        self.created = created
        self.calls: list[tuple[str, str, str, dict[str, str]]] = []
        self.failures: list[httpx.Response | None] = []
        self.identifiers_forbidden = False
        self.spaces_state = "ACTIVE"
        self.balance = {"currency": "GBP", "minorUnits": 125_050}

    def feed_calls(self) -> list[tuple[str, str, str, dict[str, str]]]:
        return [c for c in self.calls if "/feed/" in c[2]]

    def __call__(self, request: httpx.Request) -> httpx.Response:
        params = dict(request.url.params)
        path = request.url.path
        self.calls.append((request.method, request.url.host, path, params))
        if request.headers.get("authorization") != f"Bearer {STARLING_KEY}":
            return json_response({"errors": [{"message": "invalid_token"}], "success": False}, 401)
        if "/feed/" in path and self.failures:
            failure = self.failures.pop(0)
            if failure is not None:
                return failure
        if path == "/api/v2/accounts":
            return json_response(
                {
                    "accounts": [
                        {
                            "accountUid": ACCOUNT,
                            "accountType": "PRIMARY",
                            "defaultCategory": CATEGORY,
                            "currency": "GBP",
                            "createdAt": self.created,
                            "name": "Sample Holder",
                        },
                        {
                            "accountUid": "55555555-5555-4555-8555-555555555555",
                            "accountType": "LOAN",
                            "defaultCategory": "66666666-6666-4666-8666-666666666666",
                            "currency": "GBP",
                            "createdAt": self.created,
                            "name": "A loan",
                        },
                    ]
                }
            )
        if path.endswith("/balance"):
            return json_response(
                {
                    "clearedBalance": {"currency": "GBP", "minorUnits": 130_000},
                    "effectiveBalance": self.balance,
                    "pendingTransactions": {"currency": "GBP", "minorUnits": 0},
                    "acceptedOverdraft": {"currency": "GBP", "minorUnits": 50_000},
                    "totalClearedBalance": {"currency": "GBP", "minorUnits": 999_999},
                    "totalEffectiveBalance": {"currency": "GBP", "minorUnits": 999_999},
                }
            )
        if path.endswith("/identifiers"):
            if self.identifiers_forbidden:
                return json_response({"errors": [{"message": "forbidden"}]}, 403)
            return json_response({"accountIdentifier": "12345678", "bankIdentifier": "608371"})
        if path.endswith("/spaces"):
            return json_response(
                {
                    "savingsGoals": [
                        {
                            "savingsGoalUid": GOAL,
                            "name": "Holiday",
                            "target": {"currency": "GBP", "minorUnits": 200_000},
                            "totalSaved": {"currency": "GBP", "minorUnits": 45_000},
                            "savedPercentage": 22,
                            "state": self.spaces_state,
                        }
                    ],
                    "spendingSpaces": [
                        {
                            "spaceUid": SPACE,
                            "name": "Bills",
                            "balance": {"currency": "GBP", "minorUnits": 7_000},
                            "state": "ACTIVE",
                            "spendingSpaceType": "EXPENSE",
                        }
                    ],
                }
            )
        if path.endswith("/transactions-between"):
            low, high = params["minTransactionTimestamp"], params["maxTransactionTimestamp"]
            return json_response(
                {"feedItems": [i for i in self.items if low <= i["transactionTime"] <= high]}
            )
        if f"/category/{CATEGORY}" in path:
            return json_response(
                {"feedItems": [i for i in self.items if i["updatedAt"] >= params["changesSince"]]}
            )
        return json_response({"errors": [{"message": "not found"}]}, 404)


def starling_collector(clock: Any) -> FinanceCollector:
    provider = StarlingProvider(SecretStr(STARLING_KEY), clock, no_sleep)
    return FinanceCollector(provider, 0, no_sleep)


class FakeWise:
    def __init__(self, activities: list[dict[str, Any]], page: int = 100) -> None:
        self.activities = activities
        self.page = page
        self.calls: list[tuple[str, str, str, dict[str, str]]] = []
        self.failures: list[httpx.Response] = []
        self.balance_failures: list[httpx.Response] = []
        self.balances: list[dict[str, Any]] = [
            balance(200001, "GBP", 310.86),
            balance(200002, "EUR", 12.5),
            balance(200003, "GBP", 1000.0, kind="SAVINGS", name="Holiday jar"),
        ]

    def __call__(self, request: httpx.Request) -> httpx.Response:
        params = dict(request.url.params)
        path = request.url.path
        self.calls.append((request.method, request.url.host, path, params))
        if request.headers.get("authorization") != f"Bearer {WISE_KEY}":
            return json_response({"error": "unauthorized"}, 401)
        if path == "/v2/profiles":
            return json_response(
                [{"id": 1001, "type": "PERSONAL", "fullName": "Sample Holder", "email": "a@b.test"}]
            )
        if path == "/v4/profiles/1001/balances":
            assert params["types"] == "STANDARD,SAVINGS"
            if self.balance_failures:
                return self.balance_failures.pop(0)
            return json_response(self.balances)
        if path == "/v1/profiles/1001/activities":
            if self.failures:
                return self.failures.pop(0)
            rows = [
                a for a in self.activities if params["since"] <= a["createdOn"] <= params["until"]
            ]
            start = int(params.get("nextCursor", "0"))
            size = min(int(params["size"]), self.page)
            chunk = rows[start : start + size]
            more = start + size < len(rows)
            return json_response(
                {"cursor": str(start + size) if more else None, "activities": chunk}
            )
        return json_response({"error": "not found"}, 404)


def balance(
    balance_id: int, currency: str, value: float, kind: str = "STANDARD", name: str | None = None
) -> dict[str, Any]:
    amount = {"value": value, "currency": currency}
    return {
        "id": balance_id,
        "currency": currency,
        "type": kind,
        "name": name,
        "icon": None,
        "investmentState": "NOT_INVESTED",
        "amount": amount,
        "reservedAmount": {"value": 0, "currency": currency},
        "cashAmount": amount,
        "totalWorth": amount,
        "creationTime": "2026-09-01T10:00:00.000Z",
        "modificationTime": "2026-11-01T10:00:00.000Z",
        "visible": True,
    }


def activity(
    key: str,
    moment: datetime,
    kind: str,
    title: str,
    primary: str,
    *,
    secondary: str = "",
    status: str = "COMPLETED",
) -> dict[str, Any]:
    return {
        "id": f"activity-{key}=",
        "type": kind,
        "resource": {"type": "TRANSFER", "id": key},
        "title": title,
        "description": "sample",
        "primaryAmount": primary,
        "secondaryAmount": secondary,
        "status": status,
        "createdOn": iso(moment),
        "updatedOn": iso(moment + timedelta(hours=1)),
    }


def wise_collector() -> FinanceCollector:
    return FinanceCollector(WiseProvider(SecretStr(WISE_KEY), no_sleep), 0, no_sleep)
