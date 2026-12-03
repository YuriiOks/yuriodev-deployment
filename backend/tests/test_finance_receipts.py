"""Receipt e-mails: the sender allow-list on the wire, the parsers, the consent, the matching to
bank lines and the reads. Every message, merchant, reference and amount here is invented."""

import base64
import json
import uuid
from datetime import UTC, date, datetime, timedelta
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from mcp import Client
from pydantic import SecretStr

from src.core.http import UpstreamError
from src.dashboards.finance import gmail, receipts
from src.dashboards.finance.gmail import Message
from src.dashboards.finance.models import Connection, GmailToken, Transaction
from src.dashboards.finance.receipts import ReceiptsCollector
from tests.collectors_support import json_response
from tests.dashboards_support import AUTH, running, scalar
from tests.finance_support import LINK, NOW, account

pytestmark = pytest.mark.anyio

BASE = "/api/dashboards/v1/finance"
G_ID = "sample-client.apps.example"
G_KEY = "gm-client-value-5582"
G_BASE = "https://dev.example.test"
G_REDIRECT = f"{G_BASE}/api/dashboards/v1/finance/gmail/callback"
ACCESS = "gm-access-value-0001"
REFRESH = "gm-refresh-value-0002"
CARD = uuid.UUID(int=20)  # GBP
MAIN = uuid.UUID(int=21)  # UAH
UBER, AMAZON, KLARNA = "noreply@uber.com", "auto-confirm@amazon.co.uk", "noreply-uk@klarna.co.uk"
RULE = "-" * 40


def klarna_body(
    merchant: str, reference: str, strip: str, option: str, total: str, lead: str = ""
) -> str:
    return "\n\n".join(
        [
            lead,
            strip,
            "Summary",
            merchant,
            RULE,
            "Klarna order reference",
            reference,
            RULE,
            "Payment option",
            option,
            "Order details",
            "Total",
            total,
        ]
    )


PLAN = klarna_body(
    "Sample Shoes",
    "ABCD1234",
    "Paid20 Dec20 Jan£20.00£20.00£20.00",
    "Pay in 3",
    "£60.00",
    "Your payment of £20.00 will be automatically charged on 20 December 2026.",
)
LONG_PLAN = klarna_body(
    "Sample Air",
    "WXYZ9876",
    "Paid18 Dec18 Jan18 Feb£65.00£72.00£72.00£72.00",
    "Pay over 6 months",
    "£497.00",
)
UPCOMING = klarna_body(
    "Sample Gadgets",
    "GADG5555",
    "Paid23 Nov23 Dec£10.00£10.00£10.00",
    "Pay in 3",
    "£30.00",
    "£10.00 will be charged to your card on 23 November 2026.",
)
WINDOWED = klarna_body(
    "Sample Sofa",
    "SOFA7777",
    "Paid25 Nov25 Dec25 Jan£30.00£30.00£30.00£30.00",
    "Pay over 6 months",
    "£210.00",
)
RECEIVED = klarna_body("Sample Shoes", "ABCD1234", "", "Pay in 3", "£60.00", "We received £20.00.")
ORDERED = "Ordered: 'Sample Desk Lamp...' and 2 more items"
AMAZON_HTML = (
    "<html><head><style>p{color:red}</style></head><body><script>x()</script>"
    "<p>Order # 123-1234567-1234567</p><table><tr><td>Order Total:</td>"
    "<td>&pound;45.67</td></tr></table></body></html>"
)


def mail(
    ident: str, sender: str, subject: str, when: datetime, text: str = "", html: str = ""
) -> dict:
    def part(kind: str, body: str) -> dict:
        data = base64.urlsafe_b64encode(body.encode()).decode().rstrip("=")
        return {"mimeType": kind, "body": {"data": data}}

    return {
        "id": ident,
        "internalDate": str(int(when.timestamp() * 1000)),
        "payload": {
            "mimeType": "multipart/alternative",
            "headers": [
                {"name": "From", "value": f"Sender <{sender}>"},
                {"name": "Subject", "value": subject},
            ],
            "body": {},
            "parts": [part("text/plain", text), part("text/html", html)],
        },
    }


