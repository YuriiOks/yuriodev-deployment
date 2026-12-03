"""Tape measurements (`gym.body_measurement`, migration `dashboards_0041`): one row a day, every
size an optional integer number of millimetres (`composition_fields.TAPE_FIELDS`, 100 to 3000).
Putting a day again replaces the whole row (a size left out becomes empty). Nothing here judges
a size.
"""

import datetime as dt
from collections.abc import Sequence
from typing import Any, Self

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.core.errors import AppError
from src.dashboards.gym.composition import DEFAULT_LIMIT, MAX_LIMIT, parse_day
from src.dashboards.gym.composition_fields import TAPE_FIELDS, TAPE_RANGE
from src.dashboards.gym.models import BodyMeasurement
from src.dashboards.service import guarded

__all__ = [
    "DEFAULT_LIMIT",
    "MeasurementIn",
    "MeasurementOut",
    "MeasurementsOut",
    "delete_measurement",
    "latest_measurement",
    "list_measurements",
    "parse_day",
    "put_measurement",
]


def _size() -> Any:
    return Field(default=None, ge=TAPE_RANGE[0], le=TAPE_RANGE[1])


class MeasurementIn(BaseModel):
    """The body of `PUT /body-measurements/{day}`: the sizes in millimetres."""

    model_config = ConfigDict(extra="forbid")

    neck_mm: int | None = _size()
    shoulders_mm: int | None = _size()
    chest_mm: int | None = _size()
    waist_mm: int | None = _size()
    hips_mm: int | None = _size()
    left_arm_mm: int | None = _size()
    right_arm_mm: int | None = _size()
    left_forearm_mm: int | None = _size()
    right_forearm_mm: int | None = _size()
    left_thigh_mm: int | None = _size()
    right_thigh_mm: int | None = _size()
    left_calf_mm: int | None = _size()
    right_calf_mm: int | None = _size()


class MeasurementOut(MeasurementIn):
    model_config = ConfigDict(extra="forbid", frozen=True)

    day: dt.date
    updated_at: dt.datetime

    @classmethod
    def from_row(cls, row: BodyMeasurement) -> Self:
        sizes = {name: getattr(row, name) for name in TAPE_FIELDS}
        return cls(day=row.day, updated_at=row.updated_at, **sizes)


class MeasurementsOut(BaseModel):
    """Newest day first."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    measurements: list[MeasurementOut]


def _not_found() -> AppError:
    return AppError(404, "not_found", "Measurement not found")


@guarded
async def list_measurements(
    session: AsyncSession,
    start: dt.date | None,
    end: dt.date | None,
    limit: int = DEFAULT_LIMIT,
) -> Sequence[BodyMeasurement]:
    """Newest day first, at most `limit` (1..400); `from` and `to` days are both included."""
    if not 1 <= limit <= MAX_LIMIT:
        raise AppError(422, "validation_error", "Invalid limit")
    if start is not None and end is not None and start > end:
        raise AppError(422, "validation_error", "from must not be after to")
    query = select(BodyMeasurement)
    if start is not None:
        query = query.where(BodyMeasurement.day >= start)
    if end is not None:
        query = query.where(BodyMeasurement.day <= end)
    return (await session.scalars(query.order_by(BodyMeasurement.day.desc()).limit(limit))).all()


@guarded
async def latest_measurement(session: AsyncSession) -> BodyMeasurement:
    newest = select(BodyMeasurement).order_by(BodyMeasurement.day.desc()).limit(1)
    row = await session.scalar(newest)
    if row is None:
        raise _not_found()
    return row


@guarded
async def put_measurement(
    session: AsyncSession, day: dt.date, body: MeasurementIn, now: dt.datetime
) -> tuple[BodyMeasurement, bool]:
    """Set the sizes of a day; the second value is true when the day was new."""
    row = await session.get(BodyMeasurement, day)
    created = row is None
    if row is None:
        row = BodyMeasurement(day=day)
        session.add(row)
    for name in TAPE_FIELDS:
        setattr(row, name, getattr(body, name))
    row.updated_at = now
    await session.commit()
    return row, created


@guarded
async def delete_measurement(session: AsyncSession, day: dt.date) -> None:
    row = await session.get(BodyMeasurement, day)
    if row is None:
        raise _not_found()
    await session.delete(row)
    await session.commit()
