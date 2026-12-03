"""Body-composition measurements from a bioimpedance scale (`gym.body_composition`, migration
`dashboards_0040`): one a day, every figure an optional integer (see `composition_fields` for the
units and ranges). Putting a day again replaces the whole measurement (a figure left out becomes
empty). A measurement with a weight also sets that day's body-weight entry in the same
transaction, and `service.put_body_weight` keeps a measurement's weight in step with the log, so
the two never disagree. Deleting a measurement leaves the body-weight entry alone.
"""

import datetime as dt
from collections.abc import Sequence
from typing import Any, Self

from pydantic import BaseModel, ConfigDict, Field, field_serializer, field_validator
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

    time: dt.time | None = None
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


class CompositionIn(Figures):
    """The body of `PUT /body-composition/{day}`: the day is the address, the minute is kept and
    the seconds dropped."""

    @field_validator("time")
    @classmethod
    def _minute(cls, value: dt.time | None) -> dt.time | None:
        return None if value is None else value.replace(second=0, microsecond=0, tzinfo=None)


class CompositionOut(Figures):
    model_config = ConfigDict(extra="forbid", frozen=True)

    day: dt.date
    updated_at: dt.datetime

    @field_serializer("time")
    def _clock(self, value: dt.time | None) -> str | None:
        return None if value is None else value.strftime("%H:%M")

    @classmethod
    def from_row(cls, row: BodyComposition) -> Self:
        figures = {name: getattr(row, name) for name in FIELDS}
        return cls(day=row.day, time=row.measured_time, updated_at=row.updated_at, **figures)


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
    return (await session.scalars(query.order_by(BodyComposition.day.desc()).limit(limit))).all()


@guarded
async def latest_composition(session: AsyncSession) -> BodyComposition:
    newest = select(BodyComposition).order_by(BodyComposition.day.desc()).limit(1)
    row = await session.scalar(newest)
    if row is None:
        raise _not_found()
    return row


@guarded
async def put_composition(
    session: AsyncSession, day: dt.date, body: CompositionIn, now: dt.datetime
) -> tuple[BodyComposition, bool]:
    """Set the measurement of a day; the second value is true when the day was new. A weight
    also sets the day's body-weight entry."""
    row = await session.get(BodyComposition, day)
    created = row is None
    if row is None:
        row = BodyComposition(day=day)
        session.add(row)
    for name in FIELDS:
        setattr(row, name, getattr(body, name))
    row.measured_time = body.time
    row.updated_at = now
    if body.weight_g is not None:
        metric = await session.get(BodyMetric, day)
        if metric is None:
            session.add(BodyMetric(day=day, weight_g=body.weight_g, updated_at=now))
        else:
            metric.weight_g = body.weight_g
            metric.updated_at = now
    await session.commit()
    return row, created


@guarded
async def delete_composition(session: AsyncSession, day: dt.date) -> None:
    row = await session.get(BodyComposition, day)
    if row is None:
        raise _not_found()
    await session.delete(row)
    await session.commit()
