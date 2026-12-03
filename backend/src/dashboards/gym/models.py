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
    LargeBinary,
    MetaData,
    SmallInteger,
    String,
    Text,
    Uuid,
    false,
    func,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

from src.dashboards.gym.composition_fields import RANGES, SOURCES, TAPE_FIELDS, TAPE_RANGE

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
            "'quads', 'hamstrings', 'calves', 'adductors', 'upper_chest', 'serratus', 'neck', "
            "'traps', 'rotator_cuff', 'hip_flexors', 'abductors', 'shins')",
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
        CheckConstraint("kind IN ('strength', 'stretch', 'cardio')", name="ck_workout_kind"),
        CheckConstraint("duration_min BETWEEN 1 AND 1440", name="ck_workout_duration"),
        Index("ix_workout_day", "day"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    day: Mapped[date] = mapped_column(Date, nullable=False)
    title: Mapped[str | None] = mapped_column(String(80), nullable=True)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    feel: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    kind: Mapped[str] = mapped_column(String(8), nullable=False, server_default="strength")
    duration_min: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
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


class ProfilePhoto(GymBase):
    """The owner's photo for the figure's head, one row per slot (`front` is drawn on the 2D
    figure, `side` is kept for a later 3D projection). The bytes are what the browser re-encoded
    (JPEG, PNG or WebP, at most 1,000,000 bytes); the placement is integers: `offset_x` and
    `offset_y` in thousandths of the head's width and height, `scale` in thousandths (1000 is the
    photo just covering the head). Never logged, never in an MCP answer."""

    __tablename__ = "profile_photo"
    __table_args__ = (
        CheckConstraint("slot IN ('front', 'back', 'side')", name="ck_profile_photo_slot"),
        CheckConstraint(
            "width BETWEEN 1 AND 4096 AND height BETWEEN 1 AND 4096", name="ck_profile_photo_dims"
        ),
        CheckConstraint(
            "NOT cutout OR content_type IN ('image/png', 'image/webp')",
            name="ck_profile_photo_cutout",
        ),
        CheckConstraint(
            "content_type IN ('image/jpeg', 'image/png', 'image/webp')",
            name="ck_profile_photo_type",
        ),
        CheckConstraint("octet_length(data) BETWEEN 1 AND 1000000", name="ck_profile_photo_size"),
        CheckConstraint(
            "offset_x BETWEEN -1000 AND 1000 AND offset_y BETWEEN -1000 AND 1000",
            name="ck_profile_photo_offset",
        ),
        CheckConstraint("scale BETWEEN 1000 AND 5000", name="ck_profile_photo_scale"),
    )

    slot: Mapped[str] = mapped_column(String(5), primary_key=True)
    content_type: Mapped[str] = mapped_column(String(10), nullable=False)
    data: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    offset_x: Mapped[int] = mapped_column(SmallInteger, nullable=False, server_default="0")
    offset_y: Mapped[int] = mapped_column(SmallInteger, nullable=False, server_default="0")
    scale: Mapped[int] = mapped_column(SmallInteger, nullable=False, server_default="1000")
    width: Mapped[int] = mapped_column(SmallInteger, nullable=False, server_default="1")
    height: Mapped[int] = mapped_column(SmallInteger, nullable=False, server_default="1")
    cutout: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=false())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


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


