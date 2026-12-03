"""The gym tools of the MCP endpoint: compact JSON text like the other tools.

Weights are integer grams (17.5 kg is 17500). For convenience a set may carry `weight_kg` (a
string such as "17.5", or a number) instead of `weight_g`; it is converted exactly with Decimal
(at most three decimals) and never as a float. Registered by
`src.dashboards.mcp_server.build_mcp_server`, which owns the session and the error handling
(`scope`): a failure is a `ToolError` with a fixed sentence or the names of the bad fields, never
the input, so no note reaches a log.
"""

import json
from collections.abc import Callable
from contextlib import AbstractAsyncContextManager
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from typing import Any
from zoneinfo import ZoneInfo

from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from src.dashboards.gym import service
from src.dashboards.gym.schemas import (
    BodyWeightIn,
    BodyWeightOut,
    ExerciseIn,
    ExerciseOut,
    ProfileIn,
    WorkoutIn,
    WorkoutOut,
)

type Scope = Callable[[str], AbstractAsyncContextManager[tuple[AsyncSession, datetime]]]

INSTRUCTIONS = (
    " Gym log (gym_exercises, gym_add_exercise, gym_log_workout, gym_workouts, gym_summary, "
    "gym_log_body_weight, gym_profile, gym_set_profile): "
    "exercises have a slug id, an equipment kind and the muscles they work (primary or "
    "secondary); a workout is a day with exercises in order, each with its sets. Weights are "
    'integer grams (17.5 kg is 17500) or weight_kg as a string such as "17.5"; level is the '
    "machine's plate or pin number when the kilograms are not known; warmup sets are kept but "
    "never counted in the summary."
)
GRAMS_PER_KG = 1000


def _json(value: Any) -> str:
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False)


def kg_to_grams(value: Any) -> int:
    """Exact grams of a kilogram figure given as text or a number: Decimal, never float maths."""
    if isinstance(value, bool) or not isinstance(value, str | int | float):
        raise ToolError('weight_kg must be a number or a string such as "17.5"')
    try:
        kilograms = Decimal(str(value).strip().replace(",", "."))
    except InvalidOperation:
        raise ToolError("weight_kg is not a number") from None
    try:
        grams = kilograms * GRAMS_PER_KG
    except ArithmeticError:  # an exponent beyond what Decimal can hold
        raise ToolError("weight_kg is out of range") from None
    if not grams.is_finite() or grams != grams.to_integral_value():
        raise ToolError("weight_kg must have at most three decimals")
    return int(grams)


