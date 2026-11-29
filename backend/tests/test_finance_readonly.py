"""The bank providers can only read: GET, a fixed host, https, a path that stays on it."""

import re
from decimal import Decimal
from pathlib import Path

import httpx
import pytest

from src.core.http import UpstreamError
from src.dashboards.finance import lunchflow, starling, wise
from src.dashboards.finance.readonly import (
    BANK_HOSTS,
    LUNCHFLOW_HOST,
    STARLING_HOST,
    WISE_HOST,
    bank_get,
)
from src.dashboards.finance.wise import (
    amount_text,
    direction_of,
    minor_units,
    parse_activity,
    parse_balances,
    parse_profiles,
)
from tests.collectors_support import json_response

pytestmark = pytest.mark.anyio


def recording():
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return json_response({"ok": True})

    return seen, httpx.AsyncClient(transport=httpx.MockTransport(handler))


async def test_bank_get_keeps_decimal_numbers_exact():
    def handler(request: httpx.Request) -> httpx.Response:
        stream = httpx.ByteStream(b'{"amount": 437.03, "n": 3}')
        return httpx.Response(200, headers={"content-type": "application/json"}, stream=stream)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        body = await bank_get(client, WISE_HOST, "/x", headers={})
    assert body == {"amount": Decimal("437.03"), "n": 3}
    assert isinstance(body["amount"], Decimal)


async def test_bank_get_sends_one_get_over_https_to_the_fixed_host():
    seen, client = recording()
    async with client:
        await bank_get(client, WISE_HOST, "/v2/profiles", headers={"Authorization": "x"})
        await bank_get(client, STARLING_HOST, "/api/v2/accounts", headers={}, params={"a": 1})
    assert [(r.method, r.url.scheme, r.url.host) for r in seen] == [
        ("GET", "https", "api.wise.com"),
        ("GET", "https", "api.starlingbank.com"),
    ]
    assert not any(r.content for r in seen)


@pytest.mark.parametrize(
    ("host", "path"),
    [
        ("evil.example", "/x"),
        (WISE_HOST, "//evil.example/x"),
        (WISE_HOST, "/a/../b"),
        (WISE_HOST, "/a?b=1"),
        (WISE_HOST, "/a#b"),
        (WISE_HOST, "/a\\b"),
        (WISE_HOST, "/a b"),
        (WISE_HOST, "/a@b"),
        (WISE_HOST, "/%2e"),
        (WISE_HOST, "relative"),
    ],
)
async def test_bank_get_refuses_anything_that_could_leave_the_host(host, path):
    seen, client = recording()
    async with client:
        with pytest.raises(UpstreamError) as raised:
            await bank_get(client, host, path, headers={})
    assert raised.value.kind == "bad_request"
    assert not seen
    assert {STARLING_HOST, WISE_HOST, LUNCHFLOW_HOST} == BANK_HOSTS


def test_the_provider_modules_cannot_send_anything_but_a_get():
    forbidden = re.compile(
        r"post_|put_|patch_|request_json_capped|request_capped|\.post\(|\.put\(|\.patch\(|"
        r"\.delete\(|\.request\(|\.stream\(|\.send\(|import httpx2"
    )
    for module in (starling, wise, lunchflow):
        source = Path(module.__file__).read_text()
        assert not forbidden.search(source), module.__name__
        assert "get_json_capped" not in source  # only through readonly.bank_get


@pytest.mark.parametrize(
    ("value", "currency", "expected"),
    [
        (Decimal("310.86"), "GBP", 31086),
        (310.86, "GBP", 31086),
        (12.5, "EUR", 1250),
        (0, "GBP", 0),
        (1000, "JPY", 1000),
        (-4.1, "GBP", -410),
    ],
)
def test_wise_amounts_become_exact_minor_units(value, currency, expected):
    assert minor_units(value, currency) == expected


@pytest.mark.parametrize("value", [1.005, True, "1.00", None, 10.0**20])
def test_wise_amounts_that_are_not_exact_are_refused(value):
    with pytest.raises(UpstreamError):
        minor_units(value, "GBP")


def test_amount_text_and_direction_rules():
    assert amount_text("1,234.50 GBP") == ("", 123450, "GBP")
    assert amount_text("<strong>+ 5 EUR</strong>") == ("+", 500, "EUR")
    for bad in ("12.345 GBP", "GBP 12", None, 5, "12 gbp", ""):
        assert amount_text(bad) is None
    assert direction_of("CARD_PAYMENT", "x", "") == -1
    assert direction_of("BALANCE_DEPOSIT", "x", "") == 1
    assert direction_of("X", "<positive>x", "") == 1
    assert direction_of("X", "<negative>x", "") == -1
    assert direction_of("X", "<negative><positive>", "") is None
    assert direction_of("CARD_PAYMENT", "<positive>x", "") is None  # clash: never guessed
    assert direction_of("X", "x", "+") == 1
    assert direction_of("INTERBALANCE", "x", "") is None


def test_wise_parsers_refuse_a_malformed_answer():
    for body in ({}, [1], [{"id": "x"}], [{"id": True}]):
        with pytest.raises(UpstreamError):
            parse_profiles(body)
    with pytest.raises(UpstreamError):
        parse_balances({}, False)
    with pytest.raises(UpstreamError):
        parse_balances([1], False)
    with pytest.raises(UpstreamError):
        parse_balances([{"id": 0}], False)
    with pytest.raises(UpstreamError):
        parse_balances([{"id": 5, "currency": "GBP", "amount": 3}], False)
    wrong = {"id": 5, "currency": "GBP", "amount": {"currency": "EUR", "value": 1}}
    with pytest.raises(UpstreamError):
        parse_balances([wrong], False)
    hidden = [{"id": 5, "currency": "GBP", "visible": False}]
    assert parse_balances(hidden, False) == []
    assert parse_profiles([{"id": 3, "type": "business"}]) == [(3, True)]
    with pytest.raises(UpstreamError):
        parse_activity(5, "GBP", frozenset({"GBP"}))
    assert parse_activity({"type": "X"}, "GBP", frozenset({"GBP"})) is None


def test_starling_parsers_refuse_a_malformed_answer():
    calls = (
        lambda: starling.parse_listing({}),
        lambda: starling.parse_listing({"accounts": [1]}),
        lambda: starling.parse_feed([], "GBP"),
        lambda: starling.parse_feed({"feedItems": [1]}, "GBP"),
        lambda: starling.parse_spaces([], "p"),
        lambda: starling.parse_spaces({"savingsGoals": [1]}, "p"),
        lambda: starling.parse_spaces({"spendingSpaces": [1]}, "p"),
    )
    for call in calls:
        with pytest.raises(UpstreamError):
            call()
    with pytest.raises(UpstreamError):
        starling.parse_account({"type": "PRIMARY"}, [], None)
    with pytest.raises(UpstreamError):
        starling.money({"currency": "gbp", "minorUnits": 1})
    row = {
        "feedItemUid": "a1",
        "amount": {"currency": "GBP", "minorUnits": 5},
        "direction": "SIDEWAYS",
        "transactionTime": "2026-11-20T10:00:00.000Z",
    }
    with pytest.raises(UpstreamError):
        starling.parse_item(row, "GBP")
    with pytest.raises(UpstreamError):
        starling.parse_item({**row, "direction": "IN"}, "EUR")  # a feed is in its own currency
    inactive = {"savingsGoals": [{"state": "ARCHIVED"}], "spendingSpaces": [{"state": "ARCHIVED"}]}
    assert starling.parse_spaces(inactive, "p") == []