def at(day: int, hour: int = 10) -> datetime:
    return datetime(2026, 11, day, hour, 0, tzinfo=UTC)


def inbox() -> list[dict]:
    """Oldest first."""
    return [
        mail("m01", UBER, "Your Friday trip with Uber", at(20), "Total £12.50\nFare"),
        mail("m02", KLARNA, "Thanks for choosing Klarna", at(20, 11), PLAN),
        mail("m03", UBER, "Your order with Uber Eats", at(21), "Total\n£23.40"),
        mail("m04", AMAZON, ORDERED, at(21, 11), "", AMAZON_HTML),
        mail("m05", KLARNA, "Upcoming scheduled payment", at(21, 12), UPCOMING),
        mail("m06", KLARNA, "123456 is your 6-digit code", at(21, 13), "123456"),
        mail("m07", UBER, "They are classics", at(21, 14), "Total £1.00"),
        mail("m08", "someone@example.test", "Hello", at(21, 15), "Total £9.99"),
    ]


class FakeGoogle:
    """Google's token endpoint and the two Gmail reads; anything else fails the test."""

    def __init__(self, messages: list[dict] | None = None, page: int = 100) -> None:
        self.messages = {item["id"]: item for item in messages or []}
        self.page = page
        self.queries: list[str] = []
        self.reads: list[str] = []
        self.refresh_status = 200
        self.refreshes = 0
        self.codes = ["code-1"]

    def __call__(self, request: httpx.Request) -> httpx.Response:
        if request.url.host == "oauth2.googleapis.com":
            return self._token(parse_qs(request.content.decode()))
        assert request.url.host == "gmail.googleapis.com"
        assert request.method == "GET"
        assert request.headers["authorization"] == f"Bearer {ACCESS}"
        path = request.url.path
        if path == "/gmail/v1/users/me/messages":
            return self._listing(request)
        ident = path.rsplit("/", 1)[1]
        self.reads.append(ident)
        return json_response(self.messages[ident])

    def _token(self, form: dict[str, list[str]]) -> httpx.Response:
        assert form["client_id"] == [G_ID]
        assert form["client_secret"] == [G_KEY]
        if form["grant_type"] == ["authorization_code"]:
            if form["code"][0] not in self.codes or form["redirect_uri"] != [G_REDIRECT]:
                return json_response({"error": "invalid_grant"}, 400)
            self.codes.remove(form["code"][0])
            body = {"access_token": ACCESS, "refresh_token": REFRESH, "expires_in": 3599}
            return json_response(body)
        self.refreshes += 1
        if self.refresh_status != 200 or form["refresh_token"] != [REFRESH]:
            return json_response({"error": "invalid_grant"}, self.refresh_status)
        return json_response({"access_token": ACCESS, "expires_in": 3599})

    def _listing(self, request: httpx.Request) -> httpx.Response:
        self.queries.append(request.url.params["q"])
        newest_first = sorted(self.messages, reverse=True)
        start = int(request.url.params.get("pageToken", "0"))
        chunk = newest_first[start : start + self.page]
        body: dict = {"messages": [{"id": ident} for ident in chunk]}
        if start + self.page < len(newest_first):
            body["nextPageToken"] = str(start + self.page)
        return json_response(body)


def line(n: int, acc: uuid.UUID, when: datetime, amount: int, text: str, **extra) -> Transaction:
    return Transaction(
        id=uuid.UUID(int=2000 + n),
        account_id=acc,
        external_id=f"rc-{n}",
        booked_at=when,
        amount=amount,
        currency="GBP" if acc == CARD else "UAH",
        description=text,
        category="other",
        **extra,
    )


