"""The gym log over REST, under /api/dashboards/v1/gym.

Behind the same gate as the rest of the dashboards API (503 without a database, 401 without
credentials, no-store). Bodies reject unknown fields; a weight is integer grams.
"""

from datetime import date
from typing import Annotated

from fastapi import APIRouter, Query, Request, Response

from src.core.errors import AppError
from src.dashboards.finance.rawbody import require_file_type
from src.dashboards.gym import composition, measurements, photo, service
from src.dashboards.gym.composition import CompositionIn, CompositionOut, CompositionsOut
from src.dashboards.gym.measurements import MeasurementIn, MeasurementOut, MeasurementsOut
from src.dashboards.gym.schemas import (
    BodyWeightIn,
    BodyWeightOut,
    BodyWeightsOut,
    ExerciseIn,
    ExerciseOut,
    ExercisePatch,
    ExercisesOut,
    MuscleDetailOut,
    ProfileIn,
    ProfileOut,
    SummaryOut,
    WorkoutIn,
    WorkoutOut,
    WorkoutsOut,
)
from src.routes.dashboards import ClockDep, SessionDep, ZoneDep

router = APIRouter(prefix="/api/dashboards/v1/gym", tags=["gym"])


@router.get("/exercises")
async def list_exercises(session: SessionDep) -> ExercisesOut:
    """The exercise catalogue by name (archived ones flagged) and the fixed muscle list."""
    rows = await service.list_exercises(session)
    return ExercisesOut(
        exercises=[ExerciseOut.model_validate(row) for row in rows],
        muscles=service.muscle_catalogue(),
    )


@router.post("/exercises", status_code=201)
async def create_exercise(body: ExerciseIn, session: SessionDep, clock: ClockDep) -> ExerciseOut:
    """Add an exercise. Its id is made from the name (409 `exercise_exists` when taken)."""
    return ExerciseOut.model_validate(await service.create_exercise(session, body, clock()))


@router.patch("/exercises/{exercise_id}")
async def update_exercise(
    exercise_id: str, body: ExercisePatch, session: SessionDep, clock: ClockDep
) -> ExerciseOut:
    """Change only the fields sent; `muscles` replaces the whole list."""
    row = await service.update_exercise(session, exercise_id, body, clock())
    return ExerciseOut.model_validate(row)


@router.get("/workouts")
async def list_workouts(
    session: SessionDep,
    start: Annotated[date | None, Query(alias="from")] = None,
    end: Annotated[date | None, Query(alias="to")] = None,
    limit: Annotated[int, Query()] = service.DEFAULT_LIMIT,
    cursor: Annotated[str | None, Query()] = None,
) -> WorkoutsOut:
    """Workouts newest first, each with its exercises and sets nested; `from` and `to` are days
    (both included), `limit` 1 to 100, `cursor` the `next_cursor` of the previous page."""
    rows, next_cursor = await service.list_workouts(session, start, end, limit, cursor)
    return WorkoutsOut(
        workouts=[WorkoutOut.model_validate(row) for row in rows], next_cursor=next_cursor
    )


@router.post("/workouts", status_code=201)
async def create_workout(body: WorkoutIn, session: SessionDep, clock: ClockDep) -> WorkoutOut:
    """Log a whole workout: its exercises (in order) with their sets."""
    return WorkoutOut.model_validate(await service.create_workout(session, body, clock()))


@router.get("/workouts/{workout_id}")
async def get_workout(workout_id: str, session: SessionDep) -> WorkoutOut:
    row = await service.get_workout(session, service.parse_workout_id(workout_id))
    return WorkoutOut.model_validate(row)


@router.put("/workouts/{workout_id}")
async def replace_workout(
    workout_id: str, body: WorkoutIn, session: SessionDep, clock: ClockDep
) -> WorkoutOut:
    """Replace the whole workout (same id, same creation time) with the body."""
    found = service.parse_workout_id(workout_id)
    row = await service.replace_workout(session, found, body, clock())
    return WorkoutOut.model_validate(row)


@router.delete("/workouts/{workout_id}", status_code=204)
async def delete_workout(workout_id: str, session: SessionDep) -> Response:
    await service.delete_workout(session, service.parse_workout_id(workout_id))
    return Response(status_code=204)


