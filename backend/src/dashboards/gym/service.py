"""Queries and rules of the gym API. Every database failure becomes 503 `dashboards_unavailable`
through `service.guarded` (the class is logged, never a statement or a note)."""

import base64
import uuid
from collections.abc import Sequence
from datetime import UTC, date, datetime

from sqlalchemy import func, select, tuple_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.core.errors import AppError
from src.dashboards.gym.models import (
    BodyComposition,
    BodyMetric,
    Entry,
    Exercise,
    ExerciseMuscle,
    Profile,
    SetRow,
    Workout,
)
from src.dashboards.gym.muscles import GROUP_OF, MUSCLES
from src.dashboards.gym.schemas import (
    BodyWeightIn,
    ExerciseIn,
    ExercisePatch,
    KindCounts,
    MuscleDetailOut,
    MuscleInfo,
    MuscleRef,
    ProfileIn,
    ProfileOut,
    SummaryOut,
    WorkoutIn,
)
from src.dashboards.gym.stats import (
    BodyWeights,
    ExerciseInfo,
    LoggedSet,
    WorkSet,
    muscle_detail,
    summarize,
)
from src.dashboards.projects import slugify
from src.dashboards.service import guarded

DEFAULT_LIMIT = 20
MAX_LIMIT = 100
DEFAULT_WEEKS = 8
MAX_WEEKS = 52


def muscle_catalogue() -> list[MuscleInfo]:
    """The fixed muscles with their groups, in display order."""
    return [MuscleInfo(id=muscle, group=GROUP_OF[muscle]) for muscle in MUSCLES]


def _invalid(message: str) -> AppError:
    return AppError(422, "validation_error", message)


def _not_found(what: str) -> AppError:
    return AppError(404, "not_found", f"{what} not found")


def parse_workout_id(raw: str) -> uuid.UUID:
    try:
        return uuid.UUID(raw)
    except ValueError:
        raise _not_found("Workout") from None


def encode_cursor(day: date, created_at: datetime, workout_id: uuid.UUID) -> str:
    raw = f"{day.isoformat()}|{created_at.astimezone(UTC).isoformat()}|{workout_id}"
    return base64.urlsafe_b64encode(raw.encode()).decode().rstrip("=")


def decode_cursor(cursor: str) -> tuple[date, datetime, uuid.UUID]:
    try:
        raw = base64.urlsafe_b64decode(cursor + "=" * (-len(cursor) % 4)).decode()
        day, created, identifier = raw.split("|")
        stamp = datetime.fromisoformat(created)
        if stamp.tzinfo is None:
            raise ValueError
        return date.fromisoformat(day), stamp, uuid.UUID(identifier)
    except ValueError:  # bad padding, UTF-8, field count, date or UUID are all ValueErrors
        raise _invalid("Invalid cursor") from None


# Exercises -------------------------------------------------------------------------------------


@guarded
async def list_exercises(session: AsyncSession) -> Sequence[Exercise]:
    """Every exercise, archived ones included (flagged), by name."""
    query = select(Exercise).order_by(Exercise.name, Exercise.id)
    return (await session.scalars(query)).all()


def _muscle_rows(refs: Sequence[MuscleRef]) -> list[ExerciseMuscle]:
    return [ExerciseMuscle(muscle=ref.muscle, role=ref.role) for ref in refs]


@guarded
async def create_exercise(session: AsyncSession, body: ExerciseIn, now: datetime) -> Exercise:
    exercise_id = slugify(body.name)
    if not exercise_id:
        raise _invalid("The name needs a letter or a digit")
    if await session.get(Exercise, exercise_id) is not None:
        raise AppError(409, "exercise_exists", "An exercise with this name exists")
    exercise = Exercise(
        id=exercise_id,
        name=body.name,
        equipment=body.equipment,
        per_side=body.per_side,
        bar_g=body.bar_g,
        note=body.note,
        archived=False,
        created_at=now,
        updated_at=now,
        muscles=_muscle_rows(body.muscles),
    )
    session.add(exercise)
    try:
        await session.commit()
    except IntegrityError:  # two requests with the same name at once
        await session.rollback()
        raise AppError(409, "exercise_exists", "An exercise with this name exists") from None
    return exercise


