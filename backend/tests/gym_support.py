"""Helpers of the gym tests. Every workout, exercise and weight here is invented."""

import re
from pathlib import Path
from typing import Any

import httpx

BASE = "/api/dashboards/v1/gym"
VERSIONS = Path(__file__).parents[1] / "src/dashboards/migrations/versions"
# The migrations that write the starter catalogue: 0028 the first forty, 0031 the added ones.
MIGRATIONS = (VERSIONS / "dashboards_0028_gym.py", VERSIONS / "dashboards_0031_gym_muscles.py")


def seed_ids() -> list[str]:
    """The ids of the starter catalogue, read from the migrations that write it."""
    ids: list[str] = []
    for migration in MIGRATIONS:
        text = migration.read_text(encoding="utf-8")
        ids += re.findall(r"^([a-z0-9-]+)\|[^|\n]+\|[a-z]+\|[01]\|", text, flags=re.MULTILINE)
    return ids


def forget_added_exercises() -> str:
    """SQL that removes every exercise a test added, keeping the starter catalogue (the ids are
    read from the migration's own text, never from a request)."""
    quoted = ", ".join(f"'{slug}'" for slug in seed_ids())
    return "DELETE FROM gym.exercise WHERE id NOT IN (" + quoted + ")"  # noqa: S608


def workout(day: str = "2026-11-20", **extra: Any) -> dict[str, Any]:
    """A small valid workout body: a chest press with two sets and a pec fly with one."""
    return {
        "day": day,
        "title": "Push",
        "feel": 4,
        "entries": [
            {
                "exercise_id": "chest-press-machine",
                "setup": "seat 4",
                "sets": [
                    {"weight_g": 40000, "reps": 12, "warmup": True},
                    {"weight_g": 52500, "reps": 8},
                ],
            },
            {"exercise_id": "pec-fly-machine", "sets": [{"level": 6, "reps": 10}]},
        ],
        **extra,
    }


async def post_workout(client: httpx.AsyncClient, body: dict[str, Any]) -> dict[str, Any]:
    response = await client.post(f"{BASE}/workouts", json=body)
    assert response.status_code == 201, response.text
    return response.json()  # type: ignore[no-any-return]