def _with_grams(entries: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The entries with every set's `weight_kg` turned into `weight_g`."""
    converted: list[dict[str, Any]] = []
    for entry in entries:
        sets: list[dict[str, Any]] = []
        for item in entry.get("sets") or []:
            fixed = dict(item)
            if "weight_kg" in fixed:
                if fixed.get("weight_g") is not None:
                    raise ToolError("Give weight_kg or weight_g, not both")
                kilograms = fixed.pop("weight_kg")
                fixed["weight_g"] = None if kilograms is None else kg_to_grams(kilograms)
            sets.append(fixed)
        converted.append({**entry, "sets": sets})
    return converted


def _bad_fields(exc: ValidationError) -> ToolError:
    places = (p["loc"] for p in exc.errors() if p.get("loc"))
    names = sorted({".".join(str(part) for part in loc) for loc in places})
    return ToolError("Invalid fields: " + ", ".join(names) if names else "Invalid arguments")


def register(server: MCPServer[Any], scope: Scope, zone: ZoneInfo) -> None:
    @server.tool(structured_output=False)
    async def gym_exercises(include_archived: bool = False) -> str:
        """List the exercise catalogue by name: id (a slug, used by gym_log_workout), equipment,
        per_side (the weight is per hand or side, like dumbbells) and the muscles each works
        (primary or secondary). Archived exercises are left out unless include_archived is true.
        Also returns the fixed list of muscles with their groups."""
        async with scope("gym_exercises") as (session, _):
            rows = await service.list_exercises(session)
            kept = [r for r in rows if include_archived or not r.archived]
            listed = [ExerciseOut.model_validate(r).model_dump(mode="json") for r in kept]
            muscles = [m.model_dump(mode="json") for m in service.muscle_catalogue()]
            return _json({"exercises": listed, "muscles": muscles})

    @server.tool(structured_output=False)
    async def gym_add_exercise(
        name: str,
        equipment: str = "other",
        per_side: bool = False,
        primary: list[str] | None = None,
        secondary: list[str] | None = None,
        note: str | None = None,
        bar_kg: str | float | None = None,
    ) -> str:
        """Add an exercise to the catalogue. The id is made from the name. equipment is machine,
        dumbbell, barbell, cable, bodyweight or other; per_side is true when the weight is per
        hand or side. primary and secondary list the muscles worked (chest, upper_chest,
        front_delts, side_delts, rear_delts, rotator_cuff, triceps, biceps, forearms, neck, traps,
        lats, upper_back (rhomboids, mid back), lower_back, abs, serratus, obliques, hip_flexors,
        glutes, abductors, quads, adductors, hamstrings, calves, shins). bar_kg is the bar's or
        lever's own weight, added once to a per-side load. Fails when the id exists."""
        refs = [{"muscle": m, "role": "primary"} for m in primary or []]
        refs += [{"muscle": m, "role": "secondary"} for m in secondary or []]
        fields = {
            "name": name,
            "equipment": equipment,
            "per_side": per_side,
            "bar_g": None if bar_kg is None else kg_to_grams(bar_kg),
            "note": note,
            "muscles": refs,
        }
        try:
            data = ExerciseIn.model_validate(fields)
        except ValidationError as exc:
            raise _bad_fields(exc) from None
        async with scope("gym_add_exercise") as (session, now):
            made = await service.create_exercise(session, data, now)
            return _json(ExerciseOut.model_validate(made).model_dump(mode="json"))

    @server.tool(structured_output=False)
    async def gym_log_workout(
        day: str,
        entries: list[dict[str, Any]],
        title: str | None = None,
        note: str | None = None,
        feel: int | None = None,
        kind: str = "strength",
        duration_min: int | None = None,
    ) -> str:
        """Log a whole workout. kind is strength (default, needs entries), stretch or cardio
        (entries may be an empty list; duration_min in minutes and the note say what was done).
        day is YYYY-MM-DD. entries is a list in order, each
        {exercise_id, setup?, feel?, note?, sets: [{weight_kg or weight_g, level?, reps?,
        warmup?, note?}]}; exercise_id comes from gym_exercises. A set needs at least one of a
        weight, a level or reps; weight_kg is a string such as "17.5" (0 is a real weight, leave
        it out for bodyweight). feel is 1 to 5, for the workout and for each entry. Returns the
        stored workout with the id of each set."""
        fields = {
            "day": day,
            "title": title,
            "note": note,
            "feel": feel,
            "kind": kind,
            "duration_min": duration_min,
            "entries": _with_grams(entries),
        }
        try:
            data = WorkoutIn.model_validate(fields)
        except ValidationError as exc:
            raise _bad_fields(exc) from None
        async with scope("gym_log_workout") as (session, now):
            made = await service.create_workout(session, data, now)
            return _json(WorkoutOut.model_validate(made).model_dump(mode="json"))

    @server.tool(structured_output=False)
    async def gym_workouts(
        from_date: date | None = None,
        to_date: date | None = None,
        limit: int = 10,
        cursor: str | None = None,
    ) -> str:
        """List workouts newest first with their exercises and sets nested (weights in grams).
        from_date and to_date are YYYY-MM-DD (both days included); limit is 1 to 100; pass the
        returned next_cursor to get the next page."""
        async with scope("gym_workouts") as (session, _):
            rows, next_cursor = await service.list_workouts(
                session, from_date, to_date, limit, cursor
            )
            shown = [WorkoutOut.model_validate(r).model_dump(mode="json") for r in rows]
            return _json({"workouts": shown, "next_cursor": next_cursor})

    @server.tool(structured_output=False)
    async def gym_summary(weeks: int = service.DEFAULT_WEEKS) -> str:
        """Progress and balance, work sets only (warmups are left out). Per exercise: last_day,
        workouts, best_set (heaviest weight, then most reps), est_1rm_g (Epley, grams, only when
        a set has a weight and 1 to 12 reps; per hand for per_side exercises) and series (a point
        per workout day: top_weight_g, top_reps, volume_g, total_reps). Per muscle: last_day,
        days_since and, per ISO week over the last `weeks` (1 to 52), half_sets (a primary
        muscle earns 2 per set, a secondary 1; divide by 2 for sets)."""
        async with scope("gym_summary") as (session, now):
            report = await service.summary(session, now.astimezone(zone).date(), weeks)
            return _json(report.model_dump(mode="json"))

    @server.tool(structured_output=False)
    async def gym_profile() -> str:
        """The owner's gym profile: height_mm, a short goal, the weekly plan (plan_strength,
        plan_stretch, plan_cardio: sessions a week) and free-text limitations (injuries, things to
        avoid). Read it before suggesting exercises; nothing is applied automatically."""
        async with scope("gym_profile") as (session, _):
            profile = await service.get_profile(session)
            return _json(profile.model_dump(mode="json"))

    @server.tool(structured_output=False)
    async def gym_set_profile(
        height_mm: int | None = None,
        goal: str | None = None,
        plan_strength: int = 0,
        plan_stretch: int = 0,
        plan_cardio: int = 0,
        limitations: str | None = None,
    ) -> str:
        """Replace the whole gym profile: whatever is left out is cleared (texts) or zero (plan).
        height_mm 500 to 2500, goal up to 200 characters, plan_* 0 to 14 sessions a week,
        limitations up to 1000 characters."""
        fields = {
            "height_mm": height_mm,
            "goal": goal,
            "plan_strength": plan_strength,
            "plan_stretch": plan_stretch,
            "plan_cardio": plan_cardio,
            "limitations": limitations,
        }
        try:
            data = ProfileIn.model_validate(fields)
        except ValidationError as exc:
            raise _bad_fields(exc) from None
        async with scope("gym_set_profile") as (session, now):
            saved = await service.put_profile(session, data, now)
            return _json(saved.model_dump(mode="json"))

    @server.tool(structured_output=False)
    async def gym_log_body_weight(weight_kg: str | float, day: str | None = None) -> str:
        """Log the owner's body weight in kilograms (a string such as "78.4" or a number, at most
        three decimals, 20 to 500 kg) for a day (YYYY-MM-DD, default today). A day already logged
        is replaced. The latest weight on or before a workout day is the load of bodyweight
        exercises in the summary's volume figures."""
        grams = kg_to_grams(weight_kg)
        async with scope("gym_log_body_weight") as (session, now):
            fields = {"day": day or now.astimezone(zone).date().isoformat(), "weight_g": grams}
            try:
                data = BodyWeightIn.model_validate(fields)
            except ValidationError as exc:
                raise _bad_fields(exc) from None
            row, _ = await service.put_body_weight(session, data, now)
            return _json(BodyWeightOut.model_validate(row).model_dump(mode="json"))