@guarded
async def update_exercise(
    session: AsyncSession, exercise_id: str, patch: ExercisePatch, now: datetime
) -> Exercise:
    exercise = await session.get(Exercise, exercise_id)
    if exercise is None:
        raise _not_found("Exercise")
    fields = patch.model_fields_set
    if "name" in fields and patch.name is not None:
        exercise.name = patch.name
    if "equipment" in fields and patch.equipment is not None:
        exercise.equipment = patch.equipment
    if "per_side" in fields and patch.per_side is not None:
        exercise.per_side = patch.per_side
    if "bar_g" in fields:
        exercise.bar_g = patch.bar_g
    if "note" in fields:
        exercise.note = patch.note
    if "archived" in fields and patch.archived is not None:
        exercise.archived = patch.archived
    if "muscles" in fields and patch.muscles is not None:
        wanted = {ref.muscle: ref.role for ref in patch.muscles}
        kept = [row for row in exercise.muscles if row.muscle in wanted]
        for row in kept:
            row.role = wanted[row.muscle]
        have = {row.muscle for row in kept}
        added = [ExerciseMuscle(muscle=m, role=r) for m, r in wanted.items() if m not in have]
        exercise.muscles = kept + added
    exercise.updated_at = now
    await session.commit()
    return exercise


# Workouts --------------------------------------------------------------------------------------


async def _check_exercises(session: AsyncSession, body: WorkoutIn) -> None:
    wanted = {entry.exercise_id for entry in body.entries}
    known = set(await session.scalars(select(Exercise.id).where(Exercise.id.in_(wanted))))
    if known != wanted:
        raise AppError(422, "unknown_exercise", "Unknown exercise")


def _entries(body: WorkoutIn) -> list[Entry]:
    return [
        Entry(
            id=uuid.uuid4(),
            exercise_id=entry.exercise_id,
            position=position,
            setup=entry.setup,
            feel=entry.feel,
            note=entry.note,
            sets=[
                SetRow(
                    id=uuid.uuid4(),
                    position=number,
                    weight_g=item.weight_g,
                    level=item.level,
                    reps=item.reps,
                    warmup=item.warmup,
                    note=item.note,
                )
                for number, item in enumerate(entry.sets)
            ],
        )
        for position, entry in enumerate(body.entries)
    ]


async def _load(session: AsyncSession, workout_id: uuid.UUID) -> Workout:
    """A workout with its entries, their exercises and their sets, read fresh from the database
    (nothing the session still holds from a write is reused: new rows have no exercise loaded)."""
    session.expunge_all()
    workout = await session.scalar(select(Workout).where(Workout.id == workout_id))
    if workout is None:
        raise _not_found("Workout")
    return workout


@guarded
async def get_workout(session: AsyncSession, workout_id: uuid.UUID) -> Workout:
    return await _load(session, workout_id)


@guarded
async def list_workouts(
    session: AsyncSession,
    start: date | None,
    end: date | None,
    limit: int = DEFAULT_LIMIT,
    cursor: str | None = None,
) -> tuple[Sequence[Workout], str | None]:
    """Newest first (by day, then by when it was entered), `limit` workouts and the cursor of the
    next page (None at the end)."""
    if not 1 <= limit <= MAX_LIMIT:
        raise _invalid("Invalid limit")
    if start is not None and end is not None and start > end:
        raise _invalid("from must not be after to")
    after = decode_cursor(cursor) if cursor else None
    query = select(Workout)
    if start is not None:
        query = query.where(Workout.day >= start)
    if end is not None:
        query = query.where(Workout.day <= end)
    if after is not None:
        keyset = tuple_(Workout.day, Workout.created_at, Workout.id)
        query = query.where(keyset < tuple_(*after))
    query = query.order_by(Workout.day.desc(), Workout.created_at.desc(), Workout.id.desc())
    rows = (await session.scalars(query.limit(limit + 1))).all()
    page = rows[:limit]
    more = len(rows) > limit
    last = page[-1] if page else None
    return page, (encode_cursor(last.day, last.created_at, last.id) if more and last else None)


