"""E-mail receipts under /api/dashboards/v1/finance: the Gmail consent (read-only scope) and the
reads of what was parsed. Behind the same gate as the rest of the dashboards API.

The consent follows Monzo's: `connect` sends the owner to Google with a single-use `state` (the
same table and rules), `callback` checks it, exchanges the code and always answers a 303 back to
the Money page with `?gmail=connected|denied|invalid_state|failed`. Never a code, token or secret
in a URL we build, a log line or an error.
"""

import logging
from typing import Annotated

from fastapi import APIRouter, Query, Request
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, ConfigDict, SecretStr

from src.core.config import Settings
from src.core.errors import AppError
from src.core.http import UpstreamError
from src.dashboards.finance import gmail, monzo_auth, receipts
from src.dashboards.finance.receipts import PlanOut, ReceiptOut, StatusOut
from src.dashboards.runtime import unavailable
from src.dashboards.service import guarded
from src.routes.dashboards import ClockDep, SessionDep, SettingsDep
from src.routes.finance import DASHBOARDS_PAGE, sessions_of

logger = logging.getLogger("yuriodev.finance")
router = APIRouter(prefix="/api/dashboards/v1/finance", tags=["finance"])


class ReceiptsOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    receipts: list[ReceiptOut]


class PlansOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    plans: list[PlanOut]


def gmail_setup(settings: Settings) -> tuple[SecretStr, SecretStr, str]:
    """The client id, the client secret and the redirect URI, or 503 when it is not set up."""
    client_id, secret = settings.gmail_client_id, settings.gmail_client_secret
    redirect = settings.gmail_redirect_uri
    if not settings.gmail_enabled or client_id is None or secret is None or redirect is None:
        raise AppError(503, "gmail_not_configured", "Receipt reading is not set up")
    return client_id, secret, redirect


def gmail_done(status: str) -> RedirectResponse:
    logger.info("gmail consent", extra={"event": "finance.gmail_consent", "status": status})
    return RedirectResponse(
        f"{DASHBOARDS_PAGE}?gmail={status}",
        status_code=303,
        headers={"Referrer-Policy": "no-referrer"},
    )


@router.get("/gmail/connect")
async def gmail_connect(
    request: Request, settings: SettingsDep, clock: ClockDep
) -> RedirectResponse:
    """Send the owner to Google to allow read-only access. The `state` is single use."""
    client_id, _, redirect = gmail_setup(settings)
    state = await guarded(monzo_auth.issue_state)(sessions_of(request), clock())
    return RedirectResponse(gmail.consent_url(client_id, redirect, state), status_code=303)


@router.get("/gmail/callback")
async def gmail_callback(
    request: Request,
    settings: SettingsDep,
    clock: ClockDep,
    code: Annotated[str | None, Query(max_length=2048)] = None,
    state: Annotated[str | None, Query(max_length=256)] = None,
    error: Annotated[str | None, Query(max_length=256)] = None,
) -> RedirectResponse:
    """Google's redirect back: check the state, exchange the code, keep the pair, go back."""
    client_id, secret, redirect = gmail_setup(settings)
    sessions = sessions_of(request)
    now = clock()
    if not await guarded(monzo_auth.consume_state)(sessions, state, now):
        return gmail_done("invalid_state")
    if error or not code:
        return gmail_done("denied")
    client = request.app.state.finance_http
    if client is None:
        raise unavailable()
    try:
        await gmail.exchange_code(client, sessions, client_id, secret, redirect, code, now)
    except UpstreamError as exc:
        logger.warning(
            "gmail code exchange failed",
            extra={"event": "finance.gmail_exchange_failed", "kind": exc.kind},
        )
        return gmail_done("failed")
    return gmail_done("connected")


@router.get("/receipts/status")
async def receipts_status(session: SessionDep, settings: SettingsDep) -> StatusOut:
    """Whether receipt reading is set up and connected, and which senders are ever read."""
    return await receipts.status(session, settings.gmail_enabled)


@router.get("/receipts")
async def receipts_list(
    session: SessionDep,
    limit: Annotated[int, Query(ge=1, le=200)] = 100,
    unmatched: bool = False,
) -> ReceiptsOut:
    """Parsed receipts, newest first; `unmatched=true` keeps those with no bank line yet."""
    return ReceiptsOut(receipts=await receipts.list_receipts(session, limit, unmatched))


@router.get("/receipts/plans")
async def receipts_plans(session: SessionDep) -> PlansOut:
    """The active Klarna plans (each is also a recurring payment with the same id)."""
    return PlansOut(plans=await receipts.list_plans(session))
