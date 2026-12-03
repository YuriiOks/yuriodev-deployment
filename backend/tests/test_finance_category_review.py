"""The category review: payees the rules left in `other` are asked about once, in a batch, through
the assistant's client with a faked Messages API. Nothing real is sent; every payee is invented."""

import json
import logging

import httpx
import pytest

from src.dashboards.finance.review import band, parse_verdicts
from tests.dashboards_support import AUTH, execute, running, scalar
from tests.finance_support import ACC_A, seed
from tests.test_assistant import FakeApi, sse_message

pytestmark = pytest.mark.anyio

BASE = "/api/dashboards/v1/finance"
KEY = "sk-ant-test-0000000000000000000000"
ON = {"anthropic_api_key": KEY, "assistant_scopes": "personal,money"}
ROW = (
    "INSERT INTO finance.transaction (id, account_id, external_id, booked_at, amount, currency, "
    "description, category) VALUES (gen_random_uuid(), '{acc}', '{ext}', '2026-11-18 10:00+00', "
    "{amount}, 'UAH', '{text}', 'other')"
)


def answer(*verdicts):
    return sse_message([("tool", "toolu_1", "record_categories", {"verdicts": list(verdicts)})])


async def rows(db_url, *specs):
    for number, (text, amount) in enumerate(specs):
        await execute(
            db_url, ROW.format(acc=ACC_A, ext=f"review-{number}", text=text, amount=amount)
        )


def test_a_rough_size_is_a_band_never_the_amount():
    assert [band(n) for n in (100, 1_999, 9_999, 49_999, 50_000)] == [
        "under 5",
        "5 to 20",
        "20 to 100",
        "100 to 500",
        "over 500",
    ]


def test_odd_verdicts_are_unsure_or_dropped_never_guessed():
    blocks = [
        {
            "type": "tool_use",
            "name": "record_categories",
            "input": {
                "verdicts": [
                    {"id": 0, "category": "groceries", "confidence": 0.95},
                    {"id": 1, "category": "groceries", "confidence": 0.4},
                    {"id": 2, "category": "weapons", "confidence": 0.99},
                    {"id": 3, "category": "other", "confidence": 0.99},
                    {"id": 4, "category": "income", "confidence": 0.99},
                    {"id": 9, "category": "groceries", "confidence": 0.99},
                    {"id": True, "category": "groceries", "confidence": 0.99},
                    {"id": 5, "category": "groceries", "confidence": "high"},
                    "nonsense",
                ]
            },
        },
        {"type": "text", "text": "ignored"},
    ]
    assert parse_verdicts(blocks, 6) == {
        0: ("groceries", 95),
        1: (None, 40),
        2: (None, 99),
        3: (None, 99),
        4: (None, 99),
    }
    assert parse_verdicts([{"type": "tool_use", "name": "other", "input": {}}], 3) == {}


async def test_each_payee_is_asked_once_and_the_verdict_is_reused(
    db_url, make_dashboards_app, caplog
):
    api = FakeApi(
        answer(
            {"id": 0, "category": "housing_utilities", "confidence": 0.92},
            {"id": 1, "category": "education", "confidence": 0.9},
            {"id": 2, "category": "shopping", "confidence": 0.3},
        )
    )
    app = make_dashboards_app(db_url, **ON)
    app.state.assistant_transport = httpx_transport(api)
    caplog.set_level(logging.DEBUG)
    async with running(app, AUTH) as client:
        await seed(app)
        await rows(
            db_url,
            ("Zenith Cleaners 12", -2_500),
            ("ZENITH CLEANERS 40", -2_700),
            ("Acme Tutoring", -4_000),
            ("Mystery Co", -900),
        )
        decided = await app.state.category_review.run_once()
        again = await app.state.category_review.run_once()
        cleaners = await client.get(f"{BASE}/transactions", params={"q": "zenith"})
        tutor = await client.get(f"{BASE}/transactions", params={"q": "tutoring"})
        mystery = await client.get(f"{BASE}/transactions", params={"q": "mystery"})
        report = await client.get(f"{BASE}/categories")
        by_category = await client.get(f"{BASE}/transactions", params={"category": "education"})
        mine = await client.patch(
            f"{BASE}/transactions/{tutor.json()['transactions'][0]['id']}",
            json={"category": "health"},
        )
        stored = await scalar(db_url, "SELECT count(*) FROM finance.merchant_verdict")
        who = await scalar(
            db_url, "SELECT source || ':' || model FROM finance.merchant_verdict LIMIT 1"
        )

    assert (decided, again, len(api.requests)) == (3, 0, 1)
    request = api.requests[0]
    assert request["body"]["model"] == "claude-haiku-5-5"
    sent = request["body"]["messages"][0]["content"]
    assert json.loads(sent)[0] == {
        "id": 0,
        "merchant": "zenith cleaners",
        "currency": "UAH",
        "usual_amount": "20 to 100",
    }
    assert request["headers"]["x-api-key"] == KEY
    for private in (str(ACC_A), "1250000", "1234", "2500", "2700", "Main", "ext-"):
        assert private not in sent  # no account, balance, amount or id leaves
    assert (stored, who) == (3, "ai:claude-haiku-5-5")
    assert {r["category"] for r in cleaners.json()["transactions"]} == {"housing_utilities"}
    assert {r["category_by_ai"] for r in cleaners.json()["transactions"]} == {True}
    assert (tutor.json()["transactions"][0]["category"], by_category.status_code) == (
        "education",
        200,
    )
    assert [r["description"] for r in by_category.json()["transactions"]] == ["Acme Tutoring"]
    flagged = mystery.json()["transactions"][0]
    assert (flagged["category"], flagged["category_by_ai"], flagged["category_needs_review"]) == (
        "other",
        False,
        True,
    )
    uah = next(c for c in report.json()["currencies"] if c["currency"] == "UAH")
    assert {"housing_utilities", "education"} <= {c["category"] for c in uah["categories"]}
    # the owner's own choice beats the verdict
    assert mine.json()["category"] == "health"
    assert mine.json()["category_by_ai"] is False
    assert "zenith" not in caplog.text.lower()
    assert "tutoring" not in caplog.text.lower()


