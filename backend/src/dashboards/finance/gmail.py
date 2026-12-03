"""Gmail, read-only, for receipt e-mails of a fixed list of senders.

What this module guarantees:

- One scope, `gmail.readonly`. Only GET against `gmail.googleapis.com` (plus the token POST to
  `oauth2.googleapis.com`); there is no call that could send, change or delete mail.
- Every listing carries the sender allow-list (`build_query`, `SENDERS`): the code never lists or
  fetches other mail, and a fetched message whose `From` is not on the list is dropped unread
  (`read_message`). `tests/test_finance_receipts.py` pins both.
- The consent `state` is single use and short lived (the same table and rules as Monzo's). The
  refresh token lives in `finance.gmail_token`, is never selected by the API, never logged and
  never part of an error: errors are `UpstreamError` kinds only.
- Nothing of a message is kept here: the caller stores parsed fields and the message id.
"""

import base64
import binascii
import logging
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from email.utils import parseaddr
from html.parser import HTMLParser
from typing import Any
from urllib.parse import urlencode

import httpx
from pydantic import SecretStr
from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from src.core.http import UpstreamError, get_json_capped, post_form_capped
from src.dashboards.finance.models import GmailToken
from src.dashboards.finance.parsing import bad, whole

logger = logging.getLogger("yuriodev.finance")

AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
EXCHANGE_URL = "https://oauth2.googleapis.com/token"
API = "https://gmail.googleapis.com/gmail/v1/users/me/messages"
SCOPE = "https://www.googleapis.com/auth/gmail.readonly"
# The only senders ever asked for: sender address -> receipt source.
SENDERS = {
    "noreply@uber.com": "uber",
    "auto-confirm@amazon.co.uk": "amazon",
    "noreply-uk@klarna.co.uk": "klarna",
}
REFRESH_MARGIN = timedelta(minutes=2)
MAX_TOKEN = 4096
MAX_MESSAGE = 4 * 1024 * 1024
MAX_TEXT = 200_000
PAGE = 100
REFUSED = (400, 401, 403)


@dataclass(frozen=True)
class Message:
    """One allowed message, decoded: held in memory only while it is parsed."""

    id: str
    source: str
    subject: str
    received_at: datetime
    text: str


def consent_url(client_id: SecretStr, redirect_uri: str, state: str) -> str:
    query = urlencode(
        {
            "client_id": client_id.get_secret_value(),
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "scope": SCOPE,
            "access_type": "offline",
            "prompt": "consent",
            "state": state,
        }
    )
    return f"{AUTH_URL}?{query}"


def build_query(since: date) -> str:
    """The Gmail search of a listing: always the sender allow-list, then the first day wanted."""
    senders = " ".join(f"from:{address}" for address in SENDERS)
    return f"{{{senders}}} after:{since.year}/{since.month:02d}/{since.day:02d}"


def _token_answer(body: object, *, need_refresh: bool) -> tuple[str, str | None, int]:
    if not isinstance(body, dict):
        raise bad()
    access, refresh = body.get("access_token"), body.get("refresh_token")
    if not isinstance(access, str) or not 0 < len(access) <= MAX_TOKEN:
        raise bad()
    if refresh is not None and (not isinstance(refresh, str) or len(refresh) > MAX_TOKEN):
        raise bad()
    if need_refresh and not refresh:
        raise bad()
    expires_in = whole(body.get("expires_in"))
    if not 60 <= expires_in <= 86_400:
        raise bad()
    return access, refresh or None, expires_in


async def exchange_code(
    client: httpx.AsyncClient,
    sessions: async_sessionmaker[AsyncSession],
    client_id: SecretStr,
    client_secret: SecretStr,
    redirect_uri: str,
    code: str,
    now: datetime,
) -> None:
    """Swap the consent code for the token pair and keep it (a new consent replaces the old)."""
    form = {
        "grant_type": "authorization_code",
        "client_id": client_id.get_secret_value(),
        "client_secret": client_secret.get_secret_value(),
        "redirect_uri": redirect_uri,
        "code": code,
    }
    body, _ = await post_form_capped(client, EXCHANGE_URL, headers={}, form=form)
    access, refresh, expires_in = _token_answer(body, need_refresh=True)
    values = {
        "access_token": access,
        "refresh_token": refresh,
        "expires_at": now + timedelta(seconds=expires_in),
        "revoked_at": None,
        "last_error": None,
        "updated_at": now,
    }
    async with sessions() as session, session.begin():
        await session.execute(
            insert(GmailToken)
            .values(id=1, **values)
            .on_conflict_do_update(index_elements=[GmailToken.id], set_=values)
        )