class BodyComposition(GymBase):
    """One bioimpedance-scale measurement, keyed by the instant it was taken (several a day are
    kept). `day` is that instant's date in the owner's zone, `source` says where it came from.
    Every figure is an integer (see `composition_fields`) and optional; migration
    `dashboards_0040`."""

    __tablename__ = "body_composition"
    __table_args__ = (
        CheckConstraint(
            "source IN (" + ", ".join(f"'{name}'" for name in SOURCES) + ")",
            name="ck_body_composition_source",
        ),
        Index("ix_body_composition_day", "day", "measured_at"),
        *(
            CheckConstraint(f"{name} BETWEEN {low} AND {high}", name=f"ck_body_composition_{name}")
            for name, (low, high) in RANGES.items()
        ),
    )

    measured_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), primary_key=True)
    day: Mapped[date] = mapped_column(Date, nullable=False)
    source: Mapped[str] = mapped_column(String(10), nullable=False, server_default="manual")
    weight_g: Mapped[int | None] = mapped_column(Integer, nullable=True)
    fat_mass_g: Mapped[int | None] = mapped_column(Integer, nullable=True)
    fat_pm: Mapped[int | None] = mapped_column(Integer, nullable=True)
    skeletal_muscle_g: Mapped[int | None] = mapped_column(Integer, nullable=True)
    muscle_g: Mapped[int | None] = mapped_column(Integer, nullable=True)
    fat_free_g: Mapped[int | None] = mapped_column(Integer, nullable=True)
    water_g: Mapped[int | None] = mapped_column(Integer, nullable=True)
    protein_g: Mapped[int | None] = mapped_column(Integer, nullable=True)
    bone_g: Mapped[int | None] = mapped_column(Integer, nullable=True)
    visceral_fat: Mapped[int | None] = mapped_column(Integer, nullable=True)
    bmr_kcal: Mapped[int | None] = mapped_column(Integer, nullable=True)
    subcutaneous_fat_pm: Mapped[int | None] = mapped_column(Integer, nullable=True)
    smi_x100: Mapped[int | None] = mapped_column(Integer, nullable=True)
    metabolic_age: Mapped[int | None] = mapped_column(Integer, nullable=True)
    whr_x100: Mapped[int | None] = mapped_column(Integer, nullable=True)
    score: Mapped[int | None] = mapped_column(Integer, nullable=True)
    left_arm_fat_g: Mapped[int | None] = mapped_column(Integer, nullable=True)
    left_arm_muscle_g: Mapped[int | None] = mapped_column(Integer, nullable=True)
    right_arm_fat_g: Mapped[int | None] = mapped_column(Integer, nullable=True)
    right_arm_muscle_g: Mapped[int | None] = mapped_column(Integer, nullable=True)
    trunk_fat_g: Mapped[int | None] = mapped_column(Integer, nullable=True)
    trunk_muscle_g: Mapped[int | None] = mapped_column(Integer, nullable=True)
    left_leg_fat_g: Mapped[int | None] = mapped_column(Integer, nullable=True)
    left_leg_muscle_g: Mapped[int | None] = mapped_column(Integer, nullable=True)
    right_leg_fat_g: Mapped[int | None] = mapped_column(Integer, nullable=True)
    right_leg_muscle_g: Mapped[int | None] = mapped_column(Integer, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class BodyMeasurement(GymBase):
    """Tape sizes of one day, whole millimetres, every one optional (see `TAPE_FIELDS`); one row
    a day, a second put of the day replaces it. Migration `dashboards_0041`."""

    __tablename__ = "body_measurement"
    __table_args__ = tuple(
        CheckConstraint(
            f"{name} BETWEEN {TAPE_RANGE[0]} AND {TAPE_RANGE[1]}",
            name=f"ck_body_measurement_{name}",
        )
        for name in TAPE_FIELDS
    )

    day: Mapped[date] = mapped_column(Date, primary_key=True)
    neck_mm: Mapped[int | None] = mapped_column(Integer, nullable=True)
    shoulders_mm: Mapped[int | None] = mapped_column(Integer, nullable=True)
    chest_mm: Mapped[int | None] = mapped_column(Integer, nullable=True)
    waist_mm: Mapped[int | None] = mapped_column(Integer, nullable=True)
    hips_mm: Mapped[int | None] = mapped_column(Integer, nullable=True)
    left_arm_mm: Mapped[int | None] = mapped_column(Integer, nullable=True)
    right_arm_mm: Mapped[int | None] = mapped_column(Integer, nullable=True)
    left_forearm_mm: Mapped[int | None] = mapped_column(Integer, nullable=True)
    right_forearm_mm: Mapped[int | None] = mapped_column(Integer, nullable=True)
    left_thigh_mm: Mapped[int | None] = mapped_column(Integer, nullable=True)
    right_thigh_mm: Mapped[int | None] = mapped_column(Integer, nullable=True)
    left_calf_mm: Mapped[int | None] = mapped_column(Integer, nullable=True)
    right_calf_mm: Mapped[int | None] = mapped_column(Integer, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class Profile(GymBase):
    """The owner's profile: one row at most (`id` is always 1). `goal` and `limitations` are free
    text, treated like notes (never logged)."""

    __tablename__ = "profile"
    __table_args__ = (
        CheckConstraint("id = 1", name="ck_profile_single"),
        CheckConstraint("height_mm BETWEEN 500 AND 2500", name="ck_profile_height"),
        CheckConstraint(
            "plan_strength BETWEEN 0 AND 14 AND plan_stretch BETWEEN 0 AND 14 "
            "AND plan_cardio BETWEEN 0 AND 14",
            name="ck_profile_plan",
        ),
    )

    id: Mapped[int] = mapped_column(SmallInteger, primary_key=True, default=1)
    height_mm: Mapped[int | None] = mapped_column(Integer, nullable=True)
    goal: Mapped[str | None] = mapped_column(String(200), nullable=True)
    plan_strength: Mapped[int] = mapped_column(SmallInteger, nullable=False, server_default="0")
    plan_stretch: Mapped[int] = mapped_column(SmallInteger, nullable=False, server_default="0")
    plan_cardio: Mapped[int] = mapped_column(SmallInteger, nullable=False, server_default="0")
    limitations: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
