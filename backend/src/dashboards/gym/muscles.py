"""The fixed set of muscles, each with its group, and the equipment kinds.

Code, not a table: an exercise names its muscles from this list and the database's CHECK
constraints (migration `dashboards_0028`) repeat it, so a typo can reach neither. Order matters:
it is the order the summary and the page list them in.
"""

from typing import Literal

Role = Literal["primary", "secondary"]
Equipment = Literal["machine", "dumbbell", "barbell", "cable", "bodyweight", "other"]

Kind = Literal["strength", "stretch", "cardio"]

KINDS: tuple[Kind, ...] = ("strength", "stretch", "cardio")
ROLES: tuple[Role, ...] = ("primary", "secondary")
EQUIPMENT: tuple[Equipment, ...] = (
    "machine",
    "dumbbell",
    "barbell",
    "cable",
    "bodyweight",
    "other",
)

# (muscle, group), in display order.
MUSCLE_GROUPS: tuple[tuple[str, str], ...] = (
    ("chest", "chest"),
    ("upper_chest", "chest"),
    ("front_delts", "shoulders"),
    ("side_delts", "shoulders"),
    ("rear_delts", "shoulders"),
    ("rotator_cuff", "shoulders"),
    ("triceps", "arms"),
    ("biceps", "arms"),
    ("forearms", "arms"),
    ("neck", "back"),
    ("traps", "back"),
    ("lats", "back"),
    ("upper_back", "back"),  # rhomboids and the mid back; the trapezius is `traps`
    ("lower_back", "back"),
    ("abs", "core"),
    ("serratus", "core"),
    ("obliques", "core"),
    ("hip_flexors", "legs"),
    ("glutes", "legs"),
    ("abductors", "legs"),
    ("quads", "legs"),
    ("adductors", "legs"),
    ("hamstrings", "legs"),
    ("calves", "legs"),
    ("shins", "legs"),
)
MUSCLES: tuple[str, ...] = tuple(muscle for muscle, _ in MUSCLE_GROUPS)
GROUP_OF: dict[str, str] = dict(MUSCLE_GROUPS)

# A work set counts 2 half-sets for a primary muscle and 1 for a secondary one: integers all the
# way, so a weekly figure is exact (divide by two for sets).
HALF_SETS: dict[str, int] = {"primary": 2, "secondary": 1}
