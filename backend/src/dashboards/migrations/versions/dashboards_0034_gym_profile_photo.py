"""Gym: the owner's photo for the figure's head, kept in the database.

`gym.profile_photo` holds at most one picture per slot (`front` is drawn on the 2D figure, `side`
is kept for a later 3D projection): the bytes as the browser re-encoded them (JPEG, PNG or WebP,
at most 1,000,000 bytes by CHECK), the content type, and the placement the owner chose for the
front slot as integers (`offset_x` and `offset_y` in thousandths of the head's width and height,
`scale` in thousandths: 1000 is the photo just covering the head).

Revision ID: dashboards_0034
Revises: dashboards_0033
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "dashboards_0034"
down_revision: str | Sequence[str] | None = "dashboards_0033"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "profile_photo",
        sa.Column("slot", sa.String(5), nullable=False),
        sa.Column("content_type", sa.String(10), nullable=False),
        sa.Column("data", sa.LargeBinary(), nullable=False),
        sa.Column("offset_x", sa.SmallInteger(), server_default="0", nullable=False),
        sa.Column("offset_y", sa.SmallInteger(), server_default="0", nullable=False),
        sa.Column("scale", sa.SmallInteger(), server_default="1000", nullable=False),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.PrimaryKeyConstraint("slot"),
        sa.CheckConstraint("slot IN ('front', 'side')", name="ck_profile_photo_slot"),
        sa.CheckConstraint(
            "content_type IN ('image/jpeg', 'image/png', 'image/webp')",
            name="ck_profile_photo_type",
        ),
        sa.CheckConstraint(
            "octet_length(data) BETWEEN 1 AND 1000000", name="ck_profile_photo_size"
        ),
        sa.CheckConstraint(
            "offset_x BETWEEN -1000 AND 1000 AND offset_y BETWEEN -1000 AND 1000",
            name="ck_profile_photo_offset",
        ),
        sa.CheckConstraint("scale BETWEEN 1000 AND 5000", name="ck_profile_photo_scale"),
        schema="gym",
    )


def downgrade() -> None:
    op.drop_table("profile_photo", schema="gym")
