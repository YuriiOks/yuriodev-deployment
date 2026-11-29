"""An API collector taking over a bank the owner first entered by hand.

When a token-based provider (Starling, Wise) reads its accounts for the first time, a manual
connection of the same provider would otherwise show the bank twice and count its balances twice.
So, in the transaction that stores the accounts:

- the manual accounts are kept, archived (archived accounts are left out of every total, and their
  statements and balances stay readable), and moved under the API connection;
- the name and colours the owner gave the manual connection go to the API connection when that has
  none of its own;
- the manual connection, now empty, is deleted: the bank is one card, with the API's status.

Nothing the owner typed is deleted. A manual account is not editable afterwards (its connection is
not manual any more); it can be un-archived through the owner's own account patch if ever needed.
"""

import uuid
from datetime import datetime

from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from src.dashboards.finance.models import Account, Connection


async def take_over_manual(
    session: AsyncSession, provider: str, connection_id: uuid.UUID, now: datetime
) -> int:
    """Returns how many manual connections were taken over (usually 0)."""
    manual = (
        await session.scalars(
            select(Connection)
            .where(Connection.provider == provider, Connection.manual.is_(True))
            .order_by(Connection.created_at, Connection.id)
        )
    ).all()
    if not manual:
        return 0
    api = await session.get(Connection, connection_id)
    if api is None:
        return 0
    for link in manual:
        if api.display_name is None and api.brand_bg is None:
            api.display_name = link.display_name
            api.brand_bg, api.brand_fg = link.brand_bg, link.brand_fg
        await session.execute(
            update(Account)
            .where(Account.connection_id == link.id)
            .values(connection_id=connection_id, archived=True, updated_at=now)
        )
    await session.flush()
    await session.execute(delete(Connection).where(Connection.id.in_([m.id for m in manual])))
    return len(manual)
