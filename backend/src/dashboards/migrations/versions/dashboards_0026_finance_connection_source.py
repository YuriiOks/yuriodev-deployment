"""Finance: say which connector a connection is read through.

`connection.source` is null for a bank's own API or a manual bank, and `lunchflow` for a bank read
through the Lunch Flow aggregator (refreshed about once a day, consent renewed every 90 days), so a
page can say so and does not call a connection that is a day old stale.

Revision ID: dashboards_0026
Revises: dashboards_0025
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "dashboards_0026"
down_revision: str | Sequence[str] | None = "dashboards_0025"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "connection", sa.Column("source", sa.String(24), nullable=True), schema="finance"
    )