@guarded
async def create_workout(session: AsyncSession, body: WorkoutIn, now: datetime) -> Workout:
    await _check_exercises(session, body)
    workout = Workout(
        id=uuid.uuid4(),
        day=body.day,
        title=body.title,
        note=body.note,
        feel=body.feel,
        kind=body.kind,
        duration_min=body.duration_min,
        created_at=now,
        updated_at=now,
        entries=_entries(body),
    )
    session.add(workout)
    await session.commit()
    return await _load(session, workout.id)


@guarded
async def replace_workout(
    session: AsyncSession, workout_id: uuid.UUID, body: WorkoutIn, now: datetime
) -> Workout:
    """PUT: the workout keeps its id and its creation time; everything else is replaced."""
    workout = await session.get(Workout, workout_id)
    if workout is None:
        raise _not_found("Workout")
    await _check_exercises(session, body)
    workout.day = body.day
    workout.title = body.title
    workout.note = body.note
    workout.feel = body.feel
    workout.kind = body.kind
    workout.duration_min = body.duration_min
    workout.updated_at = now
    workout.entries = _entries(body)
    await session.commit()
    return await _load(session, workout_id)


@guarded
async def delete_workout(session: AsyncSession, workout_id: uuid.UUID) -> None:
    workout = await session.get(Workout, workout_id)
    if workout is None:
        raise _not_found("Workout")
    await session.delete(workout)  # its entries and sets go with it
    await session.commit()


# Summary ---------------------------------------------------------------------------------------


async def _catalogue(session: AsyncSession) -> dict[str, ExerciseInfo]:
    return {
        row.id: ExerciseInfo(
            name=row.name,
            equipment=row.equipment,
            per_side=row.per_side,
            muscles=[(m.muscle, m.role) for m in row.muscles],
            bar_g=row.bar_g,
        )
        for row in await session.scalars(select(Exercise))
    }


@guarded
async def muscle_detail_of(
    session: AsyncSession, muscle: str, today: date, weeks: int = DEFAULT_WEEKS
) -> MuscleDetailOut:
    """One muscle with its weeks and the exercises that train it (404 for an unknown muscle)."""
    if muscle not in GROUP_OF:
        raise _not_found("Muscle")
    if not 1 <= weeks <= MAX_WEEKS:
        raise _invalid("Invalid weeks")
    exercises = await _catalogue(session)
    training = [i for i, info in exercises.items() if muscle in dict(info.muscles)]
    rows = await session.execute(
        select(
            Workout.day,
            Workout.created_at,
            Workout.id,
            Entry.exercise_id,
            Entry.position,
            SetRow.position,
            SetRow.weight_g,
            SetRow.level,
            SetRow.reps,
            Workout.kind,
            Workout.title,
        )
        .join(Entry, Entry.workout_id == Workout.id)
        .join(SetRow, SetRow.entry_id == Entry.id)
        .where(SetRow.warmup.is_(False), Entry.exercise_id.in_(training))
    )
    logged = [
        LoggedSet(
            day, stamp, str(wid), exercise_id, entry_pos, pos, weight_g, level, reps, kind, title
        )
        for day, stamp, wid, exercise_id, entry_pos, pos, weight_g, level, reps, kind, title in rows
    ]
    return muscle_detail(muscle, logged, exercises, today, weeks)


