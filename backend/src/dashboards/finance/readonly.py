"""The only way the token-based bank providers (Starling, Wise, Lunch Flow) reach their bank.

- The host is one of `BANK_HOSTS`, fixed in code: a path can never change it, and the scheme is
  always https. Redirects are not followed by the shared client (`core.http`).
- Only GET. There is no method argument and no body: this module imports `get_json_capped` and
  nothing that can send anything else, and `tests/test_finance_readonly.py` checks both that and
  what a provider puts on the wire.
- The path is built by the provider from ids it has already validated (`parsing.safe_id`, integers);
  anything in it that could leave the path (`//`, a query, a fragment, `..`, a backslash, a space)
  is refused here too, with an error that carries none of it.
"""

from collections.abc import Mapping
from decimal import Decimal
from typing import Any

import httpx

from src.core.http import MAX_BODY_BYTES, UpstreamError, get_json_capped

STARLING_HOST = "api.starlingbank.com"
WISE_HOST = "api.wise.com"
# lunchflow.app answers 308 to this host: the key is never sent through a redirect.
LUNCHFLOW_HOST = "www.lunchflow.app"
BANK_HOSTS = frozenset({STARLING_HOST, WISE_HOST, LUNCHFLOW_HOST})
_FORBIDDEN = ("//", "..", "?", "#", "\\", " ", "@", "%")


async def bank_get(
    client: httpx.AsyncClient,
    host: str,
    path: str,
    *,
    headers: Mapping[str, str],
    params: Mapping[str, str | int] | None = None,
    max_bytes: int = MAX_BODY_BYTES,
) -> Any:
    """GET `https://<host><path>` and return the parsed JSON body (or raise `UpstreamError`)."""
    if (
        host not in BANK_HOSTS
        or not path.startswith("/")
        or any(token in path for token in _FORBIDDEN)
    ):
        raise UpstreamError("bad_request")  # a bug, never input: no part of it is repeated
    body, _ = await get_json_capped(
        client,
        f"https://{host}{path}",
        headers=headers,
        params=params,
        parse_float=Decimal,
        max_bytes=max_bytes,
    )
    return body
