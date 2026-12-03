"""The gym's body-composition measurements (a bioimpedance scale), over REST and MCP.

Runs against a real Postgres like `test_gym_api.py`; "today" is 22 November 2026. Every figure
here is invented.
"""

import importlib.util
import json

import pytest
from mcp import Client

from src.dashboards.gym.composition_fields import FIELDS, RANGES, SEGMENTS
from tests.dashboards_support import AUTH, running
from tests.gym_support import BASE, VERSIONS

pytestmark = pytest.mark.anyio

URL = f"{BASE}/body-composition"
FIGURES = {
    "weight_g": 81200,
    "fat_mass_g": 17900,
    "fat_pm": 220,
    "skeletal_muscle_g": 36100,
    "muscle_g": 61400,
    "fat_free_g": 63300,
    "water_g": 46800,
    "protein_g": 12500,
    "bone_g": 3100,
    "visceral_fat": 8,
    "bmr_kcal": 1790,
    "subcutaneous_fat_pm": 170,
    "smi_x100": 760,
    "metabolic_age": 31,
    "whr_x100": 86,
    "score": 78,
}
SEGMENT_FIGURES = {
    f"{segment}_{kind}_g": base + index * 100
    for index, segment in enumerate(SEGMENTS)
    for kind, base in (("fat", 1500), ("muscle", 5200))
}
FULL = {"time": "07:45", **FIGURES, **SEGMENT_FIGURES}


def test_every_figure_has_a_range_and_the_migration_repeats_it():
    spec = importlib.util.spec_from_file_location(
        "composition_migration", VERSIONS / "dashboards_0040_gym_body_composition.py"
    )
    assert spec is not None
    assert spec.loader is not None
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)

    assert {name: (low, high) for name, low, high in migration.FIGURES} == RANGES
    assert set(FULL) - {"time"} == set(FIELDS)


async def test_a_measurement_is_stored_replaced_listed_and_deleted(db_url, make_dashboards_app):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client:
        empty = await client.get(f"{URL}/latest")
        first = await client.put(f"{URL}/2026-11-10", json=FULL)
        partial = {"time": "08:30:45", "fat_pm": 215, "score": 80}
        again = await client.put(f"{URL}/2026-11-10", json=partial)
        await client.put(f"{URL}/2026-11-18", json={"weight_g": 80500})
        await client.put(f"{URL}/2026-10-01", json={"fat_pm": 240})
        listed = (await client.get(URL)).json()["measurements"]
        latest = (await client.get(f"{URL}/latest")).json()
        window = (await client.get(URL, params={"from": "2026-11-01", "limit": 1})).json()
        ranged = (await client.get(URL, params={"from": "2026-11-01", "to": "2026-11-10"})).json()
        gone = await client.delete(f"{URL}/2026-11-10")
        missing = await client.delete(f"{URL}/2026-11-10")
        bad_day = await client.delete(f"{URL}/not-a-day")
        left = (await client.get(URL)).json()["measurements"]

    assert empty.status_code == 404
    assert first.status_code == 201
    stored = first.json()
    assert {name: stored[name] for name in FULL if name != "time"} == {
        name: value for name, value in FULL.items() if name != "time"
    }
    assert stored["time"] == "07:45"
    assert stored["day"] == "2026-11-10"
    assert again.status_code == 200
    replaced = again.json()
    assert (replaced["time"], replaced["fat_pm"], replaced["score"]) == ("08:30", 215, 80)
    assert replaced["weight_g"] is None  # a figure left out is empty after a replace
    assert replaced["left_arm_fat_g"] is None
    assert [m["day"] for m in listed] == ["2026-11-18", "2026-11-10", "2026-10-01"]
    assert latest["day"] == "2026-11-18"
    assert [m["day"] for m in window["measurements"]] == ["2026-11-18"]
    assert [m["day"] for m in ranged["measurements"]] == ["2026-11-10"]
    assert (gone.status_code, missing.status_code, bad_day.status_code) == (204, 404, 404)
    assert [m["day"] for m in left] == ["2026-11-18", "2026-10-01"]


async def test_the_weight_and_the_body_weight_log_never_disagree(db_url, make_dashboards_app):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client:
        await client.post(f"{BASE}/body-weight", json={"day": "2026-11-10", "weight_g": 82000})
        await client.put(f"{URL}/2026-11-10", json={"weight_g": 81200})
        await client.put(f"{URL}/2026-11-12", json={"weight_g": 80900})
        await client.put(f"{URL}/2026-11-14", json={"fat_pm": 210})
        after_put = (await client.get(f"{BASE}/body-weight")).json()["weights"]
        # the log is changed for a day that has a measurement with a weight: the measurement follows
        await client.post(f"{BASE}/body-weight", json={"day": "2026-11-10", "weight_g": 81000})
        # a measurement without a weight is left without one
        await client.post(f"{BASE}/body-weight", json={"day": "2026-11-14", "weight_g": 80000})
        measurements = {
            m["day"]: m["weight_g"] for m in (await client.get(URL)).json()["measurements"]
        }
        # a measurement of the same day without a weight leaves the log's entry alone
        await client.put(f"{URL}/2026-11-12", json={"fat_pm": 200})
        await client.delete(f"{URL}/2026-11-10")
        kept = (await client.get(f"{BASE}/body-weight")).json()["weights"]

    assert {w["day"]: w["weight_g"] for w in after_put} == {
        "2026-11-10": 81200,
        "2026-11-12": 80900,
    }
    assert measurements == {"2026-11-10": 81000, "2026-11-12": 80900, "2026-11-14": None}
    assert {w["day"]: w["weight_g"] for w in kept} == {
        "2026-11-10": 81000,
        "2026-11-12": 80900,
        "2026-11-14": 80000,
    }


