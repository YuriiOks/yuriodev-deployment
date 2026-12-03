"""The gym log over REST: the catalogue, workouts nested, replaced and deleted, the summary.

Runs against a real Postgres (the starter catalogue comes from the migration). Every exercise,
weight and day is invented; "today" is 22 November 2026 (a Sunday).
"""

import uuid
from datetime import timedelta

import pytest
from sqlalchemy.exc import IntegrityError

from src.dashboards.gym.muscles import MUSCLES
from tests.dashboards_support import AUTH, execute, running, scalar
from tests.gym_support import BASE, post_workout, seed_ids, workout

pytestmark = pytest.mark.anyio

FIVE = (
    "chest-press-machine",
    "pec-fly-machine",
    "incline-dumbbell-press",
    "triceps-dips",
    "crunches",
)


async def test_the_starter_catalogue_comes_with_the_migration(db_url, make_dashboards_app):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client:
        answer = (await client.get(f"{BASE}/exercises")).json()

    by_id = {e["id"]: e for e in answer["exercises"]}
    assert len(by_id) == len(seed_ids()) >= 51
    assert set(FIVE) <= set(by_id)
    assert [m["id"] for m in answer["muscles"]] == list(MUSCLES)
    assert answer["muscles"][1] == {"id": "upper_chest", "group": "chest"}
    press = by_id["chest-press-machine"]
    assert (press["name"], press["equipment"], press["per_side"], press["archived"]) == (
        "Chest press machine",
        "machine",
        False,
        False,
    )
    assert press["muscles"] == [
        {"muscle": "chest", "role": "primary"},
        {"muscle": "front_delts", "role": "secondary"},
        {"muscle": "triceps", "role": "secondary"},
    ]
    assert by_id["incline-dumbbell-press"]["per_side"] is True
    assert by_id["triceps-dips"]["equipment"] == "bodyweight"
    for exercise in answer["exercises"]:
        assert exercise["muscles"], exercise["id"]  # every starter exercise works something


async def test_the_new_muscles_are_trained_by_the_remapped_and_added_catalogue(
    db_url, make_dashboards_app
):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client:
        answer = (await client.get(f"{BASE}/exercises")).json()

    by_id = {e["id"]: e for e in answer["exercises"]}

    def roles(slug):
        return {(m["muscle"], m["role"]) for m in by_id[slug]["muscles"]}

    assert ("upper_chest", "primary") in roles("incline-dumbbell-press")
    assert ("chest", "secondary") in roles("incline-dumbbell-press")
    assert ("rotator_cuff", "primary") in roles("face-pull")
    assert ("hip_flexors", "primary") in roles("hanging-leg-raise")
    assert ("traps", "secondary") in roles("deadlift")
    assert ("serratus", "primary") in roles("push-up-plus")
    assert ("shins", "primary") in roles("tibialis-raise")
    assert ("neck", "primary") in roles("neck-curl-plate")
    assert ("abductors", "primary") in roles("cable-hip-abduction")
    assert ("chest", "primary") in roles("chest-press-machine")  # untouched
    worked = {m["muscle"] for e in answer["exercises"] for m in e["muscles"]}
    assert worked == set(MUSCLES)  # every muscle is trained by something in the catalogue


async def test_the_new_muscles_are_accepted_and_listed_in_the_summary(
    db_url, make_dashboards_app
):
    app = make_dashboards_app(db_url)
    new = ["upper_chest", "serratus", "neck", "traps", "rotator_cuff", "hip_flexors"]
    new += ["abductors", "shins"]
    async with running(app, AUTH) as client:
        made = await client.post(
            f"{BASE}/exercises",
            json={
                "name": "All new muscles",
                "muscles": [{"muscle": m, "role": "primary"} for m in new],
            },
        )
        summary = (await client.get(f"{BASE}/summary")).json()
        detail = await client.get(f"{BASE}/muscles/shins")

    assert made.status_code == 201, made.text
    listed = {m["id"]: m["group"] for m in summary["muscles"]}
    assert {m: listed[m] for m in new} == {
        "upper_chest": "chest",
        "serratus": "core",
        "neck": "back",
        "traps": "back",
        "rotator_cuff": "shoulders",
        "hip_flexors": "legs",
        "abductors": "legs",
        "shins": "legs",
    }
    assert detail.status_code == 200
    assert detail.json()["group"] == "legs"