async def seed(app, consent: bool = True, expires: datetime | None = None) -> None:
    trip = {"original_amount": -1250, "original_currency": "GBP"}
    rows = [
        line(1, MAIN, at(20, 9), -62_500, "Ride", **trip),
        line(2, CARD, at(21, 20), -2340, "UBER *EATS HELP.UBER.COM"),
        line(3, CARD, at(21, 21), -2340, "Corner Shop"),
        line(4, CARD, at(22, 9), -4567, "Sample Store"),
        line(5, CARD, at(22, 10), -4567, "Other Store"),
        line(6, CARD, at(23, 12), -1000, "KLARNA*SAMPLE GADGETS"),
        line(7, CARD, at(20, 12), -2000, "Declined try", declined=True),
    ]
    async with app.state.dashboards.sessions() as session, session.begin():
        session.add(Connection(id=LINK, provider="sample", ref="main", status="ok"))
        await session.flush()
        session.add_all([account(CARD, "Card", "GBP", 0), account(MAIN, "Main", "UAH", 0)])
        await session.flush()
        session.add_all(rows)
        if consent:
            session.add(
                GmailToken(
                    id=1,
                    access_token=ACCESS,
                    refresh_token=REFRESH,
                    expires_at=expires or NOW + timedelta(hours=1),
                )
            )


async def collect(app, fake: FakeGoogle, collector: ReceiptsCollector | None = None, now=NOW):
    collector = collector or ReceiptsCollector(secret(G_ID), secret(G_KEY))
    async with httpx.AsyncClient(transport=httpx.MockTransport(fake)) as client:
        return await collector.collect(client, app.state.dashboards.sessions, now)


def secret(value: str) -> SecretStr:
    return SecretStr(value)


def message(source: str, subject: str, text: str, when: datetime = NOW) -> Message:
    return Message("m1", source, subject, when, text)


# --- the allow-list and the decoding (no database) ---


def test_every_listing_query_carries_the_sender_allow_list():
    query = gmail.build_query(date(2026, 11, 3))

    assert query == (
        "{from:noreply@uber.com from:auto-confirm@amazon.co.uk from:noreply-uk@klarna.co.uk} "
        "after:2026/11/03"
    )
    assert set(gmail.SENDERS) == {UBER, AMAZON, KLARNA}


def test_a_message_of_another_sender_is_dropped_unread_and_html_is_reduced_to_text():
    foreign = mail("m08", "someone@example.test", "Hello", NOW, "Total £9.99")
    amazon = mail("m04", AMAZON, "Ordered: 'Thing'", NOW, "  ", AMAZON_HTML)

    decoded = gmail.decode_message("m04", amazon)

    assert gmail.decode_message("m08", foreign) is None
    assert decoded is not None
    assert decoded.text == "Order # 123-1234567-1234567\nOrder Total:\n£45.67"
    assert (decoded.source, decoded.received_at) == ("amazon", NOW)


@pytest.mark.parametrize(
    "body",
    [
        [],
        {"payload": []},
        {"payload": {"headers": [{"name": "From", "value": UBER}]}},
        {"payload": {"headers": [{"name": "From", "value": UBER}]}, "internalDate": "soon"},
    ],
)
def test_an_unreadable_message_is_an_error_not_a_guess(body):
    with pytest.raises(UpstreamError):
        gmail.decode_message("m1", body)


def test_a_broken_body_part_decodes_to_nothing():
    broken = mail("m01", UBER, "Your trip with Uber", NOW)
    broken["payload"]["parts"] = [{"mimeType": "text/plain", "body": {"data": "a"}}, "junk"]

    decoded = gmail.decode_message("m01", broken)

    assert decoded is not None
    assert decoded.text == ""


# --- the parsers ---


def test_money_is_exact_minor_units():
    assert receipts.money("pay £1,234.56 now") == (123_456, "GBP")
    assert receipts.money("€ 7.05") == (705, "EUR")
    assert receipts.money("$12.00") == (1200, "USD")
    assert receipts.money("12.00") is None
    assert receipts.money(None) is None


