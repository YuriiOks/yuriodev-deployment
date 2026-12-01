"""Request and response shapes of the gym API. Bodies reject unknown fields.

A weight is `weight_g`, an integer number of grams (17.5 kg is 17500; 0 is a real weight; null is
bodyweight or not known). Free text is trimmed and an empty string means "none". Nothing here
puts input into an error message: a refusal names the fields, not their values.
"""

from datetime import date, datetime
from typing import Annotated, Any, Self
from uuid import UUID

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    field_validator,
    model_validator,
)

from src.dashboards.gym.muscles import MUSCLES, Equipment, Role

MAX_WEIGHT_G = 1_000_000  # 1000 kg: far above any lift, far below the column
MAX_LEVEL = 999
MAX_REPS = 1000
MAX_ENTRIES = 40
MAX_SETS = 50
FIRST_DAY = date(2000, 1, 1)
LAST_DAY = date(2100, 1, 1)
EXERCISE_ID = r"^[a-z0-9][a-z0-9-]{0,30}$"

_IN = ConfigDict(extra="forbid")
_OUT = ConfigDict(extra="forbid", frozen=True, from_attributes=True)

Feel = Annotated[int, Field(ge=1, le=5)]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]


def _blank_to_none(value: Any) -> Any:
    """Trim a string; an empty one becomes None. Anything else is left for the type check."""
    if isinstance(value, str):
        return value.strip() or None
    return value


class MuscleRef(BaseModel):
    """A muscle an exercise works, as primary or secondary."""

    model_config = _IN

    muscle: str
    role: Role

    @field_validator("muscle")
    @classmethod
    def _known(cls, value: str) -> str:
        if value not in MUSCLES:
            raise ValueError("unknown muscle")
        return value


def _unique_muscles(refs: list[MuscleRef] | None) -> list[MuscleRef] | None:
    if refs is not None and len({ref.muscle for ref in refs}) != len(refs):
        raise ValueError("a muscle is listed twice")
    return refs


class ExerciseIn(BaseModel):
    model_config = _IN

    name: Name
    equipment: Equipment = "other"
    per_side: bool = False
    note: Annotated[str | None, Field(max_length=500)] = None
    muscles: list[MuscleRef] = Field(default_factory=list, max_length=len(MUSCLES))

    trim_note = field_validator("note", mode="before")(_blank_to_none)
    unique_muscles = field_validator("muscles")(_unique_muscles)


class ExercisePatch(BaseModel):
    """Only the fields sent change; `note: null` clears the note, `muscles` replaces the list."""

    model_config = _IN

    name: Name | None = None
    equipment: Equipment | None = None
    per_side: bool | None = None
    note: Annotated[str | None, Field(max_length=500)] = None
    archived: bool | None = None
    muscles: list[MuscleRef] | None = Field(default=None, max_length=len(MUSCLES))

    trim_note = field_validator("note", mode="before")(_blank_to_none)
    unique_muscles = field_validator("muscles")(_unique_muscles)

    @model_validator(mode="after")
    def _not_null(self) -> Self:
        for field in ("name", "equipment", "per_side", "archived", "muscles"):
            if field in self.model_fields_set and getattr(self, field) is None:
                raise ValueError("a null value is not allowed here")
        return self


class SetIn(BaseModel):
    model_config = _IN

    weight_g: Annotated[int | None, Field(ge=0, le=MAX_WEIGHT_G)] = None
    level: Annotated[int | None, Field(ge=0, le=MAX_LEVEL)] = None
    reps: Annotated[int | None, Field(ge=0, le=MAX_REPS)] = None
    warmup: bool = False
    note: Annotated[str | None, Field(max_length=200)] = None

    trim_note = field_validator("note", mode="before")(_blank_to_none)

    @model_validator(mode="after")
    def _something(self) -> Self:
        if self.weight_g is None and self.level is None and self.reps is None:
            raise ValueError("a set needs a weight, a level or reps")
        return self