async def test_the_catalogue_can_grow_and_be_edited(db_url, make_dashboards_app):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client:
        made = await client.post(
            f"{BASE}/exercises",
            json={
                "name": "  Cable Woodchop ",
                "equipment": "cable",
                "per_side": True,
                "note": "  stand side-on  ",
                "muscles": [
                    {"muscle": "obliques", "role": "primary"},
                    {"muscle": "abs", "role": "secondary"},
                ],
            },
        )
        again = await client.post(f"{BASE}/exercises", json={"name": "cable woodchop"})
        renamed = await client.patch(
            f"{BASE}/exercises/cable-woodchop",
            json={"name": "Woodchop", "note": None, "archived": True},
        )
        remuscled = await client.patch(
            f"{BASE}/exercises/cable-woodchop",
            json={
                "muscles": [
                    {"muscle": "abs", "role": "primary"},
                    {"muscle": "glutes", "role": "secondary"},
                ],
                "equipment": "other",
                "per_side": False,
            },
        )
        listed = (await client.get(f"{BASE}/exercises")).json()["exercises"]
        missing = await client.patch(f"{BASE}/exercises/nothing-here", json={"name": "X"})

    assert made.status_code == 201
    body = made.json()
    assert body["id"] == "cable-woodchop"
    assert (body["name"], body["note"]) == ("Cable Woodchop", "stand side-on")
    assert body["archived"] is False
    assert [m["muscle"] for m in body["muscles"]] == ["obliques", "abs"]
    assert again.status_code == 409
    assert again.json()["error"] == "exercise_exists"
    assert renamed.status_code == 200
    assert (renamed.json()["name"], renamed.json()["note"], renamed.json()["archived"]) == (
        "Woodchop",
        None,
        True,
    )
    assert renamed.json()["updated_at"] >= body["updated_at"]
    assert remuscled.status_code == 200
    changed = remuscled.json()
    assert {(m["muscle"], m["role"]) for m in changed["muscles"]} == {
        ("abs", "primary"),
        ("glutes", "secondary"),
    }
    assert (changed["equipment"], changed["per_side"]) == ("other", False)
    assert changed["archived"] is True
    assert next(e for e in listed if e["id"] == "cable-woodchop")["archived"] is True
    assert missing.status_code == 404


@pytest.mark.parametrize(
    "body",
    [
        {"name": ""},
        {"name": "   "},
        {"name": "x" * 61},
        {"name": "Fine", "equipment": "kettle"},
        {"name": "Fine", "muscles": [{"muscle": "wings", "role": "primary"}]},
        {"name": "Fine", "muscles": [{"muscle": "chest", "role": "main"}]},
        {
            "name": "Fine",
            "muscles": [
                {"muscle": "chest", "role": "primary"},
                {"muscle": "chest", "role": "secondary"},
            ],
        },
        {"name": "Fine", "note": "n" * 501},
        {"name": "Fine", "surprise": 1},
        {"name": "!!!"},  # no letter or digit: no id can be made
    ],
)
async def test_a_bad_exercise_is_refused(db_url, make_dashboards_app, body):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client:
        response = await client.post(f"{BASE}/exercises", json=body)

    assert response.status_code == 422
    assert set(response.json()) >= {"error", "message", "request_id"}


async def test_a_patch_cannot_null_a_required_field_or_name_an_unknown_muscle(
    db_url, make_dashboards_app
):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client:
        made = await client.post(f"{BASE}/exercises", json={"name": "Sled Push"})
        nulled = await client.patch(f"{BASE}/exercises/sled-push", json={"name": None})
        wings = {"muscles": [{"muscle": "wings", "role": "primary"}]}
        unknown = await client.patch(f"{BASE}/exercises/sled-push", json=wings)
        empty = await client.patch(f"{BASE}/exercises/sled-push", json={})

    assert made.status_code == 201
    assert (nulled.status_code, unknown.status_code) == (422, 422)
    assert empty.status_code == 200  # nothing to change is not an error
    assert empty.json()["name"] == "Sled Push"


