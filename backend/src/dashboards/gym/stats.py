"""The gym summary as pure functions over work sets: no database, no clock.

Only work sets count (`warmup` false). Weights are integer grams and every figure here is an
integer: the estimated one-rep maximum is Epley, `w * (1 + reps / 30)`, worked out with integer
arithmetic and rounded half up; the weekly muscle load is in half-sets (a primary muscle of an
exercise earns 2 per set, a secondary one 1), so nothing is ever a float.
"""

from bisect import bisect_right
from collections import defaultdict
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from typing import cast
from datetime import UTC, date, datetime, timedelta

from src.dashboards.gym.muscles import GROUP_OF, HALF_SETS, MUSCLES, Kind, Role
from src.dashboards.gym.schemas import (
    BestSet,
    ExerciseSummary,
    LastSet,
    LastWorkout,
    MuscleDetailOut,
    MuscleExercise,
    MuscleSummary,
    MuscleWeek,
    SeriesPoint,
    SummaryOut,
    WeekTotals,
)

EPOCH = datetime(1970, 1, 1, tzinfo=UTC)
EPLEY_MAX_REPS = 12  # beyond this the formula is too rough to show


@dataclass(frozen=True)
class WorkSet:
    """One work set with the day of its workout."""

    day: date
    workout_id: str
    exercise_id: str
    weight_g: int | None
    level: int | None
    reps: int | None
    # What the muscle panel says about the workout; the defaults serve the tests of the maths.
    kind: str = "strength"
    title: str | None = None
    stamp: datetime = EPOCH  # when the workout was entered: orders two workouts of one day


@dataclass(frozen=True)
class ExerciseInfo:
    name: str
    equipment: str
    per_side: bool
    muscles: Sequence[tuple[str, str]]  # (muscle, role)
    bar_g: int | None = None  # the bar's or lever's own weight, added once to the load


@dataclass(frozen=True)
class LoggedSet:
    """A work set with what it takes to find an exercise's latest workout and the set's place."""

    day: date
    stamp: datetime  # when the workout was entered: orders two workouts of one day
    workout_id: str
    exercise_id: str
    entry_position: int
    position: int
    weight_g: int | None
    level: int | None
    reps: int | None
    kind: str = "strength"
    title: str | None = None

    def work_set(self) -> WorkSet:
        return WorkSet(
            self.day,
            self.workout_id,
            self.exercise_id,
            self.weight_g,
            self.level,
            self.reps,
            self.kind,
            self.title,
            self.stamp,
        )


class BodyWeights:
    """The owner's body weight by day: the latest on or before a day, or None."""

    def __init__(self, logged: Iterable[tuple[date, int]] = ()) -> None:
        ordered = sorted(logged)
        self._days = [day for day, _ in ordered]
        self._grams = [grams for _, grams in ordered]

    def on(self, day: date) -> int | None:
        index = bisect_right(self._days, day)
        return self._grams[index - 1] if index else None


def set_load_g(weight_g: int, info: ExerciseInfo) -> int:
    """Everything a set with this weight moves: a per-side weight counts twice, the bar once."""
    return weight_g * (2 if info.per_side else 1) + (info.bar_g or 0)


def monday(day: date) -> date:
    """The first day of the ISO week of `day`."""
    return day - timedelta(days=day.weekday())


def estimate_1rm_g(weight_g: int, reps: int) -> int | None:
    """Epley in grams, rounded half up; None when it does not apply (no weight, or reps outside
    1..12)."""
    if weight_g <= 0 or not 1 <= reps <= EPLEY_MAX_REPS:
        return None
    return (weight_g * (30 + reps) + 15) // 30


def _best_key(work: WorkSet) -> tuple[int, int, int]:
    """Heaviest weight, then the highest stack level, then the most reps."""
    return (
        work.weight_g if work.weight_g is not None else -1,
        work.level if work.level is not None else -1,
        work.reps if work.reps is not None else -1,
    )


