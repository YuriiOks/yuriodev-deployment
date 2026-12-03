"""The gym's tape measurements, over REST and MCP. "Today" is 22 November 2026; every size is
invented."""

import importlib.util
import json

import pytest
from mcp import Client

from src.dashboards.gym.composition_fields import TAPE_FIELDS, TAPE_RANGE
from tests.dashboards_support import AUTH, running
from tests.gym_support import BASE, VERSIONS

pytestmark = pytest.mark.anyio

URL = f"{BASE}/body-measurements"
SIZES = {name: 300 + index * 25 for index, name in enumerate(TAPE_FIELDS)}


def test_the_migration_repeats_the_names_and_the_range():
    spec = importlib.util.spec_from_file_location(
        "measurement_migration", VERSIONS / "dashboards_0041_gym_body_measurement.py"
    )
    assert spec is not None
    assert spec.loader is not None
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)

    assert tuple(migration.FIELDS) == TAPE_FIELDS
    assert (migration.LOW, migration.HIGH) == TAPE_RANGE
    assert len(TAPE_FIELDS) == 13


async def test_sizes_are_stored_replaced_listed_and_deleted(db_url, make_dashboards_app):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client:
        empty = await client.get(f"{URL}/latest")
        first = await client.put(f"{URL}/2026-11-10", json=SIZES)
        again = await client.put(f"{URL}/2026-11-10", json={"waist_mm": 840})
        await client.put(f"{URL}/2026-11-18", json={"neck_mm": 385, "waist_mm": 835})
        await client.put(f"{URL}/2026-10-01", json={"chest_mm": 1010})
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
    assert {name: first.json()[name] for name in SIZES} == SIZES
    assert again.status_code == 200
    assert again.json()["waist_mm"] == 840
    assert again.json()["neck_mm"] is None  # a size left out is empty after a replace
    assert [m["day"] for m in listed] == ["2026-11-18", "2026-11-10", "2026-10-01"]
    assert latest["day"] == "2026-11-18"
    assert [m["day"] for m in window["measurements"]] == ["2026-11-18"]
    assert [m["day"] for m in ranged["measurements"]] == ["2026-11-10"]
    assert (gone.status_code, missing.status_code, bad_day.status_code) == (204, 404, 404)
    assert [m["day"] for m in left] == ["2026-11-18", "2026-10-01"]


async def test_a_bad_size_or_query_is_refused(db_url, make_dashboards_app):
    app = make_dashboards_app(db_url)
    async with running(app, AUTH) as client:
        refused = [
            await client.put(f"{URL}/2026-11-10", json={"neck_mm": 99}),
            await client.put(f"{URL}/2026-11-10", json={"waist_mm": 3001}),
            await client.put(f"{URL}/2026-11-10", json={"waist_mm": 840.5}),
            await client.put(f"{URL}/2026-11-10", json={"waist_cm": 84}),
            await client.put(f"{URL}/2026-11-10", json={"day": "2026-11-10"}),
            await client.put(f"{URL}/1999-01-01", json={"waist_mm": 840}),
            await client.get(URL, params={"limit": 0}),
            await client.get(URL, params={"limit": 401}),
            await client.get(URL, params={"from": "2026-11-10", "to": "2026-11-01"}),
        ]
        not_found = await client.put(f"{URL}/not-a-day", json={"waist_mm": 840})
        empty = await client.put(f"{URL}/2026-11-10", json={})

    assert [r.status_code for r in refused] == [422] * len(refused)
    assert not_found.status_code == 404
    assert empty.status_code == 201


async def tool(mcp, name, **arguments):
    result = await mcp.call_tool(name, arguments)
    return result.is_error, result.content[0].text


async def test_the_tools_take_centimetres_and_store_millimetres(db_url, make_dashboards_app):
    app = make_dashboards_app(db_url)
    report = {f"{name[:-3]}_cm": f"{mm / 10:.1f}" for name, mm in SIZES.items()}
    async with running(app, AUTH), Client(app.state.mcp) as mcp:
        first = await tool(mcp, "gym_log_body_measurements", day="2026-11-20", **report)
        second = await tool(mcp, "gym_log_body_measurements", day="2026-11-21", neck_cm="38,46")
        logged = json.loads(first[1])
        rounded = json.loads(second[1])
        today = json.loads((await tool(mcp, "gym_log_body_measurements", waist_cm=84))[1])
        since = json.loads((await tool(mcp, "gym_body_measurements", from_date="2026-11-21"))[1])
        everything = json.loads((await tool(mcp, "gym_body_measurements"))[1])
        failures = {
            "bad_day": await tool(mcp, "gym_log_body_measurements", day="soon", waist_cm=84),
            "early": await tool(mcp, "gym_log_body_measurements", day="1999-05-05"),
            "range": await tool(mcp, "gym_log_body_measurements", waist_cm=5),
            "text": await tool(mcp, "gym_log_body_measurements", waist_cm="wide"),
            "from": await tool(mcp, "gym_body_measurements", from_date="soon"),
            "limit": await tool(mcp, "gym_body_measurements", limit=0),
        }

    assert {name: logged[name] for name in SIZES} == SIZES
    assert (today["day"], today["waist_mm"]) == ("2026-11-22", 840)
    assert rounded["neck_mm"] == 385  # 38.46 cm kept to a millimetre, half up
    assert [m["day"] for m in since["measurements"]] == ["2026-11-22", "2026-11-21"]
    assert [m["day"] for m in everything["measurements"]] == [
        "2026-11-22",
        "2026-11-21",
        "2026-11-20",
    ]
    assert all(failed for failed, _ in failures.values())
    assert "day must be YYYY-MM-DD" in failures["bad_day"][1]
    assert "Invalid fields: waist_mm" in failures["range"][1]
    assert "not a number" in failures["text"][1]
