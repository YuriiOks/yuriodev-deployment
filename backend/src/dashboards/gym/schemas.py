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
    ValidationInfo,
    field_validator,
    model_validator,
)

from src.dashboards.gym.muscles import MUSCLES, Equipment, Kind, Role

MAX_WEIGHT_G = 1_000_000  # 1000 kg: far above any lift, far below the column
MAX_LEVEL = 999
MAX_REPS = 1000
MAX_BAR_G = 100_000  # 100 kg: a bar, a sled or a lever's own weight
MIN_BODY_G = 20_000
MAX_BODY_G = 500_000
MAX_DURATION_MIN = 1440
MAX_PLAN = 14  # sessions of one kind in a week
MIN_HEIGHT_MM = 500
MAX_HEIGHT_MM = 2500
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
    bar_g: Annotated[int | None, Field(ge=0, le=MAX_BAR_G)] = None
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
    bar_g: Annotated[int | None, Field(ge=0, le=MAX_BAR_G)] = None
    note: Annotated[str | None, Field(max_length=500)] = None
    archived: bool | None = None
    muscles: list[MuscleRef] | None = Field(default=None, max_length=len(MUSCLES))

    trim_note = field_validator("note", mode="before")(_blank_to_none)
    unique_muscles = field_validator("muscles")(_unique_muscles)

    @model_validator(mode="after")
    def _not_null(self) -> Self:
        for field in ("name", "equipment", "per_side", "archived", "muscles"):
            if field in self.model_fields_set and getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null")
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
    kind: Kind = "strength"
    duration_min: Annotated[int | None, Field(ge=1, le=MAX_DURATION_MIN)] = None
    # A stretch or cardio workout may have no exercise at all (its duration and note say it).
    entries: Annotated[list[EntryIn], Field(max_length=MAX_ENTRIES)] = Field(default_factory=list)

    trim_text = field_validator("title", "note", mode="before")(_blank_to_none)

    @field_validator("day")
    @classmethod
    def _plausible(cls, value: date) -> date:
        if not FIRST_DAY <= value < LAST_DAY:
            raise ValueError("day out of range")
        return value

    @field_validator("entries")
    @classmethod
    def _strength_needs_exercises(cls, value: list[EntryIn], info: ValidationInfo) -> list[EntryIn]:
        if not value and info.data.get("kind", "strength") == "strength":
            raise ValueError("a strength workout needs an exercise")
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
    bar_g: int | None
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
    kind: Kind
    duration_min: int | None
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
    """One workout day of one exercise, work sets only.

    `volume_g` is the sum of load x reps. The load of a set with a weight is the weight, doubled
    for a per-side exercise (each side moves it) plus the exercise's `bar_g` once; a set without a
    weight on a bodyweight exercise takes the owner's latest body weight on or before the day as
    its load. `body_weight_g` is that body weight when it was used in `volume_g`, else null (not a
    bodyweight exercise, no weightless set, or no body weight logged yet). `top_level` is the
    highest stack level of the day (null when no set has one)."""

    model_config = _OUT

    day: date
    top_weight_g: int | None
    top_level: int | None
    top_reps: int | None
    volume_g: int
    body_weight_g: int | None
    total_reps: int


class ExerciseSummary(BaseModel):
    model_config = _OUT

    id: str
    name: str
    equipment: str
    per_side: bool
    bar_g: int | None
    last_day: date
    workouts: int
    best_set: BestSet
    est_1rm_g: int | None
    series: list[SeriesPoint]


class MuscleWeek(BaseModel):
    model_config = _OUT

    week_start: date
    half_sets: int


class LastWorkout(BaseModel):
    """The latest workout that trained a muscle with a work set (a warm-up never counts), for the
    body map's tooltip: when, what kind and, when it has one, its title."""

    model_config = _OUT

    id: str
    day: date
    kind: Kind
    title: str | None


class MuscleSummary(BaseModel):
    model_config = _OUT

    id: str
    group: str
    last_day: date | None
    last_workout: LastWorkout | None
    days_since: int | None
    weeks: list[MuscleWeek]


class KindCounts(BaseModel):
    """A number per kind of workout."""

    model_config = _OUT

    strength: int = 0
    stretch: int = 0
    cardio: int = 0


class WeekTotals(BaseModel):
    """The current ISO week (the last of `week_starts`): workouts with at least one work set, and
    the work sets of all of them."""

    model_config = _OUT

    workouts: int
    work_sets: int


class SummaryOut(BaseModel):
    """`done` counts the workouts of the current week by kind (every workout, work sets or not) and
    `plan` is the owner's weekly plan from the profile (zeros without one)."""

    model_config = _OUT

    as_of: date
    weeks: int
    week_starts: list[date]
    current_week: WeekTotals
    done: KindCounts = KindCounts()
    plan: KindCounts = KindCounts()
    muscles: list[MuscleSummary]
    exercises: list[ExerciseSummary]


class LastSet(BaseModel):
    """One work set of an exercise's latest workout."""

    model_config = _OUT

    weight_g: int | None
    level: int | None
    reps: int | None


class MuscleExercise(BaseModel):
    """An exercise that trains the muscle, its role and the sets of its latest workout (empty when
    the owner never did it)."""

    model_config = _OUT

    id: str
    name: str
    equipment: str
    per_side: bool
    bar_g: int | None
    role: Role
    last_day: date | None
    last_sets: list[LastSet]


class MuscleDetailOut(BaseModel):
    """GET /gym/muscles/{id}: one muscle with its weeks and the exercises that train it, primary
    first, then the latest done first."""

    model_config = _OUT

    id: str
    group: str
    as_of: date
    last_day: date | None
    last_workout: LastWorkout | None
    days_since: int | None
    week_starts: list[date]
    weeks: list[MuscleWeek]
    exercises: list[MuscleExercise]


# Body weight -----------------------------------------------------------------------------------


class BodyWeightIn(BaseModel):
    """The owner's weight on a day, grams; posting the same day again replaces it."""

    model_config = _IN

    day: date
    weight_g: Annotated[int, Field(ge=MIN_BODY_G, le=MAX_BODY_G)]

    @field_validator("day")
    @classmethod
    def _plausible(cls, value: date) -> date:
        if not FIRST_DAY <= value < LAST_DAY:
            raise ValueError("day out of range")
        return value


class BodyWeightOut(BaseModel):
    model_config = _OUT

    day: date
    weight_g: int


class BodyWeightsOut(BaseModel):
    """Newest day first."""

    model_config = _OUT

    weights: list[BodyWeightOut]


# Profile ---------------------------------------------------------------------------------------

Plan = Annotated[int, Field(ge=0, le=MAX_PLAN)]


class ProfileIn(BaseModel):
    """The owner's profile, replaced whole by PUT (a missing or null text clears it). `goal` and
    `limitations` are free text and are treated like notes: never logged."""

    model_config = _IN

    height_mm: Annotated[int | None, Field(ge=MIN_HEIGHT_MM, le=MAX_HEIGHT_MM)] = None
    goal: Annotated[str | None, Field(max_length=200)] = None
    plan_strength: Plan = 0
    plan_stretch: Plan = 0
    plan_cardio: Plan = 0
    limitations: Annotated[str | None, Field(max_length=1000)] = None

    trim_text = field_validator("goal", "limitations", mode="before")(_blank_to_none)


class ProfileOut(BaseModel):
    model_config = _OUT

    height_mm: int | None
    goal: str | None
    plan_strength: int
    plan_stretch: int
    plan_cardio: int
    limitations: str | None