async def test_an_owner_rule_beats_the_verdict_and_a_verdict_never_beats_a_code(
    db_url, make_dashboards_app
):
    api = FakeApi(answer({"id": 0, "category": "shopping", "confidence": 0.95}))
    app = make_dashboards_app(db_url, **ON)
    app.state.assistant_transport = httpx_transport(api)
    async with running(app, AUTH) as client:
        await seed(app)
        await rows(db_url, ("Quill Supplies", -1_000))
        await app.state.category_review.run_once()
        listed = await client.get(f"{BASE}/transactions", params={"q": "quill"})
        row = listed.json()["transactions"][0]
        ruled = await client.patch(
            f"{BASE}/transactions/{row['id']}", json={"category": "debt", "apply_to_payee": True}
        )
        # the seeded cafe has a bank code: a verdict about its payee would not change it
        await execute(
            db_url,
            "INSERT INTO finance.merchant_verdict (merchant_key, category, confidence, model, "
            "decided_at) VALUES ('corner cafe', 'health', 99, 'm', now())",
        )
        cafe = await client.get(f"{BASE}/transactions", params={"q": "corner cafe"})

    assert (row["category"], row["category_by_ai"]) == ("shopping", True)
    assert (ruled.json()["category"], ruled.json()["category_by_ai"]) == ("debt", False)
    assert cafe.json()["transactions"][0]["category"] == "eating_out"


@pytest.mark.parametrize(
    "overrides",
    [
        {},  # no key at all
        {"anthropic_api_key": KEY, "assistant_scopes": "work-2"},  # work-2 is never allowed
        {"anthropic_api_key": KEY, "assistant_scopes": "personal"},  # the Money page not allowed
        {"anthropic_api_key": KEY, "assistant_scopes": ""},
    ],
)
async def test_nothing_is_sent_without_the_key_or_where_the_assistant_may_not_run(
    db_url, make_dashboards_app, overrides
):
    api = FakeApi()
    app = make_dashboards_app(db_url, **overrides)
    app.state.assistant_transport = httpx_transport(api)
    async with running(app, AUTH):
        await seed(app)
        await rows(db_url, ("Quill Supplies", -1_000))
        decided = await app.state.category_review.run_once()
        stored = await scalar(db_url, "SELECT count(*) FROM finance.merchant_verdict")

    assert (decided, stored, api.requests) == (0, 0, [])


async def test_an_account_entered_by_hand_is_never_sent(db_url, make_dashboards_app):
    api = FakeApi()
    app = make_dashboards_app(db_url, **ON)
    app.state.assistant_transport = httpx_transport(api)
    async with running(app, AUTH):
        await seed(app)
        await execute(db_url, "UPDATE finance.connection SET manual = true")
        await rows(db_url, ("Quill Supplies", -1_000))
        decided = await app.state.category_review.run_once()

    assert (decided, api.requests) == (0, [])


async def test_a_failing_api_or_a_bad_answer_never_breaks_anything(
    db_url, make_dashboards_app, caplog
):
    api = FakeApi(
        (500, b"{}"),
        answer({"id": 0, "category": "weapons", "confidence": 0.99}),
        (200, b"not an event stream at all"),
    )
    app = make_dashboards_app(db_url, **ON)
    app.state.assistant_transport = httpx_transport(api)
    caplog.set_level(logging.DEBUG)
    async with running(app, AUTH) as client:
        await seed(app)
        await rows(db_url, ("Quill Supplies", -1_000))
        failed = await app.state.category_review.run_once()
        none = await scalar(db_url, "SELECT count(*) FROM finance.merchant_verdict")
        outside = await app.state.category_review.run_once()
        unsure = await scalar(
            db_url, "SELECT count(*) FROM finance.merchant_verdict WHERE category IS NULL"
        )
        await execute(db_url, "DELETE FROM finance.merchant_verdict")
        garbled = await app.state.category_review.run_once()
        listed = await client.get(f"{BASE}/transactions", params={"q": "quill"})

    assert (failed, none) == (0, 0)
    assert (outside, unsure) == (1, 1)  # outside the set: stored as unsure, never a category
    assert garbled == 0
    assert listed.json()["transactions"][0]["category"] == "other"
    assert "quill" not in caplog.text.lower()


