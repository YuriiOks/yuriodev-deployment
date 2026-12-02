"""The gym's body-weight log, a bar's own weight and one muscle's detail, over REST.

Runs against a real Postgres like `test_gym_api.py`; "today" is 22 November 2026. Every weight and
workout is invented.
"""

import pytest

from tests.dashboards_support import AUTH, running
from tests.gym_support import BASE, post_workout, workout

pytestmark = pytest.mark.anyio


def weight(day, grams):
    return {"day": day, "weight_g": grams}


async def test_the_body_weight_is_logged_replaced_listed_and_deleted(db_url, make_dashboards_app):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client:
        first = await client.post(f"{BASE}/body-weight", json=weight("2026-11-10", 80400))
        again = await client.post(f"{BASE}/body-weight", json=weight("2026-11-10", 80000))
        await client.post(f"{BASE}/body-weight", json=weight("2026-11-18", 79600))
        await client.post(f"{BASE}/body-weight", json=weight("2026-10-01", 82000))
        listed = (await client.get(f"{BASE}/body-weight")).json()
        window = (
            await client.get(f"{BASE}/body-weight", params={"from": "2026-11-01", "limit": 1})
        ).json()
        both = {"from": "2026-11-01", "to": "2026-11-10"}
        ranged = (await client.get(f"{BASE}/body-weight", params=both)).json()
        gone = await client.delete(f"{BASE}/body-weight/2026-11-10")
        missing = await client.delete(f"{BASE}/body-weight/2026-11-10")
        bad_day = await client.delete(f"{BASE}/body-weight/not-a-day")
        left = (await client.get(f"{BASE}/body-weight")).json()

    assert (first.status_code, first.json()) == (201, {"day": "2026-11-10", "weight_g": 80400})
    assert (again.status_code, again.json()["weight_g"]) == (200, 80000)
    assert [w["day"] for w in listed["weights"]] == ["2026-11-18", "2026-11-10", "2026-10-01"]
    assert [w["weight_g"] for w in listed["weights"]] == [79600, 80000, 82000]
    assert [w["day"] for w in window["weights"]] == ["2026-11-18"]
    assert [w["day"] for w in ranged["weights"]] == ["2026-11-10"]
    assert (gone.status_code, missing.status_code, bad_day.status_code) == (204, 404, 404)
    assert [w["day"] for w in left["weights"]] == ["2026-11-18", "2026-10-01"]


async def test_a_bad_body_weight_or_query_is_refused(db_url, make_dashboards_app):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client:
        answers = [
            await client.post(f"{BASE}/body-weight", json=weight("2026-11-10", 19999)),
            await client.post(f"{BASE}/body-weight", json=weight("2026-11-10", 500001)),
            await client.post(f"{BASE}/body-weight", json=weight("1999-01-01", 80000)),
            await client.post(f"{BASE}/body-weight", json={"day": "2026-11-10"}),
            await client.post(
                f"{BASE}/body-weight", json={**weight("2026-11-10", 80000), "extra": 1}
            ),
            await client.get(f"{BASE}/body-weight", params={"limit": 0}),
            await client.get(f"{BASE}/body-weight", params={"limit": 401}),
            await client.get(
                f"{BASE}/body-weight", params={"from": "2026-11-10", "to": "2026-11-01"}
            ),
        ]

    assert [a.status_code for a in answers] == [422] * 8


async def test_a_bar_weight_is_set_cleared_and_checked(db_url, make_dashboards_app):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client:
        created = await client.post(
            f"{BASE}/exercises", json={"name": "Sled press", "per_side": True, "bar_g": 45000}
        )
        plain = await client.post(f"{BASE}/exercises", json={"name": "Plain press"})
        set_ = await client.patch(f"{BASE}/exercises/barbell-bench-press", json={"bar_g": 20000})
        kept = await client.patch(f"{BASE}/exercises/barbell-bench-press", json={"note": "x"})
        cleared = await client.patch(f"{BASE}/exercises/barbell-bench-press", json={"bar_g": None})
        too_heavy = await client.patch(
            f"{BASE}/exercises/barbell-bench-press", json={"bar_g": 100001}
        )
        negative = await client.post(f"{BASE}/exercises", json={"name": "Neg", "bar_g": -1})

    assert created.json()["bar_g"] == 45000
    assert plain.json()["bar_g"] is None
    assert set_.json()["bar_g"] == 20000
    assert kept.json()["bar_g"] == 20000  # not sent: not changed
    assert cleared.json()["bar_g"] is None
    assert (too_heavy.status_code, negative.status_code) == (422, 422)


