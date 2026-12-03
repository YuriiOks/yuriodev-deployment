"""Gym: tape measurements.

`gym.body_measurement` keeps one row a day (the day is the key; a second put of the day replaces
it) with thirteen optional tape sizes in whole millimetres, each with a range check. The names
and the range repeat `gym/composition_fields.py` by hand.

Revision ID: dashboards_0041
Revises: dashboards_0040
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "dashboards_0041"
down_revision: str | Sequence[str] | None = "dashboards_0040"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

LOW, HIGH = 100, 3000
FIELDS = [
    "neck_mm",
    "shoulders_mm",
    "chest_mm",
    "waist_mm",
    "hips_mm",
    "left_arm_mm",
    "right_arm_mm",
    "left_forearm_mm",
    "right_forearm_mm",
    "left_thigh_mm",
    "right_thigh_mm",
    "left_calf_mm",
    "right_calf_mm",
]


def upgrade() -> None:
    op.create_table(
        "body_measurement",
        sa.Column("day", sa.Date(), nullable=False),
        *[sa.Column(name, sa.Integer(), nullable=True) for name in FIELDS],
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.PrimaryKeyConstraint("day"),
        *[
            sa.CheckConstraint(
                f"{name} BETWEEN {LOW} AND {HIGH}", name=f"ck_body_measurement_{name}"
            )
            for name in FIELDS
        ],
        schema="gym",
    )


def downgrade() -> None:
    op.drop_table("body_measurement", schema="gym")