LABELLED = (
    "INSERT INTO finance.transaction (id, account_id, external_id, booked_at, amount, currency, "
    "description, counterparty, category) VALUES (gen_random_uuid(), '{acc}', 'lab-{n}', "
    "'2026-11-18 10:00+00', -1000, 'UAH', '{text}', 'Card payment', 'other')"
)


async def test_the_review_asks_about_the_description_when_the_counterparty_is_a_generic_label(
    db_url, make_dashboards_app
):
    api = FakeApi(
        answer(
            {"id": 0, "category": "eating_out", "confidence": 0.9},
            {"id": 1, "category": "housing_utilities", "confidence": 0.95},
        )
    )
    app = make_dashboards_app(db_url, **ON)
    app.state.assistant_transport = httpx_transport(api)
    async with running(app, AUTH) as client:
        await seed(app)
        for n, text in enumerate(("OCTOPUS ENERGY 4411 LONDON GB", "DELIVEROO LONDON")):
            await execute(db_url, LABELLED.format(acc=ACC_A, n=n, text=text))
        decided = await app.state.category_review.run_once()
        listed = await client.get(f"{BASE}/transactions", params={"q": "london"})

    sent = json.loads(api.requests[0]["body"]["messages"][0]["content"])
    merchants = [item["merchant"] for item in sent]
    assert decided == 2
    assert merchants == ["deliveroo london", "octopus energy london gb"]
    assert "card payment" not in json.dumps(sent)
    found = {r["category"] for r in listed.json()["transactions"]}
    assert found == {"housing_utilities", "eating_out"}


async def test_the_prompt_defines_the_categories_and_the_context(db_url, make_dashboards_app):
    api = FakeApi(answer({"id": 0, "category": "shopping", "confidence": 0.9}))
    app = make_dashboards_app(db_url, **ON)
    app.state.assistant_transport = httpx_transport(api)
    async with running(app, AUTH):
        await seed(app)
        await rows(db_url, ("Quill Supplies", -1_000))
        await app.state.category_review.run_once()

    body = api.requests[0]["body"]
    for word in ("UK and European", "fees (", "education (", "transfers (", "descriptor"):
        assert word in body["system"]
    enum = body["tools"][0]["input_schema"]["properties"]["verdicts"]["items"]["properties"]
    assert "fees" in enum["category"]["enum"]
    assert "income" not in enum["category"]["enum"]


async def test_old_versions_and_old_unsure_verdicts_are_asked_again_once(
    db_url, make_dashboards_app
):
    api = FakeApi(
        answer(
            {"id": 0, "category": "shopping", "confidence": 0.9},
            {"id": 1, "category": "health", "confidence": 0.9},
            {"id": 2, "category": "debt", "confidence": 0.9},
        )
    )
    app = make_dashboards_app(db_url, **ON)
    app.state.assistant_transport = httpx_transport(api)
    verdict = (
        "INSERT INTO finance.merchant_verdict (merchant_key, category, confidence, model, "
        "decided_at, version) VALUES ('{key}', NULL, 10, 'm', '{when}', {version})"
    )
    async with running(app, AUTH):
        await seed(app)
        await rows(db_url, ("Alpha Co", -1_000), ("Beta Co", -1_100), ("Gamma Co", -1_200))
        await execute(db_url, verdict.format(key="alpha co", when="2026-11-21", version=1))
        await execute(db_url, verdict.format(key="beta co", when="2026-01-01", version=2))
        await execute(db_url, verdict.format(key="gamma co", when="2026-11-21", version=2))
        decided = await app.state.category_review.run_once()
        again = await app.state.category_review.run_once()
        versions = await scalar(
            db_url,
            "SELECT string_agg(merchant_key || '=' || version, ',' ORDER BY merchant_key) "
            "FROM finance.merchant_verdict",
        )

    content = api.requests[0]["body"]["messages"][0]["content"]
    asked = [item["merchant"] for item in json.loads(content)]
    assert sorted(asked) == ["alpha co", "beta co"]  # the fresh version-2 unsure one is left alone
    assert (decided, again) == (2, 0)
    assert versions == "alpha co=2,beta co=2,gamma co=2"


def test_a_confidence_on_a_percent_scale_is_read_as_percent():
    blocks = [
        {
            "type": "tool_use",
            "name": "record_categories",
            "input": {
                "verdicts": [
                    {"id": 0, "category": "groceries", "confidence": 85},
                    {"id": 1, "category": "groceries", "confidence": 0.85},
                    {"id": 2, "category": "groceries", "confidence": 1},
                ]
            },
        }
    ]
    assert parse_verdicts(blocks, 3) == {
        0: ("groceries", 85),
        1: ("groceries", 85),
        2: ("groceries", 100),
    }


def httpx_transport(handler):
    return httpx.MockTransport(handler)