@guarded
async def summary(session: AsyncSession, today: date, weeks: int = DEFAULT_WEEKS) -> SummaryOut:
    if not 1 <= weeks <= MAX_WEEKS:
        raise _invalid("Invalid weeks")
    exercises = await _catalogue(session)
    body_rows = await session.execute(select(BodyMetric.day, BodyMetric.weight_g))
    body_weights = BodyWeights([(day, grams) for day, grams in body_rows])
    rows = await session.execute(
        select(
            Workout.day,
            Workout.id,
            Entry.exercise_id,
            SetRow.weight_g,
            SetRow.level,
            SetRow.reps,
            Workout.kind,
            Workout.title,
            Workout.created_at,
        )
        .join(Entry, Entry.workout_id == Workout.id)
        .join(SetRow, SetRow.entry_id == Entry.id)
        .where(SetRow.warmup.is_(False))
    )
    work_sets = [
        WorkSet(day, str(wid), exercise_id, weight_g, level, reps, kind, title, stamp)
        for day, wid, exercise_id, weight_g, level, reps, kind, title, stamp in rows
    ]
    report = summarize(work_sets, exercises, today, weeks, body_weights)
    # The week's workouts by kind (a stretch or cardio session has no sets, so it is counted here)
    # against the plan of the profile.
    kinds = await session.execute(
        select(Workout.kind, func.count())
        .where(Workout.day >= report.week_starts[-1])
        .group_by(Workout.kind)
    )
    done = KindCounts(**{kind: count for kind, count in kinds})
    profile = await session.get(Profile, 1)
    plan = (
        KindCounts()
        if profile is None
        else KindCounts(
            strength=profile.plan_strength,
            stretch=profile.plan_stretch,
            cardio=profile.plan_cardio,
        )
    )
    return report.model_copy(update={"done": done, "plan": plan})


# Profile ---------------------------------------------------------------------------------------


@guarded
async def get_profile(session: AsyncSession) -> ProfileOut:
    """The profile, or an empty one (no height, goal or limitations, a plan of zeros)."""
    row = await session.get(Profile, 1)
    if row is None:
        return ProfileOut(
            height_mm=None,
            goal=None,
            plan_strength=0,
            plan_stretch=0,
            plan_cardio=0,
            limitations=None,
        )
    return ProfileOut.model_validate(row)


@guarded
async def put_profile(session: AsyncSession, body: ProfileIn, now: datetime) -> ProfileOut:
    """Replace the whole profile."""
    row = await session.get(Profile, 1)
    if row is None:
        row = Profile(id=1)
        session.add(row)
    row.height_mm = body.height_mm
    row.goal = body.goal
    row.plan_strength = body.plan_strength
    row.plan_stretch = body.plan_stretch
    row.plan_cardio = body.plan_cardio
    row.limitations = body.limitations
    row.updated_at = now
    await session.commit()
    return ProfileOut.model_validate(row)


# Body weight -----------------------------------------------------------------------------------

DEFAULT_WEIGHTS = 120
MAX_WEIGHTS = 400


def parse_day(raw: str) -> date:
    try:
        return date.fromisoformat(raw)
    except ValueError:
        raise _not_found("Weight") from None


@guarded
async def list_body_weights(
    session: AsyncSession,
    start: date | None,
    end: date | None,
    limit: int = DEFAULT_WEIGHTS,
) -> Sequence[BodyMetric]:
    """Newest day first, at most `limit` (1..400); `from` and `to` days are both included."""
    if not 1 <= limit <= MAX_WEIGHTS:
        raise _invalid("Invalid limit")
    if start is not None and end is not None and start > end:
        raise _invalid("from must not be after to")
    query = select(BodyMetric)
    if start is not None:
        query = query.where(BodyMetric.day >= start)
    if end is not None:
        query = query.where(BodyMetric.day <= end)
    return (await session.scalars(query.order_by(BodyMetric.day.desc()).limit(limit))).all()


@guarded
async def put_body_weight(
    session: AsyncSession, body: BodyWeightIn, now: datetime
) -> tuple[BodyMetric, bool]:
    """Set the weight of a day; the second value is true when the day was new."""
    row = await session.get(BodyMetric, body.day)
    created = row is None
    if row is None:
        row = BodyMetric(day=body.day, weight_g=body.weight_g, updated_at=now)
        session.add(row)
    else:
        row.weight_g = body.weight_g
        row.updated_at = now
    latest = await session.scalar(  # the day's latest measurement with a weight
        select(BodyComposition)
        .where(BodyComposition.day == body.day, BodyComposition.weight_g.is_not(None))
        .order_by(BodyComposition.measured_at.desc())
        .limit(1)
    )
    if latest is not None:
        latest.weight_g = body.weight_g  # the two never disagree
        latest.updated_at = now
    await session.commit()
    return row, created


@guarded
async def delete_body_weight(session: AsyncSession, day: date) -> None:
    row = await session.get(BodyMetric, day)
    if row is None:
        raise _not_found("Weight")
    await session.delete(row)
    await session.commit()