async def test_a_workout_is_logged_nested_and_weights_stay_integer_grams(
    db_url, make_dashboards_app
):
    app = make_dashboards_app(db_url)
    body = workout(
        note="  felt strong ",
        entries=[
            {
                "exercise_id": "chest-press-machine",
                "setup": "seat 4",
                "feel": 5,
                "note": "slow negatives",
                "sets": [
                    {"weight_g": 17500, "reps": 12, "warmup": True},
                    {"weight_g": 0, "reps": 15, "note": "empty bar"},
                    {"reps": 20},
                ],
            },
            {"exercise_id": "pec-fly-machine", "sets": [{"level": 6}]},
        ],
    )
    async with running(app, AUTH) as client:
        created = await client.post(f"{BASE}/workouts", json=body)
        fetched = await client.get(f"{BASE}/workouts/{created.json()['id']}")

    assert created.status_code == 201
    assert fetched.json() == created.json()
    stored = created.json()
    assert (stored["day"], stored["title"], stored["note"], stored["feel"]) == (
        "2026-11-20",
        "Push",
        "felt strong",
        4,
    )
    first, second = stored["entries"]
    assert (first["exercise_id"], first["exercise_name"], first["position"]) == (
        "chest-press-machine",
        "Chest press machine",
        0,
    )
    assert (first["setup"], first["feel"], first["note"]) == ("seat 4", 5, "slow negatives")
    fields = ("position", "weight_g", "reps", "level", "warmup")
    shown = [tuple(s[f] for f in fields) for s in first["sets"]]
    assert shown == [
        (0, 17500, 12, None, True),
        (1, 0, 15, None, False),  # zero is a real weight
        (2, None, 20, None, False),  # bodyweight: no weight at all
    ]
    assert first["sets"][1]["note"] == "empty bar"
    assert (second["position"], second["setup"], second["feel"]) == (1, None, None)
    assert second["sets"][0]["level"] == 6
    assert all(type(s["weight_g"]) in (int, type(None)) for s in first["sets"])
    assert set(stored) == {
        "id",
        "day",
        "title",
        "note",
        "feel",
        "kind",
        "duration_min",
        "entries",
        "created_at",
        "updated_at",
    }
    assert (stored["kind"], stored["duration_min"]) == ("strength", None)


@pytest.mark.parametrize(
    "mutate",
    [
        lambda b: b.update(entries=[]),
        lambda b: b.update(feel=6),
        lambda b: b.update(feel=0),
        lambda b: b.update(title="t" * 81),
        lambda b: b.update(day="2026-13-01"),
        lambda b: b.update(day="1999-12-31"),
        lambda b: b.update(surprise=True),
        lambda b: b["entries"][0].update(sets=[]),
        lambda b: b["entries"][0].update(exercise_id="Not A Slug"),
        lambda b: b["entries"][0].update(feel=9),
        lambda b: b["entries"][0]["sets"][0].update(weight_g=17.5),
        lambda b: b["entries"][0]["sets"][0].update(weight_g=-1),
        lambda b: b["entries"][0]["sets"][0].update(weight_g=1_000_001),
        lambda b: b["entries"][0]["sets"][0].update(reps=-1),
        lambda b: b["entries"][0]["sets"][0].update(reps=1001),
        lambda b: b["entries"][0]["sets"][0].update(level=1000),
        lambda b: b["entries"][0]["sets"][0].update(kg=17),
        lambda b: b["entries"][1].update(sets=[{"warmup": True}]),  # nothing in the set
        lambda b: b["entries"][1].update(sets=[{"note": "just a note"}]),
        lambda b: b["entries"][0]["sets"].extend([{"reps": 1}] * 50),
        lambda b: b.update(entries=[b["entries"][0]] * 41),
    ],
)
async def test_a_bad_workout_is_refused_and_nothing_is_stored(db_url, make_dashboards_app, mutate):
    body = workout()
    mutate(body)
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client:
        response = await client.post(f"{BASE}/workouts", json=body)

    assert response.status_code == 422
    assert await scalar(db_url, "SELECT count(*) FROM gym.workout") == 0


