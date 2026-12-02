"""Gym: kinds of workout (strength, stretch, cardio) and the owner's profile.

`workout.kind` (default `strength`) and `workout.duration_min` let a stretch or cardio session be
logged with no exercises. `gym.profile` is a single-row table (the CHECK `id = 1`): height, a short
goal, the weekly plan as three small integers and free-text limitations (treated like notes).

Revision ID: dashboards_0030
Revises: dashboards_0029
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "dashboards_0030"
down_revision: str | Sequence[str] | None = "dashboards_0029"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "workout",
        sa.Column("kind", sa.String(8), server_default="strength", nullable=False),
        schema="gym",
    )
    op.add_column(
        "workout", sa.Column("duration_min", sa.SmallInteger(), nullable=True), schema="gym"
    )
    op.create_check_constraint(
        "ck_workout_kind", "workout", "kind IN ('strength', 'stretch', 'cardio')", schema="gym"
    )
    op.create_check_constraint(
        "ck_workout_duration", "workout", "duration_min BETWEEN 1 AND 1440", schema="gym"
    )
    op.create_table(
        "profile",
        sa.Column("id", sa.SmallInteger(), nullable=False),
        sa.Column("height_mm", sa.Integer(), nullable=True),
        sa.Column("goal", sa.String(200), nullable=True),
        sa.Column("plan_strength", sa.SmallInteger(), server_default="0", nullable=False),
        sa.Column("plan_stretch", sa.SmallInteger(), server_default="0", nullable=False),
        sa.Column("plan_cardio", sa.SmallInteger(), server_default="0", nullable=False),
        sa.Column("limitations", sa.String(1000), nullable=True),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.CheckConstraint("id = 1", name="ck_profile_single"),
        sa.CheckConstraint("height_mm BETWEEN 500 AND 2500", name="ck_profile_height"),
        sa.CheckConstraint(
            "plan_strength BETWEEN 0 AND 14 AND plan_stretch BETWEEN 0 AND 14 "
            "AND plan_cardio BETWEEN 0 AND 14",
            name="ck_profile_plan",
        ),
        schema="gym",
    )
