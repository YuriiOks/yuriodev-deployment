"""The gym MCP tools: kilograms converted exactly, fixed error sentences, the same data as REST."""

import json

import pytest
from mcp import Client

from tests.dashboards_support import AUTH, running, scalar
from tests.gym_support import BASE
from tests.test_dashboards_mcp import rpc

pytestmark = pytest.mark.anyio

TOOLS = {
    "gym_exercises",
    "gym_add_exercise",
    "gym_log_workout",
    "gym_workouts",
    "gym_summary",
    "gym_log_body_weight",
    "gym_log_body_composition",
    "gym_body_composition",
    "gym_log_body_measurements",
    "gym_body_measurements",
    "gym_profile",
    "gym_set_profile",
}


async def call(mcp, tool, **arguments):
    result = await mcp.call_tool(tool, arguments)
    return result.is_error, result.content[0].text


async def ok(mcp, tool, **arguments):
    failed, text = await call(mcp, tool, **arguments)
    assert not failed, text
    return json.loads(text)


def entry(*sets, exercise="chest-press-machine", **extra):
    return {"exercise_id": exercise, "sets": list(sets), **extra}


async def test_the_gym_tools_are_listed_with_the_instructions(db_url, make_dashboards_app):
    init = {
        "protocolVersion": "2025-06-18",
        "capabilities": {},
        "clientInfo": {"name": "test", "version": "1"},
    }
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client, Client(app.state.mcp) as mcp:
        listed = await mcp.list_tools()
        initialised = await rpc(client, "initialize", init)

    assert {t.name for t in listed.tools if t.name.startswith("gym_")} == TOOLS
    instructions = initialised.json()["result"]["instructions"]
    assert "Gym log" in instructions
    assert "17.5 kg is 17500" in instructions
    assert "Read-only bank data" in instructions  # the finance part is still there


async def test_kilograms_become_exact_grams_and_zero_is_a_weight(db_url, make_dashboards_app):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client, Client(app.state.mcp) as mcp:
        logged = await ok(
            mcp,
            "gym_log_workout",
            day="2026-11-20",
            title="Push",
            feel=4,
            entries=[
                entry(
                    {"weight_kg": "17.5", "reps": 12},
                    {"weight_kg": "0", "reps": 15},
                    {"weight_kg": 40, "reps": 10, "warmup": True},
                    {"weight_kg": "1,25", "reps": 20},
                    {"weight_kg": 52.5, "reps": 8},
                    {"weight_kg": "0.005", "reps": 1},
                    {"weight_g": 7000, "level": 3},
                    {"reps": 30},
                    {"weight_kg": None, "reps": 5},
                    setup="seat 4",
                ),
                entry({"level": 6, "reps": 10}, exercise="pec-fly-machine"),
            ],
        )
        over_rest = (await client.get(f"{BASE}/workouts/{logged['id']}")).json()

    first = logged["entries"][0]
    assert [(s["weight_g"], s["reps"], s["level"], s["warmup"]) for s in first["sets"]] == [
        (17500, 12, None, False),
        (0, 15, None, False),
        (40000, 10, None, True),
        (1250, 20, None, False),
        (52500, 8, None, False),
        (5, 1, None, False),
        (7000, None, 3, False),
        (None, 30, None, False),
        (None, 5, None, False),
    ]
    assert first["setup"] == "seat 4"
    assert logged["entries"][1]["sets"][0]["level"] == 6
    assert logged["day"] == "2026-11-20"
    assert logged == over_rest  # the one store behind both doors