class EntryIn(BaseModel):
    model_config = _IN

    exercise_id: Annotated[str, Field(pattern=EXERCISE_ID)]
    setup: Annotated[str | None, Field(max_length=200)] = None
    feel: Feel | None = None
    note: Annotated[str | None, Field(max_length=1000)] = None
    sets: Annotated[list[SetIn], Field(min_length=1, max_length=MAX_SETS)]

    trim_text = field_validator("setup", "note", mode="before")(_blank_to_none)


class WorkoutIn(BaseModel):
    """A whole workout, nested. POST creates it, PUT replaces it."""

    model_config = _IN

    day: date
    title: Annotated[str | None, Field(max_length=80)] = None
    note: Annotated[str | None, Field(max_length=1000)] = None
    feel: Feel | None = None
    entries: Annotated[list[EntryIn], Field(min_length=1, max_length=MAX_ENTRIES)]

    trim_text = field_validator("title", "note", mode="before")(_blank_to_none)

    @field_validator("day")
    @classmethod
    def _plausible(cls, value: date) -> date:
        if not FIRST_DAY <= value < LAST_DAY:
            raise ValueError("day out of range")
        return value


# Answers ---------------------------------------------------------------------------------------


class MuscleOut(BaseModel):
    model_config = _OUT

    muscle: str
    role: str


class ExerciseOut(BaseModel):
    model_config = _OUT

    id: str
    name: str
    equipment: str
    per_side: bool
    note: str | None
    archived: bool
    muscles: list[MuscleOut]
    created_at: datetime
    updated_at: datetime


class MuscleInfo(BaseModel):
    model_config = _OUT

    id: str
    group: str


class ExercisesOut(BaseModel):
    model_config = _OUT

    exercises: list[ExerciseOut]
    muscles: list[MuscleInfo]


class SetOut(BaseModel):
    model_config = _OUT

    id: UUID
    position: int
    weight_g: int | None
    level: int | None
    reps: int | None
    warmup: bool
    note: str | None


class EntryOut(BaseModel):
    model_config = _OUT

    id: UUID
    exercise_id: str
    exercise_name: str
    position: int
    setup: str | None
    feel: int | None
    note: str | None
    sets: list[SetOut]

    @model_validator(mode="before")
    @classmethod
    def _name(cls, data: Any) -> Any:
        """Built from an ORM row: the exercise's name comes from its relationship."""
        if isinstance(data, dict):
            return data
        return {
            "id": data.id,
            "exercise_id": data.exercise_id,
            "exercise_name": data.exercise.name,
            "position": data.position,
            "setup": data.setup,
            "feel": data.feel,
            "note": data.note,
            "sets": data.sets,
        }


class WorkoutOut(BaseModel):
    model_config = _OUT

    id: UUID
    day: date
    title: str | None
    note: str | None
    feel: int | None
    entries: list[EntryOut]
    created_at: datetime
    updated_at: datetime


class WorkoutsOut(BaseModel):
    model_config = _OUT

    workouts: list[WorkoutOut]
    next_cursor: str | None


class BestSet(BaseModel):
    model_config = _OUT

    day: date
    weight_g: int | None
    level: int | None
    reps: int | None


class SeriesPoint(BaseModel):
    """One workout day of one exercise, work sets only. `volume_g` is the sum of weight x reps over
    the sets that have both, doubled for a per-side exercise (each hand moves the weight)."""

    model_config = _OUT

    day: date
    top_weight_g: int | None
    top_reps: int | None
    volume_g: int
    total_reps: int


class ExerciseSummary(BaseModel):
    model_config = _OUT

    id: str
    name: str
    equipment: str
    per_side: bool
    last_day: date
    workouts: int
    best_set: BestSet
    est_1rm_g: int | None
    series: list[SeriesPoint]


class MuscleWeek(BaseModel):
    model_config = _OUT

    week_start: date
    half_sets: int


class MuscleSummary(BaseModel):
    model_config = _OUT

    id: str
    group: str
    last_day: date | None
    days_since: int | None
    weeks: list[MuscleWeek]


class SummaryOut(BaseModel):
    model_config = _OUT

    as_of: date
    weeks: int
    week_starts: list[date]
    muscles: list[MuscleSummary]
    exercises: list[ExerciseSummary]
