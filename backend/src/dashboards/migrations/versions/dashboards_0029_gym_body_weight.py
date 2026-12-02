"""Gym: a body-weight log and the weight of a bar or lever.

`gym.body_metric` keeps the owner's body weight, one row per day, in integer grams (the latest
weight on or before a workout day is the load of a bodyweight exercise's weightless sets).
`gym.exercise.bar_g` is the bar's or lever's own weight in grams, added once to a per-side load.

Revision ID: dashboards_0029
Revises: dashboards_0028
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "dashboards_0029"
down_revision: str | Sequence[str] | None = "dashboards_0028"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("exercise", sa.Column("bar_g", sa.Integer(), nullable=True), schema="gym")
    op.create_check_constraint(
        "ck_exercise_bar", "exercise", "bar_g >= 0 AND bar_g <= 100000", schema="gym"
    )
    op.create_table(
        "body_metric",
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("weight_g", sa.Integer(), nullable=False),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.PrimaryKeyConstraint("day"),
        sa.CheckConstraint("weight_g BETWEEN 20000 AND 500000", name="ck_body_metric_weight"),
        schema="gym",
    )