async def usable_token(
    client: httpx.AsyncClient,
    sessions: async_sessionmaker[AsyncSession],
    client_id: SecretStr,
    client_secret: SecretStr,
    now: datetime,
) -> str | None:
    """An access token good for a while, or None without a consent. A refused refresh revokes the
    consent and raises `UpstreamError("auth")`; any other failure leaves the row as it was."""
    async with sessions() as session, session.begin():
        row = (await session.execute(select(GmailToken).with_for_update())).scalar_one_or_none()
        if row is None or row.revoked_at is not None:
            return None
        if row.access_token and row.expires_at - now > REFRESH_MARGIN:
            return row.access_token
        form = {
            "grant_type": "refresh_token",
            "client_id": client_id.get_secret_value(),
            "client_secret": client_secret.get_secret_value(),
            "refresh_token": row.refresh_token,
        }
        try:
            body, _ = await post_form_capped(client, EXCHANGE_URL, headers={}, form=form)
            access, _, expires_in = _token_answer(body, need_refresh=False)
        except UpstreamError as exc:
            if exc.status not in REFUSED:
                raise
            row.revoked_at = now
            row.access_token = None
            row.last_error = "auth"
        else:
            row.access_token = access
            row.expires_at = now + timedelta(seconds=expires_in)
            row.updated_at = now
            return access
    logger.warning("gmail consent refused", extra={"event": "finance.gmail_refused"})
    raise UpstreamError("auth", 401)


async def note_sync(
    sessions: async_sessionmaker[AsyncSession],
    now: datetime,
    *,
    error: str | None = None,
    synced_until: datetime | None = None,
) -> None:
    values: dict[str, Any] = {"last_error": error}
    if error is None:
        values["last_ok_at"] = now
    if synced_until is not None:
        values["synced_until"] = synced_until
    async with sessions() as session, session.begin():
        await session.execute(update(GmailToken).values(**values))


async def list_ids(client: httpx.AsyncClient, token: str, since: date) -> list[str]:
    """The ids of every allowed message since `since`, whole or an error (at most ten pages)."""
    found: list[str] = []
    page: str | None = None
    for _ in range(10):
        params: dict[str, str | int] = {"q": build_query(since), "maxResults": PAGE}
        if page:
            params["pageToken"] = page
        body, _ = await get_json_capped(
            client, API, headers={"Authorization": f"Bearer {token}"}, params=params
        )
        if not isinstance(body, dict):
            raise bad()
        for item in body.get("messages") or []:
            ident = item.get("id") if isinstance(item, dict) else None
            if not isinstance(ident, str) or not ident.isalnum() or len(ident) > 64:
                raise bad()
            found.append(ident)
        page = body.get("nextPageToken")
        if not isinstance(page, str) or not page:
            return found
    raise UpstreamError("incomplete")


async def read_message(client: httpx.AsyncClient, token: str, ident: str) -> Message | None:
    """One message decoded, or None when its sender is not on the allow-list."""
    if not ident.isalnum() or len(ident) > 64:
        raise UpstreamError("bad_request")
    body, _ = await get_json_capped(
        client,
        f"{API}/{ident}",
        headers={"Authorization": f"Bearer {token}"},
        params={"format": "full"},
        max_bytes=MAX_MESSAGE,
    )
    return decode_message(ident, body)


def decode_message(ident: str, body: object) -> Message | None:
    if not isinstance(body, dict) or not isinstance(body.get("payload"), dict):
        raise bad()
    payload: dict[str, Any] = body["payload"]
    headers = {
        str(item.get("name", "")).lower(): str(item.get("value", ""))
        for item in payload.get("headers") or []
        if isinstance(item, dict)
    }
    source = SENDERS.get(parseaddr(headers.get("from", ""))[1].lower())
    if source is None:
        return None
    millis = body.get("internalDate")
    if not isinstance(millis, str) or not millis.isdigit():
        raise bad()
    received = datetime.fromtimestamp(int(millis) / 1000, tz=UTC)
    plain, html = _bodies(payload, 0)
    text = plain if plain.strip() else html_text(html)
    return Message(ident, source, headers.get("subject", "")[:300], received, text[:MAX_TEXT])


def _bodies(part: dict[str, Any], depth: int) -> tuple[str, str]:
    """The text/plain and text/html bodies of a MIME tree, each joined in order."""
    plain, html = "", ""
    kind = part.get("mimeType")
    data = part.get("body", {}).get("data") if isinstance(part.get("body"), dict) else None
    if isinstance(data, str) and kind in ("text/plain", "text/html"):
        try:
            raw = base64.urlsafe_b64decode(data + "=" * (-len(data) % 4))
        except binascii.Error, ValueError:
            raw = b""
        decoded = raw.decode("utf-8", "replace")
        if kind == "text/plain":
            plain = decoded
        else:
            html = decoded
    if depth < 8:
        for child in part.get("parts") or []:
            if isinstance(child, dict):
                more_plain, more_html = _bodies(child, depth + 1)
                plain, html = plain + more_plain, html + more_html
    return plain, html


class _Text(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self._skip = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in ("script", "style", "head"):
            self._skip += 1

    def handle_endtag(self, tag: str) -> None:
        if tag in ("script", "style", "head") and self._skip:
            self._skip -= 1

    def handle_data(self, data: str) -> None:
        if not self._skip and data.strip():
            self.parts.append(data.strip())


def html_text(html: str) -> str:
    """The visible text of an HTML body, one text node per line."""
    parser = _Text()
    parser.feed(html)
    parser.close()
    return "\n".join(parser.parts)