@router.get("/summary")
async def summary(
    session: SessionDep,
    clock: ClockDep,
    zone: ZoneDep,
    weeks: Annotated[int, Query()] = service.DEFAULT_WEEKS,
) -> SummaryOut:
    """Per exercise with work sets: best set, estimated one-rep max and a point per workout day;
    per muscle: days since it was last worked and, per ISO week, the work sets in half-sets."""
    today = clock().astimezone(zone).date()
    return await service.summary(session, today, weeks)


@router.get("/muscles/{muscle}")
async def muscle_detail(
    muscle: str,
    session: SessionDep,
    clock: ClockDep,
    zone: ZoneDep,
    weeks: Annotated[int, Query()] = service.DEFAULT_WEEKS,
) -> MuscleDetailOut:
    """One muscle: its weekly half-sets and the exercises that train it with their latest sets."""
    today = clock().astimezone(zone).date()
    return await service.muscle_detail_of(session, muscle, today, weeks)


@router.get("/profile")
async def get_profile(session: SessionDep) -> ProfileOut:
    """The owner's profile (height, goal, weekly plan, limitations), empty until it is set."""
    return await service.get_profile(session)


@router.put("/profile")
async def put_profile(body: ProfileIn, session: SessionDep, clock: ClockDep) -> ProfileOut:
    """Replace the whole profile."""
    return await service.put_profile(session, body, clock())


@router.get("/profile/photo")
async def list_photos(session: SessionDep) -> photo.PhotosOut:
    """The saved photos of the profile (no bytes): slot, type, placement and `updated_at`."""
    return await photo.list_photos(session)


@router.get("/profile/photo/{slot}")
async def get_photo(
    slot: str,
    session: SessionDep,
    v: Annotated[str | None, Query(max_length=64)] = None,
) -> Response:
    """The picture itself (`front`, `back` or `side`); 404 when none is saved.

    The page asks for it at an address that carries `?v=<updated_at>`, which changes whenever the
    picture is replaced: with a `v` the browser may keep it for good (`private, immutable`), without
    one it is never cached. The gate leaves this route's own `Cache-Control` alone (it adds no-store
    only to the errors and the refusals).
    """
    data, content_type = await photo.get_photo(session, slot)
    cache = "private, max-age=31536000, immutable" if v else "private, no-store"
    return Response(
        content=data,
        media_type=content_type,
        headers={"Cache-Control": cache, "X-Content-Type-Options": "nosniff"},
    )


@router.put("/profile/photo/{slot}")
async def put_photo(
    slot: str,
    request: Request,
    session: SessionDep,
    clock: ClockDep,
    offset_x: Annotated[int, Query(ge=-1000, le=1000)] = 0,
    offset_y: Annotated[int, Query(ge=-1000, le=1000)] = 0,
    scale: Annotated[int, Query(ge=1000, le=5000)] = 1000,
    width: Annotated[int | None, Query(ge=1, le=4096)] = None,
    height: Annotated[int | None, Query(ge=1, le=4096)] = None,
    cutout: Annotated[bool, Query()] = False,
) -> photo.PhotoOut:
    """Save the picture of a slot (`front`, `back` or `side`): the request body is the image (JPEG,
    PNG or WebP by its first bytes, at most 1,000,000 bytes, re-encoded by the browser) and
    `width` and `height` are its size in pixels. The placement is `offset_x`, `offset_y`
    (thousandths of the head's width and height) and `scale` (thousandths). `cutout` marks a
    picture with transparency that replaces the drawn head (never a JPEG). An empty body keeps the
    saved picture, its size and its cut-out flag, and changes only the placement."""
    photo.valid_slot(slot)
    require_file_type(request)
    data = bytearray()
    async for chunk in request.stream():
        data.extend(chunk)
        if len(data) > photo.MAX_BYTES:
            raise AppError(413, "file_too_large", "The image is larger than 1,000,000 bytes")
    return await photo.put_photo(
        session, slot, bytes(data), offset_x, offset_y, scale, width, height, cutout, clock()
    )


@router.delete("/profile/photo/{slot}", status_code=204)
async def delete_photo(slot: str, session: SessionDep) -> Response:
    await photo.delete_photo(session, slot)
    return Response(status_code=204)