async def test_the_summary_uses_the_bar_and_the_body_weight(db_url, make_dashboards_app):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client:
        await client.patch(f"{BASE}/exercises/dumbbell-biceps-curl", json={"bar_g": 1000})
        await client.post(f"{BASE}/body-weight", json=weight("2026-11-01", 80000))
        await client.post(f"{BASE}/body-weight", json=weight("2026-11-21", 79000))
        await post_workout(
            client,
            {
                "day": "2026-11-20",
                "entries": [
                    {"exercise_id": "pull-ups", "sets": [{"reps": 8}, {"reps": 6}]},
                    {
                        "exercise_id": "dumbbell-biceps-curl",
                        "sets": [{"weight_g": 10000, "reps": 10}],
                    },
                    {"exercise_id": "pec-fly-machine", "sets": [{"level": 4, "reps": 10}]},
                    {"exercise_id": "pec-fly-machine", "sets": [{"level": 7, "reps": 8}]},
                ],
            },
        )
        summary = (await client.get(f"{BASE}/summary")).json()

    by_id = {e["id"]: e for e in summary["exercises"]}
    pull = by_id["pull-ups"]["series"][0]
    assert (pull["volume_g"], pull["body_weight_g"]) == (80000 * 14, 80000)
    curl = by_id["dumbbell-biceps-curl"]
    assert curl["bar_g"] == 1000
    assert curl["series"][0]["volume_g"] == (2 * 10000 + 1000) * 10
    assert curl["series"][0]["body_weight_g"] is None
    fly = by_id["pec-fly-machine"]
    assert fly["best_set"]["level"] == 7
    assert fly["series"][0]["top_level"] == 7


async def test_a_muscle_has_its_weeks_and_the_latest_sets_of_its_exercises(
    db_url, make_dashboards_app
):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client:
        await post_workout(client, workout("2026-11-12"))
        await post_workout(client, workout("2026-11-19"))
        detail = (await client.get(f"{BASE}/muscles/chest")).json()
        short = (await client.get(f"{BASE}/muscles/chest", params={"weeks": 2})).json()
        untouched = (await client.get(f"{BASE}/muscles/calves")).json()
        unknown = await client.get(f"{BASE}/muscles/wings")
        bad_weeks = await client.get(f"{BASE}/muscles/chest", params={"weeks": 0})

    assert (detail["id"], detail["group"], detail["as_of"]) == ("chest", "chest", "2026-11-22")
    assert (detail["last_day"], detail["days_since"]) == ("2026-11-19", 3)
    assert len(detail["weeks"]) == len(detail["week_starts"]) == 8
    # A week has one work set of the press and one of the fly, both primary for the chest.
    assert [w["half_sets"] for w in detail["weeks"]][-2:] == [4, 4]
    assert len(short["weeks"]) == 2
    press = detail["exercises"][0]
    assert (press["id"], press["role"], press["last_day"]) == (
        "chest-press-machine",
        "primary",
        "2026-11-19",
    )
    assert press["last_sets"] == [{"weight_g": 52500, "level": None, "reps": 8}]  # no warm-up
    roles = [e["role"] for e in detail["exercises"]]
    assert roles == sorted(roles, key=lambda r: r != "primary")
    never = [e for e in detail["exercises"] if e["last_day"] is None]
    assert never
    assert all(e["last_sets"] == [] for e in never)
    assert (untouched["last_day"], untouched["days_since"]) == (None, None)
    assert (unknown.status_code, bad_weeks.status_code) == (404, 422)