def test_uber_tells_a_trip_from_an_order_and_ignores_the_rest():
    trip = receipts.parse(message("uber", "Your Friday trip with Uber", "Total £12.50"))
    eats = receipts.parse(message("uber", "Your order with Uber Eats", "Total\n£23.40"))
    bare = receipts.parse(message("uber", "Your Monday trip with Uber", "Thanks"))
    advert = receipts.parse(message("uber", "Classics", "Total £1.00"))

    assert (trip.kind, trip.merchant, trip.amount, trip.currency) == ("trip", "Uber", 1250, "GBP")
    assert (eats.kind, eats.merchant, eats.amount) == ("eats", "Uber Eats", 2340)
    assert (bare.kind, bare.amount, bare.currency) == ("trip", None, None)
    assert advert.kind == "ignored"


def test_amazon_keeps_the_order_number_the_total_and_the_item_titles():
    text = "Order # 123-1234567-1234567\nOrder Total:\n£45.67"
    order = receipts.parse(message("amazon", ORDERED, text))
    single = receipts.parse(message("amazon", "Ordered: 'Sample Mug'", "Grand Total £5.00"))
    other = receipts.parse(message("amazon", "Delivered: 'Sample Mug'", text))

    assert (order.kind, order.reference, order.amount) == ("order", "123-1234567-1234567", 4567)
    assert order.items == ("Sample Desk Lamp...", "+2 more")
    assert (single.items, single.reference, single.amount) == (("Sample Mug",), None, 500)
    assert other.kind == "ignored"


def test_a_klarna_plan_is_read_from_its_schedule_strip():
    started = receipts.parse(message("klarna", "Thanks for choosing Klarna", PLAN, at(20)))
    plan = started.plan

    assert (started.kind, started.amount, started.paid_on) == ("plan", 2000, date(2026, 11, 20))
    assert (started.merchant, started.reference) == ("Sample Shoes", "ABCD1234")
    assert plan is not None
    assert (plan.instalment, plan.currency, plan.next_due) == (2000, "GBP", date(2026, 12, 20))
    assert (plan.total_installments, plan.completed) == (3, 1)
    assert (plan.total_owed, plan.remaining) == (6000, 4000)


def test_a_longer_plan_counts_the_down_payment_and_a_windowed_strip_claims_nothing():
    started = receipts.parse(message("klarna", "Your payment plan", LONG_PLAN, at(18)))
    later = receipts.parse(message("klarna", "Upcoming scheduled payment", WINDOWED, at(21)))
    first, second = started.plan, later.plan
    assert first is not None
    assert second is not None

    assert (started.amount, first.total_installments) == (6500, 7)
    assert (first.completed, first.remaining) == (1, 43_200)
    assert (first.instalment, first.next_due) == (7200, date(2026, 12, 18))
    assert (later.kind, later.paid_on, later.amount) == ("upcoming", date(2026, 11, 25), 3000)
    assert (second.total_installments, second.completed, second.remaining) == (7, None, None)


def test_klarna_messages_that_are_not_receipts_are_ignored():
    moved = PLAN.replace("20 Dec20 Jan", "5 Jan31 Feb")
    code = receipts.parse(message("klarna", "123456 is your 6-digit code", PLAN))
    bare = receipts.parse(message("klarna", "Updates to your terms", "Hello"))
    odd = receipts.parse(message("klarna", "Thanks", PLAN.replace("ABCD1234", "no good")))
    received = receipts.parse(message("klarna", "1st payment received", RECEIVED))
    next_year = receipts.parse(message("klarna", "Upcoming payment", moved, at(28)))

    assert (code.kind, bare.kind, odd.kind) == ("ignored", "ignored", "ignored")
    assert (received.kind, received.amount, received.plan) == ("payment", 2000, None)
    assert next_year.paid_on == date(2027, 1, 5)


# --- the consent ---


def gmail_app(make_dashboards_app, db_url, fake):
    app = make_dashboards_app(
        db_url,
        gmail_client_id=G_ID,
        gmail_client_secret=G_KEY,
        dashboards_public_base_url=G_BASE,
    )
    app.state.collector_transport = httpx.MockTransport(fake)
    return app