async def test_an_unknown_exercise_is_refused(db_url, make_dashboards_app):
    app = make_dashboards_app(db_url)
    body = workout()
    body["entries"][1]["exercise_id"] = "no-such-exercise"
    async with running(app, AUTH) as client:
        created = await client.post(f"{BASE}/workouts", json=body)
        replaced = await client.put(
            f"{BASE}/workouts/{(await post_workout(client, workout()))['id']}", json=body
        )

    assert (created.status_code, created.json()["error"]) == (422, "unknown_exercise")
    assert replaced.status_code == 422
    assert await scalar(db_url, "SELECT count(*) FROM gym.workout") == 1


async def test_workouts_come_newest_first_with_a_cursor_and_day_filters(
    db_url, make_dashboards_app, clock
):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client:
        ids = {}
        for day in ("2026-11-10", "2026-11-18", "2026-11-18", "2026-11-12", "2026-11-20"):
            clock.now += timedelta(minutes=1)  # the later entry of the same day comes first
            made = await post_workout(client, workout(day, title=f"{day} at {clock.now:%H:%M}"))
            ids.setdefault(day, []).append(made["id"])
        everything = (await client.get(f"{BASE}/workouts")).json()
        first = (await client.get(f"{BASE}/workouts", params={"limit": 2})).json()
        page2 = {"limit": 2, "cursor": first["next_cursor"]}
        second = (await client.get(f"{BASE}/workouts", params=page2)).json()
        page3 = {"limit": 2, "cursor": second["next_cursor"]}
        third = (await client.get(f"{BASE}/workouts", params=page3)).json()
        ranged = (
            await client.get(f"{BASE}/workouts", params={"from": "2026-11-12", "to": "2026-11-18"})
        ).json()

    assert [w["day"] for w in everything["workouts"]] == [
        "2026-11-20",
        "2026-11-18",
        "2026-11-18",
        "2026-11-12",
        "2026-11-10",
    ]
    assert everything["next_cursor"] is None
    assert [w["id"] for w in everything["workouts"][1:3]] == ids["2026-11-18"][::-1]
    assert [w["day"] for w in first["workouts"]] == ["2026-11-20", "2026-11-18"]
    assert [w["day"] for w in second["workouts"]] == ["2026-11-18", "2026-11-12"]
    assert [w["day"] for w in third["workouts"]] == ["2026-11-10"]
    assert third["next_cursor"] is None
    seen = [w["id"] for page in (first, second, third) for w in page["workouts"]]
    assert seen == [w["id"] for w in everything["workouts"]]
    assert [w["day"] for w in ranged["workouts"]] == ["2026-11-18", "2026-11-18", "2026-11-12"]
    assert ranged["workouts"][0]["entries"][0]["sets"]  # nested, in a list too


@pytest.mark.parametrize(
    "params",
    [
        {"limit": 0},
        {"limit": 101},
        {"cursor": "not-a-cursor"},
        {"cursor": "AAAA"},
        {"from": "2026-11-20", "to": "2026-11-10"},
        {"from": "yesterday"},
    ],
)
async def test_bad_listing_arguments_are_refused(db_url, make_dashboards_app, params):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client:
        response = await client.get(f"{BASE}/workouts", params=params)

    assert response.status_code == 422


async def test_a_workout_is_replaced_whole_and_keeps_its_identity(
    db_url, make_dashboards_app, clock
):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client:
        before = await post_workout(client, workout())
        clock.now += timedelta(hours=2)
        replaced = await client.put(
            f"{BASE}/workouts/{before['id']}",
            json={
                "day": "2026-11-21",
                "entries": [{"exercise_id": "crunches", "sets": [{"reps": 30}]}],
            },
        )
        after = (await client.get(f"{BASE}/workouts/{before['id']}")).json()
        missing = await client.put(f"{BASE}/workouts/{uuid.uuid4()}", json=workout())

    assert replaced.status_code == 200
    assert replaced.json() == after
    assert after["id"] == before["id"]
    assert after["created_at"] == before["created_at"]
    assert after["updated_at"] > before["updated_at"]
    assert (after["day"], after["title"], after["feel"]) == ("2026-11-21", None, None)
    assert [e["exercise_id"] for e in after["entries"]] == ["crunches"]
    assert after["entries"][0]["sets"][0]["reps"] == 30
    assert missing.status_code == 404
    assert await scalar(db_url, "SELECT count(*) FROM gym.entry") == 1
    assert await scalar(db_url, 'SELECT count(*) FROM gym."set"') == 1


