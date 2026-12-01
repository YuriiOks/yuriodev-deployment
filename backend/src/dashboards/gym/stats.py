"""The gym summary as pure functions over work sets: no database, no clock.

Only work sets count (`warmup` false). Weights are integer grams and every figure here is an
integer: the estimated one-rep maximum is Epley, `w * (1 + reps / 30)`, worked out with integer
arithmetic and rounded half up; the weekly muscle load is in half-sets (a primary muscle of an
exercise earns 2 per set, a secondary one 1), so nothing is ever a float.
"""

from collections import defaultdict
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import date, timedelta

from src.dashboards.gym.muscles import GROUP_OF, HALF_SETS, MUSCLES
from src.dashboards.gym.schemas import (
    BestSet,
    ExerciseSummary,
    MuscleSummary,
    MuscleWeek,
    SeriesPoint,
    SummaryOut,
)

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


@dataclass(frozen=True)
class ExerciseInfo:
    name: str
    equipment: str
    per_side: bool
    muscles: Sequence[tuple[str, str]]  # (muscle, role)


def monday(day: date) -> date:
    """The first day of the ISO week of `day`."""
    return day - timedelta(days=day.weekday())


def estimate_1rm_g(weight_g: int, reps: int) -> int | None:
    """Epley in grams, rounded half up; None when it does not apply (no weight, or reps outside
    1..12)."""
    if weight_g <= 0 or not 1 <= reps <= EPLEY_MAX_REPS:
        return None
    return (weight_g * (30 + reps) + 15) // 30


def _best_key(work: WorkSet) -> tuple[int, int]:
    return (
        work.weight_g if work.weight_g is not None else -1,
        work.reps if work.reps is not None else -1,
    )


def _point(day: date, sets: Sequence[WorkSet], per_side: bool) -> SeriesPoint:
    weights = [s.weight_g for s in sets if s.weight_g is not None]
    top_weight = max(weights) if weights else None
    pool = [s for s in sets if s.weight_g == top_weight] if weights else list(sets)
    reps = [s.reps for s in pool if s.reps is not None]
    volume = sum(s.weight_g * s.reps for s in sets if s.weight_g is not None and s.reps is not None)
    return SeriesPoint(
        day=day,
        top_weight_g=top_weight,
        top_reps=max(reps) if reps else None,
        volume_g=volume * (2 if per_side else 1),
        total_reps=sum(s.reps for s in sets if s.reps is not None),
    )


def _exercise(exercise_id: str, info: ExerciseInfo, sets: Sequence[WorkSet]) -> ExerciseSummary:
    ordered = sorted(sets, key=lambda s: s.day)
    best = ordered[0]
    for work in ordered:
        if _best_key(work) >= _best_key(best):  # a tie goes to the later one
            best = work
    estimates: list[int] = []
    for work in ordered:
        if work.weight_g is not None and work.reps is not None:
            estimate = estimate_1rm_g(work.weight_g, work.reps)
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
        last_day=ordered[-1].day,
        workouts=len({s.workout_id for s in ordered}),
        best_set=BestSet(day=best.day, weight_g=best.weight_g, level=best.level, reps=best.reps),
        est_1rm_g=max(estimates) if estimates else None,
        series=[_point(day, group, info.per_side) for day, group in by_day.items()],
    )


def summarize(
    work_sets: Iterable[WorkSet], exercises: Mapping[str, ExerciseInfo], today: date, weeks: int
) -> SummaryOut:
    """The summary for `today` over `weeks` ISO weeks (the current one last). A set of an
    exercise missing from `exercises` is ignored."""
    starts = [monday(today) - timedelta(weeks=weeks - 1 - i) for i in range(weeks)]
    first = starts[0]
    known = [w for w in work_sets if w.exercise_id in exercises]
    by_exercise: dict[str, list[WorkSet]] = defaultdict(list)
    last_day: dict[str, date] = {}
    half_sets: dict[str, dict[date, int]] = {m: dict.fromkeys(starts, 0) for m in MUSCLES}
    for work in known:
        by_exercise[work.exercise_id].append(work)
        week = monday(work.day)
        for muscle, role in exercises[work.exercise_id].muscles:
            if muscle not in last_day or work.day > last_day[muscle]:
                last_day[muscle] = work.day
            if first <= week <= starts[-1]:
                half_sets[muscle][week] += HALF_SETS[role]
    muscles = [
        MuscleSummary(
            id=muscle,
            group=GROUP_OF[muscle],
            last_day=last_day.get(muscle),
            days_since=max((today - last_day[muscle]).days, 0) if muscle in last_day else None,
            weeks=[MuscleWeek(week_start=s, half_sets=half_sets[muscle][s]) for s in starts],
        )
        for muscle in MUSCLES
    ]
    summaries = [_exercise(i, exercises[i], sets) for i, sets in by_exercise.items()]
    summaries.sort(key=lambda e: e.name)
    summaries.sort(key=lambda e: e.last_day, reverse=True)  # stable: the latest first, then by name
    return SummaryOut(
        as_of=today, weeks=weeks, week_starts=starts, muscles=muscles, exercises=summaries
    )
