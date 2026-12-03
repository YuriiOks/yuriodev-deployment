"""Gym: eight more muscles (25 in all) and a re-mapped starter catalogue.

New muscles: `upper_chest`, `serratus`, `neck`, `traps`, `rotator_cuff`, `hip_flexors`, `abductors`,
`shins`. `upper_back` now means the rhomboids and mid back; the trapezius is `traps`. The CHECK
constraint of `exercise_muscle` is widened.

The starter catalogue is re-mapped where a new muscle is the honest target. An exercise is touched
only when its slug is a catalogue slug AND its muscles still equal what migration 0028 wrote (an
exercise the owner edited is left alone; the owner's own exercises are never touched). New
catalogue exercises (`CATALOGUE_ADD`) are inserted unless the slug is already taken.

Downgrade removes the muscle links that use a new id and narrows the constraint; the re-mapped
rows and the added exercises are not rolled back (an added exercise just loses its new muscles).

Revision ID: dashboards_0031
Revises: dashboards_0030
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "dashboards_0031"
down_revision: str | Sequence[str] | None = "dashboards_0030"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

OLD_MUSCLES = (
    "'chest', 'front_delts', 'side_delts', 'rear_delts', 'triceps', 'biceps', 'forearms', "
    "'lats', 'upper_back', 'lower_back', 'abs', 'obliques', 'glutes', 'quads', 'hamstrings', "
    "'calves', 'adductors'"
)
NEW_ONLY = (
    "'upper_chest', 'serratus', 'neck', 'traps', 'rotator_cuff', 'hip_flexors', 'abductors', "
    "'shins'"
)
MUSCLES = f"{OLD_MUSCLES}, {NEW_ONLY}"

# One exercise per line: id | name | equipment | per hand or side (1) | primary | secondary.
CATALOGUE_ADD = """
incline-barbell-press|Incline barbell press|barbell|0|upper_chest,front_delts|chest,triceps
low-to-high-cable-fly|Low-to-high cable fly|cable|0|upper_chest|front_delts,chest
push-up-plus|Push-up plus|bodyweight|0|serratus|chest,front_delts
barbell-shrug|Barbell shrug|barbell|0|traps|forearms
dumbbell-shrug|Dumbbell shrug|dumbbell|1|traps|forearms
upright-row|Upright row|barbell|0|side_delts,traps|biceps,forearms
cable-external-rotation|Cable external rotation|cable|0|rotator_cuff|rear_delts
hanging-knee-raise|Hanging knee raise|bodyweight|0|hip_flexors|abs,forearms
cable-hip-abduction|Cable hip abduction|cable|0|abductors|glutes
tibialis-raise|Tibialis raise|bodyweight|0|shins|calves
neck-curl-plate|Neck curl with a plate|other|0|neck|traps
"""

# slug: (what 0028 wrote, what it becomes), as "muscle:role" items. Only an exact match changes.
REMAP: dict[str, tuple[set[str], set[str]]] = {
    "incline-dumbbell-press": (
        {"chest:primary", "front_delts:primary", "triceps:secondary"},
        {
            "upper_chest:primary",
            "front_delts:primary",
            "chest:secondary",
            "triceps:secondary",
        },
    ),
    "face-pull": (
        {"rear_delts:primary", "upper_back:secondary", "side_delts:secondary"},
        {
            "rear_delts:primary",
            "rotator_cuff:primary",
            "upper_back:secondary",
            "traps:secondary",
            "side_delts:secondary",
        },
    ),
    "hanging-leg-raise": (
        {"abs:primary", "obliques:secondary", "forearms:secondary"},
        {"abs:primary", "hip_flexors:primary", "obliques:secondary", "forearms:secondary"},
    ),
    "deadlift": (
        {
            "glutes:primary",
            "hamstrings:primary",
            "lower_back:primary",
            "quads:secondary",
            "upper_back:secondary",
            "forearms:secondary",
        },
        {
            "glutes:primary",
            "hamstrings:primary",
            "lower_back:primary",
            "traps:secondary",
            "quads:secondary",
            "upper_back:secondary",
            "forearms:secondary",
        },
    ),
    "barbell-row": (
        {
            "upper_back:primary",
            "lats:primary",
            "biceps:secondary",
            "lower_back:secondary",
            "rear_delts:secondary",
        },
        {
            "upper_back:primary",
            "lats:primary",
            "biceps:secondary",
            "lower_back:secondary",
            "rear_delts:secondary",
            "traps:secondary",
        },
    ),
    "seated-cable-row": (
        {"upper_back:primary", "lats:primary", "biceps:secondary", "rear_delts:secondary"},
        {
            "upper_back:primary",
            "lats:primary",
            "biceps:secondary",
            "rear_delts:secondary",
            "traps:secondary",
        },
    ),
    "push-ups": (
        {"chest:primary", "front_delts:secondary", "triceps:secondary", "abs:secondary"},
        {
            "chest:primary",
            "front_delts:secondary",
            "triceps:secondary",
            "abs:secondary",
            "serratus:secondary",
        },
    ),
    "lateral-raise": (
        {"side_delts:primary"},
        {"side_delts:primary", "rotator_cuff:secondary"},
    ),
    "walking-lunge": (
        {
            "quads:primary",
            "glutes:primary",
            "hamstrings:secondary",
            "adductors:secondary",
        },
        {
            "quads:primary",
            "glutes:primary",
            "hamstrings:secondary",
            "adductors:secondary",
            "abductors:secondary",
        },
    ),
}


def _remap(bind: sa.engine.Connection) -> None:
    for slug, (before, after) in REMAP.items():
        rows = bind.execute(
            sa.text("SELECT muscle, role FROM gym.exercise_muscle WHERE exercise_id = :id"),
            {"id": slug},
        ).all()
        if {f"{muscle}:{role}" for muscle, role in rows} != before:
            continue
        bind.execute(
            sa.text("DELETE FROM gym.exercise_muscle WHERE exercise_id = :id"), {"id": slug}
        )
        for item in sorted(after):
            muscle, role = item.split(":")
            bind.execute(
                sa.text(
                    "INSERT INTO gym.exercise_muscle (exercise_id, muscle, role)"
                    " VALUES (:id, :muscle, :role)"
                ),
                {"id": slug, "muscle": muscle, "role": role},
            )


def _add(bind: sa.engine.Connection) -> None:
    for line in CATALOGUE_ADD.strip().splitlines():
        slug, name, equipment, per_side, primary, secondary = line.split("|")
        inserted = bind.execute(
            sa.text(
                "INSERT INTO gym.exercise (id, name, equipment, per_side)"
                " VALUES (:id, :name, :equipment, :per_side) ON CONFLICT (id) DO NOTHING"
                " RETURNING id"
            ),
            {"id": slug, "name": name, "equipment": equipment, "per_side": per_side == "1"},
        ).first()
        if inserted is None:
            continue
        for role, muscles in (("primary", primary), ("secondary", secondary)):
            for muscle in muscles.split(","):
                if muscle:
                    bind.execute(
                        sa.text(
                            "INSERT INTO gym.exercise_muscle (exercise_id, muscle, role)"
                            " VALUES (:id, :muscle, :role)"
                        ),
                        {"id": slug, "muscle": muscle, "role": role},
                    )


def upgrade() -> None:
    op.drop_constraint("ck_exercise_muscle_muscle", "exercise_muscle", type_="check", schema="gym")
    op.create_check_constraint(
        "ck_exercise_muscle_muscle", "exercise_muscle", f"muscle IN ({MUSCLES})", schema="gym"
    )
    bind = op.get_bind()
    _remap(bind)
    _add(bind)


def downgrade() -> None:
    op.execute(f"DELETE FROM gym.exercise_muscle WHERE muscle IN ({NEW_ONLY})")  # noqa: S608
    op.drop_constraint("ck_exercise_muscle_muscle", "exercise_muscle", type_="check", schema="gym")
    op.create_check_constraint(
        "ck_exercise_muscle_muscle", "exercise_muscle", f"muscle IN ({OLD_MUSCLES})", schema="gym"
    )