async def test_a_workout_is_deleted_with_its_entries_and_sets(db_url, make_dashboards_app):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client:
        kept = await post_workout(client, workout("2026-11-19"))
        gone = await post_workout(client, workout("2026-11-20"))
        deleted = await client.delete(f"{BASE}/workouts/{gone['id']}")
        again = await client.delete(f"{BASE}/workouts/{gone['id']}")
        fetched = await client.get(f"{BASE}/workouts/{gone['id']}")
        listed = (await client.get(f"{BASE}/workouts")).json()["workouts"]

    assert deleted.status_code == 204
    assert deleted.content == b""
    assert (again.status_code, fetched.status_code) == (404, 404)
    assert [w["id"] for w in listed] == [kept["id"]]
    assert await scalar(db_url, "SELECT count(*) FROM gym.entry") == 2
    assert await scalar(db_url, 'SELECT count(*) FROM gym."set"') == 3


async def test_an_id_that_is_no_uuid_is_not_found(db_url, make_dashboards_app):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client:
        got = await client.get(f"{BASE}/workouts/nope")
        put = await client.put(f"{BASE}/workouts/nope", json=workout())
        deleted = await client.delete(f"{BASE}/workouts/nope")

    assert (got.status_code, put.status_code, deleted.status_code) == (404, 404, 404)


async def test_the_database_refuses_what_the_api_would_not(db_url, make_dashboards_app):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client:
        await post_workout(client, workout())

    for statement in (
        "UPDATE gym.workout SET feel = 9",
        "UPDATE gym.entry SET feel = 0",
        'UPDATE gym."set" SET weight_g = -5',
        'UPDATE gym."set" SET weight_g = NULL, level = NULL, reps = NULL',
        "UPDATE gym.exercise SET equipment = 'kettle' WHERE id = 'crunches'",
        "UPDATE gym.exercise SET id = 'Bad Slug' WHERE id = 'crunches'",
        "INSERT INTO gym.exercise_muscle VALUES ('crunches', 'wings', 'primary')",
        "INSERT INTO gym.exercise_muscle VALUES ('crunches', 'glutes', 'main')",
        "DELETE FROM gym.exercise WHERE id = 'chest-press-machine'",  # a workout uses it
    ):
        with pytest.raises(IntegrityError):
            await execute(db_url, statement)


