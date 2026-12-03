"""Gym: body-composition measurements from a bioimpedance scale.

`gym.body_composition` keeps every measurement, keyed by the instant it was taken (`measured_at`,
so several a day are kept; a put of the same instant replaces it). `day` is that instant's date in
the owner's zone and `source` is manual, upload or import. Every figure is an optional integer: masses in grams, shares in per-mille, the
skeletal muscle index and the waist-to-hip ratio in hundredths, the rest as counts, each with a
range check. The ranges repeat `gym/composition_fields.py` by hand.

Revision ID: dashboards_0040
Revises: dashboards_0039
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "dashboards_0040"
down_revision: str | Sequence[str] | None = "dashboards_0039"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SEGMENTS = ("left_arm", "right_arm", "trunk", "left_leg", "right_leg")
FIGURES: list[tuple[str, int, int]] = [
    ("weight_g", 20_000, 500_000),
    ("fat_mass_g", 0, 300_000),
    ("fat_pm", 0, 1000),
    ("skeletal_muscle_g", 0, 200_000),
    ("muscle_g", 0, 300_000),
    ("fat_free_g", 0, 450_000),
    ("water_g", 0, 300_000),
    ("protein_g", 0, 100_000),
    ("bone_g", 0, 20_000),
    ("visceral_fat", 0, 100),
    ("bmr_kcal", 300, 10_000),
    ("subcutaneous_fat_pm", 0, 1000),
    ("smi_x100", 0, 3000),
    ("metabolic_age", 1, 120),
    ("whr_x100", 30, 200),
    ("score", 0, 100),
]
for _segment in SEGMENTS:
    FIGURES.append((f"{_segment}_fat_g", 0, 100_000))
    FIGURES.append((f"{_segment}_muscle_g", 0, 200_000))


def upgrade() -> None:
    op.create_table(
        "body_composition",
        sa.Column("measured_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("source", sa.String(10), server_default="manual", nullable=False),
        *[sa.Column(name, sa.Integer(), nullable=True) for name, _, _ in FIGURES],
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.PrimaryKeyConstraint("measured_at"),
        sa.CheckConstraint(
            "source IN ('manual', 'upload', 'import')", name="ck_body_composition_source"
        ),
        *[
            sa.CheckConstraint(
                f"{name} BETWEEN {low} AND {high}", name=f"ck_body_composition_{name}"
            )
            for name, low, high in FIGURES
        ],
        schema="gym",
    )
    op.create_index(
        "ix_body_composition_day", "body_composition", ["day", "measured_at"], schema="gym"
    )


def downgrade() -> None:
    op.drop_table("body_composition", schema="gym")
