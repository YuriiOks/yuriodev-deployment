"""No note, title or exercise name of the gym log ever reaches a log line (at DEBUG)."""

import logging

import pytest
from mcp import Client

from tests.dashboards_support import AUTH, CRED, running
from tests.gym_support import BASE, post_workout, workout
from tests.test_dashboards_logs import everything_logged

pytestmark = pytest.mark.anyio

NOTE = "GYM-NOTE-SENTINEL-4417"
TITLE = "GYM-TITLE-SENTINEL-6032"
SETUP = "GYM-SETUP-SENTINEL-8855"
NAME = "Gym Name Sentinel 7129"
OTHER = "GYM-OTHER-SENTINEL-2260"


async def test_notes_titles_setups_and_names_stay_out_of_the_log(
    db_url, make_dashboards_app, caplog, capsys
):
    caplog.set_level(logging.DEBUG)
    app = make_dashboards_app(db_url, log_level="DEBUG", log_format="json")
    body = workout(title=TITLE, note=NOTE)
    body["entries"][0]["setup"] = SETUP
    body["entries"][0]["note"] = NOTE
    body["entries"][0]["sets"][0]["note"] = NOTE
    async with running(app, AUTH) as client, Client(app.state.mcp) as mcp:
        made = await client.post(f"{BASE}/exercises", json={"name": NAME, "note": NOTE})
        await client.post(f"{BASE}/exercises", json={"name": NAME, "note": NOTE})  # a 409
        await client.patch(f"{BASE}/exercises/gym-name-sentinel-7129", json={"note": OTHER})
        logged = await post_workout(client, body)
        await client.put(f"{BASE}/workouts/{logged['id']}", json=body)
        await client.get(f"{BASE}/workouts")
        await client.get(f"{BASE}/summary")
        rejected = await client.post(f"{BASE}/workouts", json={**body, "feel": 9, "note": NOTE})
        unknown = {"entries": [{"exercise_id": OTHER.lower(), "sets": [{"reps": 1, "note": NOTE}]}]}
        refused = await client.post(f"{BASE}/workouts", json={**body, **unknown})
        wrong_token = await client.get(f"{BASE}/summary", headers={"X-Dashboards-Token": OTHER})
        await mcp.call_tool("gym_add_exercise", {"name": NAME, "note": NOTE})
        await mcp.call_tool("gym_add_exercise", {"name": OTHER, "primary": [OTHER]})
        await mcp.call_tool(
            "gym_log_workout",
            {"day": "2026-11-20", "title": TITLE, "note": NOTE, "entries": body["entries"]},
        )
        await mcp.call_tool(
            "gym_log_workout",
            {
                "day": "2026-11-20",
                "note": NOTE,
                "entries": [
                    {"exercise_id": "crunches", "sets": [{"weight_kg": OTHER, "note": NOTE}]}
                ],
            },
        )
        await mcp.call_tool(
            "gym_log_workout",
            {"day": OTHER, "note": NOTE, "entries": [{"exercise_id": OTHER, "sets": []}]},
        )
        await mcp.call_tool("gym_workouts", {"cursor": OTHER})
        profile = {"goal": NOTE, "limitations": TITLE, "plan_strength": 2}
        await client.put(f"{BASE}/profile", json=profile)
        await client.put(f"{BASE}/profile", json={**profile, "plan_cardio": 99})  # a 422
        await client.get(f"{BASE}/profile")
        await mcp.call_tool("gym_set_profile", {"goal": OTHER, "limitations": SETUP})
        await mcp.call_tool("gym_set_profile", {"limitations": OTHER, "plan_cardio": 99})
        await mcp.call_tool("gym_profile", {})
        await client.post(
            f"{BASE}/workouts",
            json={"day": "2026-11-20", "kind": "stretch", "note": SETUP, "entries": []},
        )
        await client.delete(f"{BASE}/workouts/{logged['id']}")

    assert made.status_code == 201
    assert (rejected.status_code, refused.status_code, wrong_token.status_code) == (422, 422, 401)
    text = everything_logged(caplog, capsys)
    assert "http.request" in text  # the access lines are there: the check can see logs
    for secret in (NOTE, TITLE, SETUP, NAME, OTHER, OTHER.lower(), CRED):
        assert secret not in text, secret