@pytest.mark.parametrize(
    ("sets", "message"),
    [
        ([{"weight_kg": "17.5", "weight_g": 17500, "reps": 5}], "Give weight_kg or weight_g"),
        ([{"weight_kg": "1.2345", "reps": 5}], "at most three decimals"),
        ([{"weight_kg": "heavy", "reps": 5}], "weight_kg is not a number"),
        ([{"weight_kg": "NaN", "reps": 5}], "at most three decimals"),
        ([{"weight_kg": "1e999999999", "reps": 5}], "weight_kg is out of range"),
        ([{"weight_kg": True, "reps": 5}], "weight_kg must be a number or a string"),
        ([{"weight_kg": ["17"], "reps": 5}], "weight_kg must be a number or a string"),
        ([{"weight_kg": "-3", "reps": 5}], "Invalid fields: entries.0.sets.0.weight_g"),
        ([{"weight_kg": "1001"}], "Invalid fields: entries.0.sets.0.weight_g"),
        ([{"warmup": True}], "Invalid fields: entries.0.sets.0"),
        ([], "Invalid fields: entries.0.sets"),
    ],
)
async def test_a_bad_set_is_refused_with_a_sentence_that_has_no_input_in_it(
    db_url, make_dashboards_app, sets, message
):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH), Client(app.state.mcp) as mcp:
        failed, text = await call(mcp, "gym_log_workout", day="2026-11-20", entries=[entry(*sets)])

    assert failed
    assert message in text
    assert "heavy" not in text  # what was sent is never repeated
    assert await scalar(db_url, "SELECT count(*) FROM gym.workout") == 0


async def test_a_bad_workout_names_its_fields_and_an_unknown_exercise_is_refused(
    db_url, make_dashboards_app
):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH), Client(app.state.mcp) as mcp:
        bad_day = await call(mcp, "gym_log_workout", day="soon", entries=[entry({"reps": 5})])
        bad_feel = await call(
            mcp, "gym_log_workout", day="2026-11-20", feel=9, entries=[entry({"reps": 5})]
        )
        unknown = await call(
            mcp,
            "gym_log_workout",
            day="2026-11-20",
            entries=[entry({"reps": 5}, exercise="no-such-exercise")],
        )
        none = await call(mcp, "gym_log_workout", day="2026-11-20", entries=[])

    for result, message in (
        (bad_day, "Invalid fields: day"),
        (bad_feel, "Invalid fields: feel"),
        (unknown, "Unknown exercise"),
        (none, "Invalid fields: entries"),
    ):
        assert result[0] is True
        assert message in result[1]


async def test_exercises_are_added_listed_and_archived_ones_hidden(db_url, make_dashboards_app):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client, Client(app.state.mcp) as mcp:
        made = await ok(
            mcp,
            "gym_add_exercise",
            name="Smith Machine Squat",
            equipment="machine",
            primary=["quads", "glutes"],
            secondary=["hamstrings"],
            note="feet forward",
        )
        again = await call(mcp, "gym_add_exercise", name="smith machine squat")
        wrong_muscle = await call(mcp, "gym_add_exercise", name="Odd", primary=["wings"])
        wrong_kit = await call(mcp, "gym_add_exercise", name="Odd", equipment="kettle")
        both = await call(
            mcp, "gym_add_exercise", name="Odd", primary=["chest"], secondary=["chest"]
        )
        before = await ok(mcp, "gym_exercises")
        await client.patch(f"{BASE}/exercises/smith-machine-squat", json={"archived": True})
        hidden = await ok(mcp, "gym_exercises")
        shown = await ok(mcp, "gym_exercises", include_archived=True)

    assert made["id"] == "smith-machine-squat"
    assert (made["equipment"], made["per_side"], made["note"]) == ("machine", False, "feet forward")
    assert {(m["muscle"], m["role"]) for m in made["muscles"]} == {
        ("quads", "primary"),
        ("glutes", "primary"),
        ("hamstrings", "secondary"),
    }
    for result, message in (
        (again, "An exercise with this name exists"),
        (wrong_muscle, "Invalid fields: muscles.0.muscle"),
        (wrong_kit, "Invalid fields: equipment"),
        (both, "Invalid fields: muscles"),
    ):
        assert result[0] is True
        assert message in result[1]
    ids = {e["id"] for e in before["exercises"]}
    assert {"chest-press-machine", "smith-machine-squat"} <= ids
    assert "smith-machine-squat" not in {e["id"] for e in hidden["exercises"]}
    assert "smith-machine-squat" in {e["id"] for e in shown["exercises"]}
    assert len(before["muscles"]) == 25
    assert before["muscles"][0] == {"id": "chest", "group": "chest"}