def _point(
    day: date, sets: Sequence[WorkSet], info: ExerciseInfo, body_weights: BodyWeights
) -> SeriesPoint:
    weights = [s.weight_g for s in sets if s.weight_g is not None]
    levels = [s.level for s in sets if s.level is not None]
    top_weight = max(weights) if weights else None
    pool = [s for s in sets if s.weight_g == top_weight] if weights else list(sets)
    reps = [s.reps for s in pool if s.reps is not None]
    body_weight = body_weights.on(day) if info.equipment == "bodyweight" else None
    volume = 0
    used_body_weight = False
    for work in sets:
        if work.reps is None:
            continue
        if work.weight_g is not None:
            volume += set_load_g(work.weight_g, info) * work.reps
        elif body_weight is not None:
            volume += body_weight * work.reps
            used_body_weight = True
    return SeriesPoint(
        day=day,
        top_weight_g=top_weight,
        top_level=max(levels) if levels else None,
        top_reps=max(reps) if reps else None,
        volume_g=volume,
        body_weight_g=body_weight if used_body_weight else None,
        total_reps=sum(s.reps for s in sets if s.reps is not None),
    )


def _exercise(
    exercise_id: str, info: ExerciseInfo, sets: Sequence[WorkSet], body_weights: BodyWeights
) -> ExerciseSummary:
    ordered = sorted(sets, key=lambda s: s.day)
    best = ordered[0]
    for work in ordered:
        if _best_key(work) >= _best_key(best):  # a tie goes to the later one
            best = work
    estimates: list[int] = []
    for work in ordered:
        if work.weight_g is not None and work.reps is not None:
            # With a bar the whole load is estimated; without one a per-side weight stays per hand.
            load = set_load_g(work.weight_g, info) if info.bar_g else work.weight_g
            estimate = estimate_1rm_g(load, work.reps)
            if estimate is not None:
                estimates.append(estimate)
    by_day: dict[date, list[WorkSet]] = defaultdict(list)
    for work in ordered:
        by_day[work.day].append(work)
    return ExerciseSummary(
        id=exercise_id,
        name=info.name,
        equipment=info.equipment,
        per_side=info.per_side,
        bar_g=info.bar_g,
        last_day=ordered[-1].day,
        workouts=len({s.workout_id for s in ordered}),
        best_set=BestSet(day=best.day, weight_g=best.weight_g, level=best.level, reps=best.reps),
        est_1rm_g=max(estimates) if estimates else None,
        series=[_point(day, group, info, body_weights) for day, group in by_day.items()],
    )


def _recency(work: WorkSet) -> tuple[date, datetime, str]:
    """Orders workouts: the later day, then the later entry, then the id (so it is total)."""
    return (work.day, work.stamp, work.workout_id)


def _last_workout(work: WorkSet | None) -> LastWorkout | None:
    if work is None:
        return None
    # The column has a CHECK that keeps it to the three kinds.
    kind = cast(Kind, work.kind)
    return LastWorkout(id=work.workout_id, day=work.day, kind=kind, title=work.title)