async def test_connect_asks_google_for_the_read_only_scope_alone(db_url, make_dashboards_app):
    app = gmail_app(make_dashboards_app, db_url, FakeGoogle())
    async with running(app, AUTH) as http:
        response = await http.get(f"{BASE}/gmail/connect")
        status = (await http.get(f"{BASE}/receipts/status")).json()

    target = urlsplit(response.headers["location"])
    query = parse_qs(target.query)
    assert response.status_code == 303
    assert (target.netloc, target.path) == ("accounts.google.com", "/o/oauth2/v2/auth")
    assert query["scope"] == ["https://www.googleapis.com/auth/gmail.readonly"]
    assert query["redirect_uri"] == [G_REDIRECT]
    assert (query["access_type"], query["response_type"]) == (["offline"], ["code"])
    assert G_KEY not in response.headers["location"]
    assert (status["configured"], status["connected"]) == (True, False)
    assert status["senders"] == sorted([UBER, AMAZON, KLARNA])


async def test_the_callback_keeps_the_pair_once_and_never_shows_it(db_url, make_dashboards_app):
    fake = FakeGoogle()
    app = gmail_app(make_dashboards_app, db_url, fake)
    async with running(app, AUTH) as http:
        first = await http.get(f"{BASE}/gmail/connect")
        state = parse_qs(urlsplit(first.headers["location"]).query)["state"][0]
        back = {"code": "code-1", "state": state}
        done = await http.get(f"{BASE}/gmail/callback", params=back)
        again = await http.get(f"{BASE}/gmail/callback", params=back)
        status = await http.get(f"{BASE}/receipts/status")
        kept = await scalar(db_url, "SELECT refresh_token FROM finance.gmail_token")

    assert done.status_code == 303
    assert done.headers["location"] == "/dashboards/personal/money?gmail=connected"
    assert done.headers["referrer-policy"] == "no-referrer"
    assert again.headers["location"].endswith("gmail=invalid_state")
    assert kept == REFRESH
    assert status.json()["connected"] is True
    assert REFRESH not in status.text
    assert ACCESS not in status.text


async def test_a_denied_or_failed_consent_keeps_nothing(db_url, make_dashboards_app):
    app = gmail_app(make_dashboards_app, db_url, FakeGoogle())

    async def state_of(http) -> str:
        response = await http.get(f"{BASE}/gmail/connect")
        return parse_qs(urlsplit(response.headers["location"]).query)["state"][0]

    async with running(app, AUTH) as http:
        refused = {"error": "access_denied", "state": await state_of(http)}
        wrong = {"code": "wrong", "state": await state_of(http)}
        denied = await http.get(f"{BASE}/gmail/callback", params=refused)
        failed = await http.get(f"{BASE}/gmail/callback", params=wrong)
        rows = await scalar(db_url, "SELECT count(*) FROM finance.gmail_token")

    assert denied.headers["location"].endswith("gmail=denied")
    assert failed.headers["location"].endswith("gmail=failed")
    assert rows == 0


async def test_without_the_client_the_feature_is_off(db_url, make_dashboards_app):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as http:
        connect = await http.get(f"{BASE}/gmail/connect")
        callback = await http.get(f"{BASE}/gmail/callback", params={"code": "c", "state": "s"})
        status = await http.get(f"{BASE}/receipts/status")
        listed = await http.get(f"{BASE}/receipts")

    assert (connect.status_code, callback.status_code) == (503, 503)
    assert connect.json()["error"] == "gmail_not_configured"
    assert status.json()["configured"] is False
    assert listed.json() == {"receipts": []}


# --- reading, matching, the reads ---


