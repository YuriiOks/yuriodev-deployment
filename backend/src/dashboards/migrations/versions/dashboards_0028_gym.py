"""The gym log: its own Postgres schema `gym` and a starter catalogue of exercises.

Tables: `exercise` (a slug id, equipment, `per_side`, archived), `exercise_muscle` (the muscles an
exercise works, primary or secondary), `workout` (a day), `entry` (one exercise inside a workout)
and `set` (weight in integer grams, an optional stack `level`, reps, warmup). The muscles are a
fixed set in code (`src/dashboards/gym/muscles.py`); the CHECK constraints repeat it. The catalogue
below is generic gym knowledge and may be edited by the owner afterwards.

Revision ID: dashboards_0028
Revises: dashboards_0027
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "dashboards_0028"
down_revision: str | Sequence[str] | None = "dashboards_0027"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

MUSCLES = (
    "'chest', 'front_delts', 'side_delts', 'rear_delts', 'triceps', 'biceps', 'forearms', "
    "'lats', 'upper_back', 'lower_back', 'abs', 'obliques', 'glutes', 'quads', 'hamstrings', "
    "'calves', 'adductors'"
)

# One exercise per line: id | name | equipment | per hand or side (1) | primary | secondary.
CATALOGUE = """
chest-press-machine|Chest press machine|machine|0|chest|front_delts,triceps
pec-fly-machine|Pec fly machine|machine|0|chest|front_delts
incline-dumbbell-press|Incline dumbbell press|dumbbell|1|chest,front_delts|triceps
dumbbell-bench-press|Dumbbell bench press|dumbbell|1|chest|front_delts,triceps
barbell-bench-press|Barbell bench press|barbell|0|chest|front_delts,triceps
cable-crossover|Cable crossover|cable|0|chest|front_delts
push-ups|Push-ups|bodyweight|0|chest|front_delts,triceps,abs
shoulder-press-machine|Shoulder press machine|machine|0|front_delts,side_delts|triceps
dumbbell-shoulder-press|Dumbbell shoulder press|dumbbell|1|front_delts,side_delts|triceps
lateral-raise|Lateral raise|dumbbell|1|side_delts|
rear-delt-fly-machine|Rear delt fly machine|machine|0|rear_delts|upper_back
face-pull|Face pull|cable|0|rear_delts|upper_back,side_delts
triceps-pushdown|Triceps pushdown|cable|0|triceps|
triceps-dips|Triceps dips|bodyweight|0|triceps,chest|front_delts
overhead-triceps-extension|Overhead triceps extension|cable|0|triceps|
dumbbell-biceps-curl|Dumbbell biceps curl|dumbbell|1|biceps|forearms
barbell-curl|Barbell curl|barbell|0|biceps|forearms
hammer-curl|Hammer curl|dumbbell|1|biceps,forearms|
lat-pulldown|Lat pulldown|cable|0|lats|biceps,upper_back
pull-ups|Pull-ups|bodyweight|0|lats|biceps,upper_back,forearms
seated-cable-row|Seated cable row|cable|0|upper_back,lats|biceps,rear_delts
chest-supported-row-machine|Chest-supported row machine|machine|0|upper_back,lats|biceps,rear_delts
barbell-row|Barbell row|barbell|0|upper_back,lats|biceps,lower_back,rear_delts
one-arm-dumbbell-row|One-arm dumbbell row|dumbbell|1|lats,upper_back|biceps
back-extension|Back extension|bodyweight|0|lower_back|glutes,hamstrings
deadlift|Deadlift|barbell|0|glutes,hamstrings,lower_back|quads,upper_back,forearms
crunches|Crunches|bodyweight|0|abs|
hanging-leg-raise|Hanging leg raise|bodyweight|0|abs|obliques,forearms
plank|Plank|bodyweight|0|abs|obliques,lower_back
cable-crunch|Cable crunch|cable|0|abs|obliques
russian-twist|Russian twist|bodyweight|0|obliques|abs
squat|Squat|barbell|0|quads,glutes|hamstrings,adductors,lower_back
leg-press|Leg press|machine|0|quads,glutes|hamstrings,adductors
leg-extension|Leg extension|machine|0|quads|
leg-curl|Leg curl|machine|0|hamstrings|calves
romanian-deadlift|Romanian deadlift|barbell|0|hamstrings,glutes|lower_back,forearms
walking-lunge|Walking lunge|dumbbell|1|quads,glutes|hamstrings,adductors
hip-thrust|Hip thrust|barbell|0|glutes|hamstrings
calf-raise|Calf raise|machine|0|calves|
hip-adduction-machine|Hip adduction machine|machine|0|adductors|glutes
"""


def _catalogue() -> tuple[list[dict[str, object]], list[dict[str, str]]]:
    exercises: list[dict[str, object]] = []
    links: list[dict[str, str]] = []
    for line in CATALOGUE.strip().splitlines():
        slug, name, equipment, per_side, primary, secondary = line.split("|")
        exercises.append(
            {"id": slug, "name": name, "equipment": equipment, "per_side": per_side == "1"}
        )
        for role, muscles in (("primary", primary), ("secondary", secondary)):
            links += [
                {"exercise_id": slug, "muscle": muscle, "role": role}
                for muscle in muscles.split(",")
                if muscle
            ]
    return exercises, links


def upgrade() -> None:
    op.execute("CREATE SCHEMA IF NOT EXISTS gym")
    exercise = op.create_table(
        "exercise",
        sa.Column("id", sa.String(31), nullable=False),
        sa.Column("name", sa.String(60), nullable=False),
        sa.Column("equipment", sa.String(12), server_default="other", nullable=False),
        sa.Column("per_side", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("note", sa.String(500), nullable=True),
        sa.Column("archived", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.CheckConstraint("id ~ '^[a-z0-9][a-z0-9-]{0,30}$'", name="ck_exercise_id"),
        sa.CheckConstraint(
            "equipment IN ('machine', 'dumbbell', 'barbell', 'cable', 'bodyweight', 'other')",
            name="ck_exercise_equipment",
        ),
        schema="gym",
    )
    exercise_muscle = op.create_table(
        "exercise_muscle",
        sa.Column("exercise_id", sa.String(31), nullable=False),
        sa.Column("muscle", sa.String(16), nullable=False),
        sa.Column("role", sa.String(9), nullable=False),
        sa.PrimaryKeyConstraint("exercise_id", "muscle"),
        sa.ForeignKeyConstraint(["exercise_id"], ["gym.exercise.id"], ondelete="CASCADE"),
        sa.CheckConstraint("role IN ('primary', 'secondary')", name="ck_exercise_muscle_role"),
        sa.CheckConstraint(f"muscle IN ({MUSCLES})", name="ck_exercise_muscle_muscle"),
        schema="gym",
    )
    op.create_table(
        "workout",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("title", sa.String(80), nullable=True),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("feel", sa.SmallInteger(), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.CheckConstraint("feel BETWEEN 1 AND 5", name="ck_workout_feel"),
        schema="gym",
    )
    op.create_index("ix_workout_day", "workout", ["day"], schema="gym")
    op.create_table(
        "entry",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("workout_id", sa.Uuid(), nullable=False),
        sa.Column("exercise_id", sa.String(31), nullable=False),
        sa.Column("position", sa.SmallInteger(), nullable=False),
        sa.Column("setup", sa.String(200), nullable=True),
        sa.Column("feel", sa.SmallInteger(), nullable=True),
        sa.Column("note", sa.Text(), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.ForeignKeyConstraint(["workout_id"], ["gym.workout.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["exercise_id"], ["gym.exercise.id"]),
        sa.CheckConstraint("feel BETWEEN 1 AND 5", name="ck_entry_feel"),
        schema="gym",
    )
    op.create_index("ix_entry_workout", "entry", ["workout_id"], schema="gym")
    op.create_index("ix_entry_exercise", "entry", ["exercise_id"], schema="gym")
    op.create_table(
        "set",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("entry_id", sa.Uuid(), nullable=False),
        sa.Column("position", sa.SmallInteger(), nullable=False),
        sa.Column("weight_g", sa.BigInteger(), nullable=True),
        sa.Column("level", sa.SmallInteger(), nullable=True),
        sa.Column("reps", sa.SmallInteger(), nullable=True),
        sa.Column("warmup", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("note", sa.String(200), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.ForeignKeyConstraint(["entry_id"], ["gym.entry.id"], ondelete="CASCADE"),
        sa.CheckConstraint("weight_g >= 0", name="ck_set_weight"),
        sa.CheckConstraint("level >= 0", name="ck_set_level"),
        sa.CheckConstraint("reps >= 0", name="ck_set_reps"),
        sa.CheckConstraint(
            "weight_g IS NOT NULL OR level IS NOT NULL OR reps IS NOT NULL", name="ck_set_present"
        ),
        schema="gym",
    )
    op.create_index("ix_set_entry", "set", ["entry_id"], schema="gym")

    exercises, links = _catalogue()
    op.bulk_insert(exercise, exercises)
    op.bulk_insert(exercise_muscle, links)