async def test_workouts_and_the_summary_come_back_through_the_tools(db_url, make_dashboards_app):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client, Client(app.state.mcp) as mcp:
        for day, kilograms in (("2026-11-12", "50"), ("2026-11-19", "52.5"), ("2026-11-20", "55")):
            await ok(
                mcp,
                "gym_log_workout",
                day=day,
                entries=[entry({"weight_kg": kilograms, "reps": 8})],
            )
        newest = await ok(mcp, "gym_workouts", limit=2)
        older = await ok(mcp, "gym_workouts", limit=2, cursor=newest["next_cursor"])
        ranged = await ok(mcp, "gym_workouts", from_date="2026-11-13", to_date="2026-11-19")
        bad_cursor = await call(mcp, "gym_workouts", cursor="nonsense")
        bad_limit = await call(mcp, "gym_workouts", limit=0)
        summary = await ok(mcp, "gym_summary", weeks=2)
        bad_weeks = await call(mcp, "gym_summary", weeks=99)
        rest = (await client.get(f"{BASE}/summary", params={"weeks": 2})).json()

    assert [w["day"] for w in newest["workouts"]] == ["2026-11-20", "2026-11-19"]
    assert [w["day"] for w in older["workouts"]] == ["2026-11-12"]
    assert older["next_cursor"] is None
    assert [w["day"] for w in ranged["workouts"]] == ["2026-11-19"]
    for result, message in (
        (bad_cursor, "Invalid cursor"),
        (bad_limit, "Invalid limit"),
        (bad_weeks, "Invalid weeks"),
    ):
        assert result[0] is True
        assert message in result[1]
    assert summary == rest
    (press,) = summary["exercises"]
    assert press["best_set"]["weight_g"] == 55000
    assert [p["top_weight_g"] for p in press["series"]] == [50000, 52500, 55000]


async def test_the_body_weight_is_logged_through_the_tool_and_a_bar_through_add_exercise(
    db_url, make_dashboards_app
):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client, Client(app.state.mcp) as mcp:
        today = await ok(mcp, "gym_log_body_weight", weight_kg="78.4")
        replaced = await ok(mcp, "gym_log_body_weight", weight_kg=78.5, day="2026-11-20")
        too_light = await call(mcp, "gym_log_body_weight", weight_kg="3")
        precise = await call(mcp, "gym_log_body_weight", weight_kg="78.4321")
        bad_day = await call(mcp, "gym_log_body_weight", weight_kg="80", day="soon")
        made = await ok(mcp, "gym_add_exercise", name="Smith press", bar_kg="15.5")
        heavy_bar = await call(mcp, "gym_add_exercise", name="Heavy bar", bar_kg="500")
        rest = (await client.get(f"{BASE}/body-weight")).json()

    assert today == {"day": "2026-11-22", "weight_g": 78400}
    assert replaced == {"day": "2026-11-20", "weight_g": 78500}
    for refused, message in (
        (too_light, "Invalid fields: weight_g"),
        (precise, "at most three decimals"),
        (bad_day, "Invalid fields: day"),
        (heavy_bar, "Invalid fields: bar_g"),
    ):
        assert refused[0] is True
        assert message in refused[1]
    assert made["bar_g"] == 15500
    assert [w["day"] for w in rest["weights"]] == ["2026-11-22", "2026-11-20"]


async def test_the_profile_and_a_cardio_session_go_through_the_tools(db_url, make_dashboards_app):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client, Client(app.state.mcp) as mcp:
        empty = await ok(mcp, "gym_profile")
        saved = await ok(
            mcp,
            "gym_set_profile",
            height_mm=1750,
            goal="invented goal",
            plan_strength=3,
            limitations="invented: easy on the knees",
        )
        read = await ok(mcp, "gym_profile")
        too_many = await call(mcp, "gym_set_profile", plan_cardio=15)
        session = await ok(
            mcp, "gym_log_workout", day="2026-11-20", kind="cardio", duration_min=40, entries=[]
        )
        strength = await call(mcp, "gym_log_workout", day="2026-11-20", entries=[])
        rest = (await client.get(f"{BASE}/profile")).json()

    assert empty["plan_strength"] == 0
    assert empty["limitations"] is None
    assert saved == read == rest
    assert (saved["height_mm"], saved["plan_strength"]) == (1750, 3)
    assert too_many[0] is True
    assert "Invalid fields: plan_cardio" in too_many[1]
    assert (session["kind"], session["duration_min"], session["entries"]) == ("cardio", 40, [])
    assert strength[0] is True
    assert "Invalid fields: entries" in strength[1]
