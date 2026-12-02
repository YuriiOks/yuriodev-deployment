"""The tables of the `gym` schema, as migration `dashboards_0028` creates them.

Its own declarative base and metadata (schema `gym`), so nothing here is ever in
`src.dashboards.models.Base`. A weight is an integer number of grams (17.5 kg is 17500, 0 is a
real weight, null is bodyweight or unknown), never a float. Constraint names are written out like
the finance tables': keep this file and the migration in step by hand.
"""

import uuid
from datetime import date, datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    MetaData,
    SmallInteger,
    String,
    Text,
    Uuid,
    false,
    func,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

SCHEMA = "gym"


class GymBase(DeclarativeBase):
    metadata = MetaData(schema=SCHEMA)


class Exercise(GymBase):
    __tablename__ = "exercise"
    __table_args__ = (
        CheckConstraint("id ~ '^[a-z0-9][a-z0-9-]{0,30}$'", name="ck_exercise_id"),
        CheckConstraint("bar_g >= 0 AND bar_g <= 100000", name="ck_exercise_bar"),
        CheckConstraint(
            "equipment IN ('machine', 'dumbbell', 'barbell', 'cable', 'bodyweight', 'other')",
            name="ck_exercise_equipment",
        ),
    )

    id: Mapped[str] = mapped_column(String(31), primary_key=True)
    name: Mapped[str] = mapped_column(String(60), nullable=False)
    equipment: Mapped[str] = mapped_column(String(12), nullable=False, server_default="other")
    per_side: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=false())
    note: Mapped[str | None] = mapped_column(String(500), nullable=True)
    archived: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=false())
    bar_g: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    muscles: Mapped[list[ExerciseMuscle]] = relationship(
        lazy="selectin", order_by="ExerciseMuscle.muscle", cascade="all, delete-orphan"
    )


class ExerciseMuscle(GymBase):
    __tablename__ = "exercise_muscle"
    __table_args__ = (
        CheckConstraint("role IN ('primary', 'secondary')", name="ck_exercise_muscle_role"),
        CheckConstraint(
            "muscle IN ('chest', 'front_delts', 'side_delts', 'rear_delts', 'triceps', 'biceps', "
            "'forearms', 'lats', 'upper_back', 'lower_back', 'abs', 'obliques', 'glutes', "
            "'quads', 'hamstrings', 'calves', 'adductors')",
            name="ck_exercise_muscle_muscle",
        ),
    )

    exercise_id: Mapped[str] = mapped_column(
        ForeignKey(f"{SCHEMA}.exercise.id", ondelete="CASCADE"), primary_key=True
    )
    muscle: Mapped[str] = mapped_column(String(16), primary_key=True)
    role: Mapped[str] = mapped_column(String(9), nullable=False)


class Workout(GymBase):
    __tablename__ = "workout"
    __table_args__ = (
        CheckConstraint("feel BETWEEN 1 AND 5", name="ck_workout_feel"),
        Index("ix_workout_day", "day"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    day: Mapped[date] = mapped_column(Date, nullable=False)
    title: Mapped[str | None] = mapped_column(String(80), nullable=True)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    feel: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    entries: Mapped[list[Entry]] = relationship(
        lazy="selectin", order_by="Entry.position", cascade="all, delete-orphan"
    )


class Entry(GymBase):
    """One exercise inside a workout."""

    __tablename__ = "entry"
    __table_args__ = (
        CheckConstraint("feel BETWEEN 1 AND 5", name="ck_entry_feel"),
        Index("ix_entry_workout", "workout_id"),
        Index("ix_entry_exercise", "exercise_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    workout_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey(f"{SCHEMA}.workout.id", ondelete="CASCADE"), nullable=False
    )
    exercise_id: Mapped[str] = mapped_column(ForeignKey(f"{SCHEMA}.exercise.id"), nullable=False)
    position: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    setup: Mapped[str | None] = mapped_column(String(200), nullable=True)
    feel: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    exercise: Mapped[Exercise] = relationship(lazy="selectin")
    sets: Mapped[list[SetRow]] = relationship(
        lazy="selectin", order_by="SetRow.position", cascade="all, delete-orphan"
    )


class SetRow(GymBase):
    """One set (table `gym.set`). A weight is grams; `level` is the stack's plate or pin number
    when the kilograms are not known."""

    __tablename__ = "set"
    __table_args__ = (
        Index("ix_set_entry", "entry_id"),
        CheckConstraint("weight_g >= 0", name="ck_set_weight"),
        CheckConstraint("level >= 0", name="ck_set_level"),
        CheckConstraint("reps >= 0", name="ck_set_reps"),
        CheckConstraint(
            "weight_g IS NOT NULL OR level IS NOT NULL OR reps IS NOT NULL", name="ck_set_present"
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    entry_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey(f"{SCHEMA}.entry.id", ondelete="CASCADE"), nullable=False
    )
    position: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    weight_g: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    level: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    reps: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    warmup: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=false())
    note: Mapped[str | None] = mapped_column(String(200), nullable=True)


class BodyMetric(GymBase):
    """The owner's body weight on a day (one row per day, grams)."""

    __tablename__ = "body_metric"
    __table_args__ = (
        CheckConstraint("weight_g BETWEEN 20000 AND 500000", name="ck_body_metric_weight"),
    )

    day: Mapped[date] = mapped_column(Date, primary_key=True)
    weight_g: Mapped[int] = mapped_column(Integer, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