async def test_receipts_are_read_matched_and_shown(db_url, make_dashboards_app):
    fake = FakeGoogle(inbox())
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as http, Client(app.state.mcp) as mcp:
        await seed(app)
        counts = await collect(app, fake)
        again = await collect(app, fake)
        listed = (await http.get(f"{BASE}/receipts")).json()["receipts"]
        loose = (await http.get(f"{BASE}/receipts", params={"unmatched": "true"})).json()
        plans = (await http.get(f"{BASE}/receipts/plans")).json()["plans"]
        upcoming = await http.get(f"{BASE}/upcoming", params={"days": 30})
        lines = (await http.get(f"{BASE}/transactions", params={"limit": 50})).json()
        tool = await mcp.call_tool("finance_receipts", {"limit": 5, "unmatched_only": True})
        plan_tool = await mcp.call_tool("finance_payment_plans", {})
        kinds = await scalar(
            db_url, "SELECT string_agg(kind, ',' ORDER BY message_id) FROM finance.receipt"
        )

    by_id = {row["id"]: row["category"] for row in lines["transactions"]}
    matched = {row["merchant"]: row["transaction_id"] for row in listed}
    wanted = [gmail.build_query(date(2026, 8, 24)), gmail.build_query(date(2026, 11, 20))]
    assert fake.queries == wanted  # the allow-list on every listing, then two days of overlap
    assert counts == {"calls": 9, "stored": 7, "matched": 3}
    assert again == {"calls": 2, "stored": 0, "matched": 0}  # only the foreign message is re-read
    assert kinds == "trip,plan,eats,order,upcoming,ignored,ignored"
    assert [row["kind"] for row in listed] == ["upcoming", "order", "eats", "plan", "trip"]
    assert matched["Uber"] == str(uuid.UUID(int=2001))  # by the original amount of a foreign line
    assert matched["Uber Eats"] == str(uuid.UUID(int=2002))  # of two equal lines, the named one
    assert matched["Amazon"] is None  # two equal lines, neither named: nothing is guessed
    assert matched["Sample Gadgets"] == str(uuid.UUID(int=2006))
    assert matched["Sample Shoes"] is None  # a declined line is never a match
    assert by_id[str(uuid.UUID(int=2001))] == "transport"
    assert by_id[str(uuid.UUID(int=2002))] == "eating_out"
    assert by_id[str(uuid.UUID(int=2006))] == "other"
    assert [row["merchant"] for row in loose["receipts"]] == ["Amazon", "Sample Shoes"]
    assert listed[1]["items"] == ["Sample Desk Lamp...", "+2 more"]
    assert [(row["name"], row["amount"], row["remaining_balance"]) for row in plans] == [
        ("Klarna: Sample Gadgets", 1000, 2000),
        ("Klarna: Sample Shoes", 2000, 4000),
    ]
    assert upcoming.status_code == 200
    assert "Klarna: Sample Shoes" in upcoming.text
    assert "Sample Shoes" in tool.content[0].text
    # The upcoming read rolled the plan whose instalment the bank line paid on to its next month.
    after = json.loads(plan_tool.content[0].text)["plans"]
    assert [row["reference"] for row in after] == ["ABCD1234", "GADG5555"]


async def test_the_owners_category_wins_over_a_receipt(db_url, make_dashboards_app):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as http:
        await seed(app)
        await collect(app, FakeGoogle(inbox()))
        target = uuid.UUID(int=2002)
        await http.patch(f"{BASE}/transactions/{target}", json={"category": "groceries"})
        lines = (await http.get(f"{BASE}/transactions", params={"limit": 50})).json()

    by_id = {row["id"]: row["category"] for row in lines["transactions"]}
    assert by_id[str(target)] == "groceries"


async def test_a_backlog_is_read_in_batches_and_pages(db_url, make_dashboards_app, monkeypatch):
    monkeypatch.setattr(receipts, "BATCH", 2)
    fake = FakeGoogle(inbox()[:5], page=2)
    collector = ReceiptsCollector(secret(G_ID), secret(G_KEY))
    app = make_dashboards_app(db_url)
    async with running(app, AUTH):
        await seed(app)
        first = await collect(app, fake, collector)
        reached = await scalar(db_url, "SELECT synced_until FROM finance.gmail_token")
        second = await collect(app, fake, collector)
        third = await collect(app, fake, collector)
        idle = await collect(app, fake, collector)
        done = await scalar(db_url, "SELECT synced_until FROM finance.gmail_token")
        later = await collect(app, fake, collector, NOW + timedelta(minutes=31))

    assert (first["stored"], second["stored"], third["stored"]) == (2, 2, 1)
    assert fake.reads == ["m01", "m02", "m03", "m04", "m05"]  # oldest first, each once
    assert reached is None
    assert idle == {"calls": 0}
    assert done == NOW
    assert later["stored"] == 0
    assert fake.queries[-1] == gmail.build_query(date(2026, 11, 20))  # two days of overlap