@router.get("/body-weight")
async def list_body_weights(
    session: SessionDep,
    start: Annotated[date | None, Query(alias="from")] = None,
    end: Annotated[date | None, Query(alias="to")] = None,
    limit: Annotated[int, Query()] = service.DEFAULT_WEIGHTS,
) -> BodyWeightsOut:
    """The body-weight log, newest day first."""
    rows = await service.list_body_weights(session, start, end, limit)
    return BodyWeightsOut(weights=[BodyWeightOut.model_validate(row) for row in rows])


@router.post("/body-weight", status_code=201)
async def put_body_weight(
    body: BodyWeightIn, session: SessionDep, clock: ClockDep, response: Response
) -> BodyWeightOut:
    """Set the weight of a day (grams): 201 for a new day, 200 when it replaces one."""
    row, created = await service.put_body_weight(session, body, clock())
    if not created:
        response.status_code = 200
    return BodyWeightOut.model_validate(row)


@router.delete("/body-weight/{day}", status_code=204)
async def delete_body_weight(day: str, session: SessionDep) -> Response:
    await service.delete_body_weight(session, service.parse_day(day))
    return Response(status_code=204)


@router.get("/body-composition")
async def list_body_compositions(
    session: SessionDep,
    zone: ZoneDep,
    start: Annotated[date | None, Query(alias="from")] = None,
    end: Annotated[date | None, Query(alias="to")] = None,
    limit: Annotated[int, Query()] = composition.DEFAULT_LIMIT,
) -> CompositionsOut:
    """Every scale measurement, newest first (several a day are kept)."""
    rows = await composition.list_compositions(session, start, end, limit)
    return CompositionsOut(measurements=[CompositionOut.from_row(row, zone) for row in rows])


@router.get("/body-composition/latest")
async def latest_body_composition(session: SessionDep, zone: ZoneDep) -> CompositionOut:
    """The newest measurement (404 when there is none)."""
    return CompositionOut.from_row(await composition.latest_composition(session), zone)


@router.put("/body-composition/{day}/{clock}", status_code=201)
async def put_body_composition(
    day: str,
    clock: str,
    body: CompositionIn,
    session: SessionDep,
    now: ClockDep,
    zone: ZoneDep,
    response: Response,
) -> CompositionOut:
    """Set the measurement taken on a day at `HH:MM` (the owner's zone; it replaces that
    measurement whole): 201 for a new one, 200 when it replaces one. A weight also sets the
    day's body-weight entry when it is the day's latest measurement with a weight."""
    row, created = await composition.put_composition(
        session, composition.parse_day(day), composition.parse_time(clock), body, now(), zone
    )
    if not created:
        response.status_code = 200
    return CompositionOut.from_row(row, zone)


@router.delete("/body-composition/{day}/{clock}", status_code=204)
async def delete_body_composition(
    day: str, clock: str, session: SessionDep, zone: ZoneDep
) -> Response:
    await composition.delete_composition(
        session, composition.parse_day(day), composition.parse_time(clock), zone
    )
    return Response(status_code=204)


@router.get("/body-measurements")
async def list_body_measurements(
    session: SessionDep,
    start: Annotated[date | None, Query(alias="from")] = None,
    end: Annotated[date | None, Query(alias="to")] = None,
    limit: Annotated[int, Query()] = measurements.DEFAULT_LIMIT,
) -> MeasurementsOut:
    """The tape measurements, newest day first."""
    rows = await measurements.list_measurements(session, start, end, limit)
    return MeasurementsOut(measurements=[MeasurementOut.from_row(row) for row in rows])


@router.get("/body-measurements/latest")
async def latest_body_measurement(session: SessionDep) -> MeasurementOut:
    """The newest day's sizes (404 when there is none)."""
    return MeasurementOut.from_row(await measurements.latest_measurement(session))


@router.put("/body-measurements/{day}", status_code=201)
async def put_body_measurement(
    day: str, body: MeasurementIn, session: SessionDep, clock: ClockDep, response: Response
) -> MeasurementOut:
    """Set the sizes of a day (it replaces the day's whole row): 201 for a new day, 200 when
    it replaces one."""
    row, created = await measurements.put_measurement(
        session, measurements.parse_day(day), body, clock()
    )
    if not created:
        response.status_code = 200
    return MeasurementOut.from_row(row)


@router.delete("/body-measurements/{day}", status_code=204)
async def delete_body_measurement(day: str, session: SessionDep) -> Response:
    await measurements.delete_measurement(session, measurements.parse_day(day))
    return Response(status_code=204)
