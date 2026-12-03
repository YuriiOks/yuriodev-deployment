"""Body-composition measurements from a bioimpedance scale (`gym.body_composition`, migration
`dashboards_0040`): every measurement is kept, keyed by the instant it was taken (day and
minute in the owner's zone), so a scale used up to three times a day, or an automatic import
later, adds rows instead of replacing the day. Every figure is an optional integer (see
`composition_fields` for the units and ranges); `source` is manual, upload or import. Putting
the same minute again replaces that measurement whole (a figure left out becomes empty). The page
shows the latest measurement of a day. A measurement with a weight sets that day's body-weight
entry in the same transaction when it is the day's latest one with a weight, and
`service.put_body_weight` keeps that latest measurement's weight in step with the log, so the two
never disagree. Deleting a measurement leaves the body-weight entry alone.
"""

import datetime as dt
import re
from collections.abc import Sequence
from typing import Any, Literal, Self
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ConfigDict, Field, field_serializer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.core.errors import AppError
from src.dashboards.gym.composition_fields import FIELDS, RANGES
from src.dashboards.gym.models import BodyComposition, BodyMetric
from src.dashboards.gym.schemas import FIRST_DAY, LAST_DAY
from src.dashboards.service import guarded

DEFAULT_LIMIT = 120
MAX_LIMIT = 400


def _figure(name: str) -> Any:
    low, high = RANGES[name]
    return Field(default=None, ge=low, le=high)


class Figures(BaseModel):
    """The figures of one measurement; the units are in `composition_fields`."""

    model_config = ConfigDict(extra="forbid")

    weight_g: int | None = _figure("weight_g")
    fat_mass_g: int | None = _figure("fat_mass_g")
    fat_pm: int | None = _figure("fat_pm")
    skeletal_muscle_g: int | None = _figure("skeletal_muscle_g")
    muscle_g: int | None = _figure("muscle_g")
    fat_free_g: int | None = _figure("fat_free_g")
    water_g: int | None = _figure("water_g")
    protein_g: int | None = _figure("protein_g")
    bone_g: int | None = _figure("bone_g")
    visceral_fat: int | None = _figure("visceral_fat")
    bmr_kcal: int | None = _figure("bmr_kcal")
    subcutaneous_fat_pm: int | None = _figure("subcutaneous_fat_pm")
    smi_x100: int | None = _figure("smi_x100")
    metabolic_age: int | None = _figure("metabolic_age")
    whr_x100: int | None = _figure("whr_x100")
    score: int | None = _figure("score")
    left_arm_fat_g: int | None = _figure("left_arm_fat_g")
    left_arm_muscle_g: int | None = _figure("left_arm_muscle_g")
    right_arm_fat_g: int | None = _figure("right_arm_fat_g")
    right_arm_muscle_g: int | None = _figure("right_arm_muscle_g")
    trunk_fat_g: int | None = _figure("trunk_fat_g")
    trunk_muscle_g: int | None = _figure("trunk_muscle_g")
    left_leg_fat_g: int | None = _figure("left_leg_fat_g")
    left_leg_muscle_g: int | None = _figure("left_leg_muscle_g")
    right_leg_fat_g: int | None = _figure("right_leg_fat_g")
    right_leg_muscle_g: int | None = _figure("right_leg_muscle_g")


Source = Literal["manual", "upload", "import"]


class CompositionIn(Figures):
    """The body of `PUT /body-composition/{day}/{time}`: the day and the minute are the address."""

    source: Source = "manual"


class CompositionOut(Figures):
    model_config = ConfigDict(extra="forbid", frozen=True)

    day: dt.date
    time: dt.time
    measured_at: dt.datetime
    source: Source
    updated_at: dt.datetime

    @field_serializer("time")
    def _clock(self, value: dt.time) -> str:
        return value.strftime("%H:%M")

    @classmethod
    def from_row(cls, row: BodyComposition, zone: ZoneInfo) -> Self:
        figures = {name: getattr(row, name) for name in FIELDS}
        return cls(
            day=row.day,
            time=row.measured_at.astimezone(zone).time().replace(tzinfo=None),
            measured_at=row.measured_at,
            source=row.source,  # type: ignore[arg-type]
            updated_at=row.updated_at,
            **figures,
        )


