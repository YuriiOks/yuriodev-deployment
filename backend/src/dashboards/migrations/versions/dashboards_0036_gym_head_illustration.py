"""Gym: a head picture may be a cut-out, and there is a slot for the back of the head.

`gym.profile_photo` gains `width` and `height` (the picture's size in pixels as the browser
re-encoded it, so a cut-out can be laid out by its own aspect) and `cutout` (a picture with
transparency that replaces the drawn head instead of being clipped to it; the browser decides it
from the pixels, the server only refuses a cut-out in a JPEG, which cannot be transparent). The
slot CHECK now also allows `back`; `front` and `side` are as before.

Revision ID: dashboards_0036
Revises: dashboards_0035
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "dashboards_0036"
down_revision: str | Sequence[str] | None = "dashboards_0035"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "profile_photo",
        sa.Column("width", sa.SmallInteger(), server_default="1", nullable=False),
        schema="gym",
    )
    op.add_column(
        "profile_photo",
        sa.Column("height", sa.SmallInteger(), server_default="1", nullable=False),
        schema="gym",
    )
    op.add_column(
        "profile_photo",
        sa.Column("cutout", sa.Boolean(), server_default=sa.false(), nullable=False),
        schema="gym",
    )
    op.drop_constraint("ck_profile_photo_slot", "profile_photo", type_="check", schema="gym")
    op.create_check_constraint(
        "ck_profile_photo_slot",
        "profile_photo",
        "slot IN ('front', 'back', 'side')",
        schema="gym",
    )
    op.create_check_constraint(
        "ck_profile_photo_dims",
        "profile_photo",
        "width BETWEEN 1 AND 4096 AND height BETWEEN 1 AND 4096",
        schema="gym",
    )
    op.create_check_constraint(
        "ck_profile_photo_cutout",
        "profile_photo",
        "NOT cutout OR content_type IN ('image/png', 'image/webp')",
        schema="gym",
    )


def downgrade() -> None:
    op.execute("DELETE FROM gym.profile_photo WHERE slot = 'back'")
    op.drop_constraint("ck_profile_photo_cutout", "profile_photo", type_="check", schema="gym")
    op.drop_constraint("ck_profile_photo_dims", "profile_photo", type_="check", schema="gym")
    op.drop_constraint("ck_profile_photo_slot", "profile_photo", type_="check", schema="gym")
    op.create_check_constraint(
        "ck_profile_photo_slot", "profile_photo", "slot IN ('front', 'side')", schema="gym"
    )
    op.drop_column("profile_photo", "cutout", schema="gym")
    op.drop_column("profile_photo", "height", schema="gym")
    op.drop_column("profile_photo", "width", schema="gym")