async def test_no_consent_means_no_call(db_url, make_dashboards_app):
    fake = FakeGoogle(inbox())
    app = make_dashboards_app(db_url)
    async with running(app, AUTH):
        await seed(app, consent=False)
        counts = await collect(app, fake)

    assert counts == {"calls": 0}
    assert (fake.queries, fake.refreshes) == ([], 0)


async def test_an_expired_access_token_is_refreshed(db_url, make_dashboards_app):
    fake = FakeGoogle(inbox()[:1])
    app = make_dashboards_app(db_url)
    async with running(app, AUTH):
        await seed(app, expires=NOW - timedelta(minutes=1))
        counts = await collect(app, fake)

    assert fake.refreshes == 1
    assert counts["stored"] == 1


async def test_a_refused_refresh_ends_the_consent_until_the_owner_connects_again(
    db_url, make_dashboards_app
):
    fake = FakeGoogle(inbox())
    fake.refresh_status = 400
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as http:
        await seed(app, expires=NOW - timedelta(minutes=1))
        with pytest.raises(UpstreamError):
            await collect(app, fake)
        status = (await http.get(f"{BASE}/receipts/status")).json()
        quiet = await collect(app, fake)

    assert (status["connected"], status["needs_reconsent"]) == (False, True)
    assert status["last_error"] == "auth"
    assert quiet == {"calls": 0}
    assert (fake.queries, fake.refreshes) == ([], 1)


async def test_a_failing_upstream_changes_nothing_and_is_noted(db_url, make_dashboards_app):
    fake = FakeGoogle(inbox())
    fake.refresh_status = 500
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as http:
        await seed(app, expires=NOW - timedelta(minutes=1))
        with pytest.raises(UpstreamError):
            await collect(app, fake)
        status = (await http.get(f"{BASE}/receipts/status")).json()
        rows = await scalar(db_url, "SELECT count(*) FROM finance.receipt")

    assert (status["connected"], status["needs_reconsent"]) == (True, False)
    assert status["last_error"] == "http_5xx"
    assert rows == 0


@pytest.mark.parametrize(
    "answer",
    [
        [],
        {"messages": [{"id": "bad id"}]},
        {"messages": ["m01"]},
    ],
)
async def test_an_unreadable_listing_is_an_error(answer):
    transport = httpx.MockTransport(lambda request: json_response(answer))
    async with httpx.AsyncClient(transport=transport) as client:
        with pytest.raises(UpstreamError):
            await gmail.list_ids(client, ACCESS, date(2026, 11, 1))


async def test_an_endless_listing_and_a_bad_id_are_refused():
    endless = {"messages": [{"id": "m01"}], "nextPageToken": "more"}
    transport = httpx.MockTransport(lambda request: json_response(endless))
    async with httpx.AsyncClient(transport=transport) as client:
        with pytest.raises(UpstreamError):
            await gmail.list_ids(client, ACCESS, date(2026, 11, 1))
        with pytest.raises(UpstreamError):
            await gmail.read_message(client, ACCESS, "../other")


@pytest.mark.parametrize(
    "answer",
    [
        [],
        {"access_token": "", "expires_in": 3599},
        {"access_token": ACCESS, "refresh_token": 5, "expires_in": 3599},
        {"access_token": ACCESS, "expires_in": 3599},
        {"access_token": ACCESS, "refresh_token": REFRESH, "expires_in": 5},
    ],
)
async def test_an_unusable_token_answer_is_refused(answer, db_url, make_dashboards_app):
    transport = httpx.MockTransport(lambda request: json_response(answer))
    app = make_dashboards_app(db_url)
    async with running(app, AUTH), httpx.AsyncClient(transport=transport) as client:
        with pytest.raises(UpstreamError):
            await gmail.exchange_code(
                client,
                app.state.dashboards.sessions,
                secret(G_ID),
                secret(G_KEY),
                G_REDIRECT,
                "code-1",
                NOW,
            )