class CompositionsOut(BaseModel):
    """Newest day first."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    measurements: list[CompositionOut]


def _not_found() -> AppError:
    return AppError(404, "not_found", "Measurement not found")


def parse_day(raw: str) -> dt.date:
    """A day from an address: a malformed one is 404, one out of range 422."""
    try:
        day = dt.date.fromisoformat(raw)
    except ValueError:
        raise _not_found() from None
    if not FIRST_DAY <= day < LAST_DAY:
        raise AppError(422, "validation_error", "day out of range")
    return day


CLOCK = re.compile(r"([01]\d|2[0-3]):([0-5]\d)")


def parse_time(raw: str) -> dt.time:
    """A minute of the day from an address (`HH:MM`); anything else is 404."""
    found = CLOCK.fullmatch(raw)
    if found is None:
        raise _not_found()
    return dt.time(int(found[1]), int(found[2]))


def instant(day: dt.date, clock: dt.time, zone: ZoneInfo) -> dt.datetime:
    """The moment a day and minute in the owner's zone name, as UTC."""
    return dt.datetime.combine(day, clock, tzinfo=zone).astimezone(dt.UTC)


@guarded
async def list_compositions(
    session: AsyncSession,
    start: dt.date | None,
    end: dt.date | None,
    limit: int = DEFAULT_LIMIT,
) -> Sequence[BodyComposition]:
    """Newest day first, at most `limit` (1..400); `from` and `to` days are both included."""
    if not 1 <= limit <= MAX_LIMIT:
        raise AppError(422, "validation_error", "Invalid limit")
    if start is not None and end is not None and start > end:
        raise AppError(422, "validation_error", "from must not be after to")
    query = select(BodyComposition)
    if start is not None:
        query = query.where(BodyComposition.day >= start)
    if end is not None:
        query = query.where(BodyComposition.day <= end)
    newest_first = query.order_by(BodyComposition.measured_at.desc()).limit(limit)
    return (await session.scalars(newest_first)).all()


@guarded
async def latest_composition(session: AsyncSession) -> BodyComposition:
    newest = select(BodyComposition).order_by(BodyComposition.measured_at.desc()).limit(1)
    row = await session.scalar(newest)
    if row is None:
        raise _not_found()
    return row


@guarded
async def put_composition(
    session: AsyncSession,
    day: dt.date,
    clock: dt.time,
    body: CompositionIn,
    now: dt.datetime,
    zone: ZoneInfo,
) -> tuple[BodyComposition, bool]:
    """Set the measurement taken at a day and minute; the second value is true when it was new.
    A weight also sets the day's body-weight entry when this is the day's latest measurement
    with a weight."""
    at = instant(day, clock, zone)
    row = await session.get(BodyComposition, at)
    created = row is None
    if row is None:
        row = BodyComposition(measured_at=at)
        session.add(row)
    for name in FIELDS:
        setattr(row, name, getattr(body, name))
    row.day = day
    row.source = body.source
    row.updated_at = now
    if body.weight_g is not None:
        await session.flush()
        if await latest_weighed_at(session, day) == at:
            metric = await session.get(BodyMetric, day)
            if metric is None:
                session.add(BodyMetric(day=day, weight_g=body.weight_g, updated_at=now))
            else:
                metric.weight_g = body.weight_g
                metric.updated_at = now
    await session.commit()
    return row, created


async def latest_weighed_at(session: AsyncSession, day: dt.date) -> dt.datetime | None:
    """When the day's latest measurement with a weight was taken."""
    return await session.scalar(
        select(BodyComposition.measured_at)
        .where(BodyComposition.day == day, BodyComposition.weight_g.is_not(None))
        .order_by(BodyComposition.measured_at.desc())
        .limit(1)
    )


@guarded
async def delete_composition(
    session: AsyncSession, day: dt.date, clock: dt.time, zone: ZoneInfo
) -> None:
    row = await session.get(BodyComposition, instant(day, clock, zone))
    if row is None:
        raise _not_found()
    await session.delete(row)
    await session.commit()