def summarize(
    work_sets: Iterable[WorkSet],
    exercises: Mapping[str, ExerciseInfo],
    today: date,
    weeks: int,
    body_weights: BodyWeights | None = None,
) -> SummaryOut:
    """The summary for `today` over `weeks` ISO weeks (the current one last). A set of an
    exercise missing from `exercises` is ignored."""
    known_weights = body_weights or BodyWeights()
    starts = [monday(today) - timedelta(weeks=weeks - 1 - i) for i in range(weeks)]
    first = starts[0]
    known = [w for w in work_sets if w.exercise_id in exercises]
    by_exercise: dict[str, list[WorkSet]] = defaultdict(list)
    last_day: dict[str, date] = {}
    latest: dict[str, WorkSet] = {}
    half_sets: dict[str, dict[date, int]] = {m: dict.fromkeys(starts, 0) for m in MUSCLES}
    for work in known:
        by_exercise[work.exercise_id].append(work)
        week = monday(work.day)
        for muscle, role in exercises[work.exercise_id].muscles:
            if muscle not in last_day or work.day > last_day[muscle]:
                last_day[muscle] = work.day
            if muscle not in latest or _recency(work) > _recency(latest[muscle]):
                latest[muscle] = work
            if first <= week <= starts[-1]:
                half_sets[muscle][week] += HALF_SETS[role]
    muscles = [
        MuscleSummary(
            id=muscle,
            group=GROUP_OF[muscle],
            last_day=last_day.get(muscle),
            days_since=max((today - last_day[muscle]).days, 0) if muscle in last_day else None,
            last_workout=_last_workout(latest.get(muscle)),
            weeks=[MuscleWeek(week_start=s, half_sets=half_sets[muscle][s]) for s in starts],
        )
        for muscle in MUSCLES
    ]
    summaries = [_exercise(i, exercises[i], sets, known_weights) for i, sets in by_exercise.items()]
    summaries.sort(key=lambda e: e.name)
    summaries.sort(key=lambda e: e.last_day, reverse=True)  # stable: the latest first, then by name
    this_week = [w for w in known if monday(w.day) == starts[-1]]
    return SummaryOut(
        as_of=today,
        weeks=weeks,
        week_starts=starts,
        current_week=WeekTotals(
            workouts=len({w.workout_id for w in this_week}), work_sets=len(this_week)
        ),
        muscles=muscles,
        exercises=summaries,
    )


def latest_sets(logged: Iterable[LoggedSet]) -> dict[str, list[LoggedSet]]:
    """Per exercise the sets of its latest workout (by day, then by when it was entered), in the
    order they were done."""
    newest: dict[str, tuple[date, datetime, str]] = {}
    for item in logged:
        key = (item.day, item.stamp, item.workout_id)
        if item.exercise_id not in newest or key > newest[item.exercise_id]:
            newest[item.exercise_id] = key
    found: dict[str, list[LoggedSet]] = defaultdict(list)
    for item in logged:
        if (item.day, item.stamp, item.workout_id) == newest[item.exercise_id]:
            found[item.exercise_id].append(item)
    for sets in found.values():
        sets.sort(key=lambda s: (s.entry_position, s.position))
    return dict(found)


def muscle_detail(
    muscle: str,
    logged: Sequence[LoggedSet],
    exercises: Mapping[str, ExerciseInfo],
    today: date,
    weeks: int,
) -> MuscleDetailOut:
    """One muscle: its weeks as in the summary and the exercises that train it with the sets of
    their latest workout. `exercises` is the catalogue; `logged` the work sets of those that train
    the muscle (others are ignored)."""
    training = {
        exercise_id: dict(info.muscles)[muscle]
        for exercise_id, info in exercises.items()
        if muscle in dict(info.muscles)
    }
    mine = [item for item in logged if item.exercise_id in training]
    summary = summarize(
        [i.work_set() for i in mine],
        {exercise_id: exercises[exercise_id] for exercise_id in training},
        today,
        weeks,
    )
    one = next(m for m in summary.muscles if m.id == muscle)
    last = latest_sets(mine)
    rows: list[MuscleExercise] = []
    for exercise_id, role in training.items():
        info = exercises[exercise_id]
        sets = last.get(exercise_id, [])
        role_value: Role = "primary" if role == "primary" else "secondary"
        rows.append(
            MuscleExercise(
                id=exercise_id,
                name=info.name,
                equipment=info.equipment,
                per_side=info.per_side,
                bar_g=info.bar_g,
                role=role_value,
                last_day=sets[0].day if sets else None,
                last_sets=[LastSet(weight_g=s.weight_g, level=s.level, reps=s.reps) for s in sets],
            )
        )
    rows.sort(key=lambda r: r.name)
    rows.sort(key=lambda r: r.last_day or date.min, reverse=True)
    rows.sort(key=lambda r: r.role != "primary")
    return MuscleDetailOut(
        id=muscle,
        group=GROUP_OF[muscle],
        as_of=today,
        last_day=one.last_day,
        last_workout=one.last_workout,
        days_since=one.days_since,
        week_starts=summary.week_starts,
        weeks=one.weeks,
        exercises=rows,
    )