async def test_a_bad_measurement_or_query_is_refused(db_url, make_dashboards_app):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client:
        refused = [
            await client.put(f"{URL}/2026-11-10", json={"weight_g": 19999}),
            await client.put(f"{URL}/2026-11-10", json={"fat_pm": 1001}),
            await client.put(f"{URL}/2026-11-10", json={"metabolic_age": 0}),
            await client.put(f"{URL}/2026-11-10", json={"score": 101}),
            await client.put(f"{URL}/2026-11-10", json={"trunk_fat_g": -1}),
            await client.put(f"{URL}/2026-11-10", json={"fat_pm": 22.5}),
            await client.put(f"{URL}/2026-11-10", json={"time": "late"}),
            await client.put(f"{URL}/2026-11-10", json={"extra": 1}),
            await client.put(f"{URL}/2026-11-10", json={"day": "2026-11-10"}),
            await client.put(f"{URL}/1999-01-01", json={"fat_pm": 200}),
            await client.get(URL, params={"limit": 0}),
            await client.get(URL, params={"limit": 401}),
            await client.get(URL, params={"from": "2026-11-10", "to": "2026-11-01"}),
        ]
        not_found = await client.put(f"{URL}/not-a-day", json={"fat_pm": 200})
        empty = await client.put(f"{URL}/2026-11-10", json={})

    assert [r.status_code for r in refused] == [422] * len(refused)
    assert not_found.status_code == 404
    assert empty.status_code == 201  # only the day is needed


async def tool(mcp, name, **arguments):
    result = await mcp.call_tool(name, arguments)
    return result.is_error, result.content[0].text


async def test_the_tools_take_report_units_and_store_integers(db_url, make_dashboards_app):
    app = make_dashboards_app(db_url)
    report = {
        "day": "2026-11-20",
        "time": "07:45",
        "weight_kg": "81.2",
        "fat_mass_kg": "17.9",
        "fat_pct": "22.04",
        "skeletal_muscle_kg": 36.1,
        "muscle_kg": "61.4",
        "fat_free_kg": "63.3",
        "water_kg": "46.8",
        "protein_kg": "12.5",
        "bone_kg": "3.1",
        "visceral_fat": 8,
        "bmr_kcal": 1790,
        "subcutaneous_fat_pct": "17,0",
        "smi": "7.6",
        "metabolic_age": 31,
        "whr": "0.86",
        "score": 78,
        **{
            f"{name[:-2]}_kg": f"{grams / 1000:.1f}"
            for name, grams in SEGMENT_FIGURES.items()
        },
    }
    async with running(app, AUTH) as client, Client(app.state.mcp) as mcp:
        logged = json.loads((await tool(mcp, "gym_log_body_composition", **report))[1])
        today = json.loads((await tool(mcp, "gym_log_body_composition", fat_pct=21))[1])
        since = json.loads((await tool(mcp, "gym_body_composition", from_date="2026-11-21"))[1])
        everything = json.loads((await tool(mcp, "gym_body_composition"))[1])
        log = (await client.get(f"{BASE}/body-weight")).json()["weights"]
        failures = {
            "bad_day": await tool(mcp, "gym_log_body_composition", day="soon", fat_pct=20),
            "early": await tool(mcp, "gym_log_body_composition", day="1999-05-05"),
            "range": await tool(mcp, "gym_log_body_composition", fat_pct=101),
            "text": await tool(mcp, "gym_log_body_composition", fat_pct="lots"),
            "nan": await tool(mcp, "gym_log_body_composition", fat_pct="NaN"),
            "huge": await tool(mcp, "gym_log_body_composition", fat_pct="1e999999999"),
            "clock": await tool(mcp, "gym_log_body_composition", time="late"),
            "from": await tool(mcp, "gym_body_composition", from_date="soon"),
            "limit": await tool(mcp, "gym_body_composition", limit=0),
        }

    stored = {name: value for name, value in FULL.items() if name != "time"}
    assert {name: logged[name] for name in stored} == stored
    assert logged["time"] == "07:45"
    assert today["day"] == "2026-11-22"
    assert today["fat_pm"] == 210
    assert [m["day"] for m in since["measurements"]] == ["2026-11-22"]
    assert [m["day"] for m in everything["measurements"]] == ["2026-11-22", "2026-11-20"]
    assert {w["day"]: w["weight_g"] for w in log} == {"2026-11-20": 81200}
    assert all(failed for failed, _ in failures.values())
    assert "Invalid fields: fat_pm" in failures["range"][1]
    assert "day must be YYYY-MM-DD" in failures["bad_day"][1]
    assert "not a number" in failures["text"][1]
    assert "not a number" in failures["nan"][1]
    assert "out of range" in failures["huge"][1]
    assert "Invalid fields: time" in failures["clock"][1]