async def test_the_summary_is_worked_from_work_sets_only(db_url, make_dashboards_app):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client:
        await post_workout(client, workout("2026-11-12"))  # a week and a half ago
        await post_workout(
            client,
            {
                "day": "2026-11-19",
                "entries": [
                    {
                        "exercise_id": "chest-press-machine",
                        "sets": [
                            {"weight_g": 30000, "reps": 15, "warmup": True},
                            {"weight_g": 55000, "reps": 8},
                            {"weight_g": 55000, "reps": 6},
                        ],
                    },
                    {
                        "exercise_id": "incline-dumbbell-press",
                        "sets": [{"weight_g": 17500, "reps": 10}],
                    },
                    {"exercise_id": "crunches", "sets": [{"reps": 25}]},
                ],
            },
        )
        summary = (await client.get(f"{BASE}/summary", params={"weeks": 3})).json()
        default = (await client.get(f"{BASE}/summary")).json()

    assert (summary["as_of"], summary["weeks"]) == ("2026-11-22", 3)
    assert summary["week_starts"] == ["2026-11-02", "2026-11-09", "2026-11-16"]  # Sunday the 22nd
    assert default["weeks"] == 8
    assert len(default["week_starts"]) == 8
    by_id = {e["id"]: e for e in summary["exercises"]}
    assert set(by_id) == {
        "chest-press-machine",
        "pec-fly-machine",
        "incline-dumbbell-press",
        "crunches",
    }
    press = by_id["chest-press-machine"]
    assert press["workouts"] == 2
    assert press["last_day"] == "2026-11-19"
    assert press["best_set"] == {"day": "2026-11-19", "weight_g": 55000, "level": None, "reps": 8}
    assert press["est_1rm_g"] == 69667  # 55 kg x 8: 55000 * 38 / 30 = 69 666.7
    assert [p["day"] for p in press["series"]] == ["2026-11-12", "2026-11-19"]
    assert press["series"][0] == {
        "day": "2026-11-12",
        "top_weight_g": 52500,
        "top_level": None,
        "top_reps": 8,
        "volume_g": 52500 * 8,
        "body_weight_g": None,
        "total_reps": 8,
    }
    assert press["series"][1] == {
        "day": "2026-11-19",
        "top_weight_g": 55000,
        "top_level": None,
        "top_reps": 8,
        "volume_g": 55000 * 14,
        "body_weight_g": None,
        "total_reps": 14,  # the warmup is not counted
    }
    incline = by_id["incline-dumbbell-press"]
    assert incline["per_side"] is True
    assert incline["series"][0]["volume_g"] == 2 * 17500 * 10
    assert incline["est_1rm_g"] == 23333
    assert by_id["crunches"]["est_1rm_g"] is None
    assert by_id["pec-fly-machine"]["best_set"] == {
        "day": "2026-11-12",
        "weight_g": None,
        "level": 6,
        "reps": 10,
    }
    muscles = {m["id"]: m for m in summary["muscles"]}
    assert list(muscles) == list(MUSCLES)
    assert muscles["chest"]["last_day"] == "2026-11-19"
    assert muscles["chest"]["days_since"] == 3
    assert muscles["abs"]["days_since"] == 3
    assert muscles["calves"]["last_day"] is None
    assert muscles["chest"]["group"] == "chest"


async def test_the_summary_counts_half_sets_per_week(db_url, make_dashboards_app):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client:
        await post_workout(client, workout("2026-11-17"))  # in the week of Monday 16 November
        await post_workout(client, workout("2026-11-21"))  # in the week of Monday 16 November
        summary = (await client.get(f"{BASE}/summary", params={"weeks": 2})).json()
        bad = [
            await client.get(f"{BASE}/summary", params={"weeks": weeks}) for weeks in (0, 53, "x")
        ]

    assert summary["week_starts"] == ["2026-11-09", "2026-11-16"]
    chest = next(m for m in summary["muscles"] if m["id"] == "chest")
    # Each workout has one work set of the chest press (the other is a warmup) and one of the
    # pec fly: chest is primary in both, so 2 + 2 half-sets a workout.
    assert chest["weeks"] == [
        {"week_start": "2026-11-09", "half_sets": 0},
        {"week_start": "2026-11-16", "half_sets": 8},
    ]
    triceps = next(m for m in summary["muscles"] if m["id"] == "triceps")
    assert triceps["weeks"][1]["half_sets"] == 2  # secondary in the press only: 1 per workout
    assert [r.status_code for r in bad] == [422, 422, 422]


async def test_nothing_is_open_without_the_token_and_every_route_is_behind_the_gate(
    db_url, make_dashboards_app
):
    app = make_dashboards_app(db_url)
    async with running(app) as client:
        routes = [
            await client.get(f"{BASE}/exercises"),
            await client.post(f"{BASE}/exercises", json={"name": "X"}),
            await client.get(f"{BASE}/workouts"),
            await client.post(f"{BASE}/workouts", json=workout()),
            await client.delete(f"{BASE}/workouts/{uuid.uuid4()}"),
            await client.get(f"{BASE}/summary"),
            await client.get(f"{BASE}/muscles/chest"),
            await client.get(f"{BASE}/body-weight"),
            await client.post(f"{BASE}/body-weight", json={"day": "2026-11-20", "weight_g": 80000}),
            await client.delete(f"{BASE}/body-weight/2026-11-20"),
        ]

    assert [r.status_code for r in routes] == [401] * 10
    assert all(r.headers["cache-control"] == "no-store" for r in routes)
