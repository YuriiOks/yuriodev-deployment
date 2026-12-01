"""The gym summary maths, with no database: work sets in, integer figures out."""

from datetime import date

import pytest

from src.dashboards.gym.muscles import MUSCLE_GROUPS, MUSCLES
from src.dashboards.gym.stats import (
    ExerciseInfo,
    WorkSet,
    estimate_1rm_g,
    monday,
    summarize,
)

TODAY = date(2026, 11, 25)  # a Wednesday
PRESS = ExerciseInfo("Press", "machine", False, [("chest", "primary"), ("triceps", "secondary")])
CURL = ExerciseInfo("Curl", "dumbbell", True, [("biceps", "primary")])
INFO = {"press": PRESS, "curl": CURL}


def work(day, exercise, weight, reps, workout="w", level=None):
    return WorkSet(day, workout, exercise, weight, level, reps)


def test_the_muscle_catalogue_is_the_fixed_set_with_its_groups():
    assert len(MUSCLES) == 17
    assert dict(MUSCLE_GROUPS)["front_delts"] == "shoulders"
    assert {group for _, group in MUSCLE_GROUPS} == {
        "chest",
        "shoulders",
        "arms",
        "back",
        "core",
        "legs",
    }


def test_a_week_starts_on_monday():
    assert monday(date(2026, 11, 25)) == date(2026, 11, 23)
    assert monday(date(2026, 11, 23)) == date(2026, 11, 23)
    assert monday(date(2026, 11, 29)) == date(2026, 11, 23)


@pytest.mark.parametrize(
    ("weight", "reps", "expected"),
    [
        (100_000, 1, 103_333),  # 100 kg x 1: 100 * (1 + 1/30)
        (100_000, 10, 133_333),
        (52_500, 8, 66_500),  # 52.5 * (1 + 8/30) = 66.5 exactly
        (60_000, 12, 84_000),
        (10_000, 3, 11_000),
        (1_250, 5, 1_458),  # 1458.33 rounds down
        (1_255, 6, 1_506),  # 1506.0 exactly
        (1, 15, None),  # 1 g x 15: beyond twelve reps
        (60_000, 13, None),  # beyond twelve reps
        (60_000, 0, None),  # no rep, no estimate
        (0, 8, None),  # an empty bar says nothing
    ],
)
def test_epley_is_worked_in_integer_grams(weight, reps, expected):
    assert estimate_1rm_g(weight, reps) == expected


def test_an_exercise_gets_its_best_set_estimate_and_a_point_per_day():
    sets = [
        work(date(2026, 11, 16), "press", 50_000, 10, "w1"),
        work(date(2026, 11, 16), "press", 50_000, 12, "w1"),
        work(date(2026, 11, 23), "press", 52_500, 8, "w2"),
        work(date(2026, 11, 23), "press", 52_500, 6, "w2"),
        work(date(2026, 11, 23), "press", None, 20, "w2"),
    ]

    summary = summarize(sets, INFO, TODAY, 8)

    (press,) = summary.exercises
    assert (press.id, press.name, press.workouts, press.last_day) == (
        "press",
        "Press",
        2,
        date(2026, 11, 23),
    )
    assert press.best_set.model_dump() == {
        "day": date(2026, 11, 23),
        "weight_g": 52_500,
        "level": None,
        "reps": 8,
    }
    assert press.est_1rm_g == 70_000  # 52.5 kg x 8 -> 66 500; 50 kg x 12 -> 70 000: the larger
    first, second = press.series
    assert first.model_dump() == {
        "day": date(2026, 11, 16),
        "top_weight_g": 50_000,
        "top_reps": 12,
        "volume_g": 50_000 * 10 + 50_000 * 12,
        "total_reps": 22,
    }
    assert second.model_dump() == {
        "day": date(2026, 11, 23),
        "top_weight_g": 52_500,
        "top_reps": 8,
        "volume_g": 52_500 * 8 + 52_500 * 6,
        "total_reps": 34,
    }


def test_volume_is_doubled_for_a_per_side_exercise_and_reps_are_not():
    sets = [work(date(2026, 11, 23), "curl", 12_000, 10)]

    (curl,) = summarize(sets, INFO, TODAY, 8).exercises

    assert curl.series[0].volume_g == 2 * 12_000 * 10
    assert curl.series[0].total_reps == 10
    assert curl.est_1rm_g == 16_000  # per hand: not doubled


def test_a_bodyweight_exercise_is_ranked_by_reps_and_has_no_estimate():
    sets = [
        work(date(2026, 11, 20), "press", None, 12, "w1"),
        work(date(2026, 11, 23), "press", None, 15, "w2"),
    ]

    (press,) = summarize(sets, INFO, TODAY, 8).exercises

    assert press.best_set.reps == 15
    assert press.best_set.day == date(2026, 11, 23)
    assert press.est_1rm_g is None
    assert [(p.top_weight_g, p.top_reps, p.volume_g) for p in press.series] == [
        (None, 12, 0),
        (None, 15, 0),
    ]


def test_a_level_only_set_is_kept_and_a_tie_goes_to_the_later_set():
    sets = [
        work(date(2026, 11, 16), "press", 40_000, 10, "w1", level=4),
        work(date(2026, 11, 23), "press", 40_000, 10, "w2", level=5),
        work(date(2026, 11, 24), "curl", None, None, "w3", level=7),
    ]

    summary = summarize(sets, INFO, TODAY, 8)

    by_id = {e.id: e for e in summary.exercises}
    assert by_id["press"].best_set.level == 5
    assert by_id["curl"].best_set.level == 7
    assert by_id["curl"].series[0].model_dump()["top_weight_g"] is None
    assert [e.id for e in summary.exercises] == ["curl", "press"]  # the latest day first


def test_a_zero_weight_is_a_weight():
    sets = [work(date(2026, 11, 23), "press", 0, 10), work(date(2026, 11, 23), "press", None, 30)]

    (press,) = summarize(sets, INFO, TODAY, 8).exercises

    assert press.best_set.weight_g == 0
    assert press.series[0].top_weight_g == 0
    assert press.est_1rm_g is None


def test_muscles_count_half_sets_per_iso_week_and_days_since():
    sets = [
        work(date(2026, 11, 16), "press", 50_000, 10, "w1"),  # the week before last
        work(date(2026, 11, 23), "press", 52_500, 8, "w2"),
        work(date(2026, 11, 23), "press", 52_500, 8, "w2"),
        work(date(2026, 11, 24), "curl", 12_000, 10, "w3"),
        work(date(2026, 9, 1), "curl", 10_000, 10, "w0"),  # before the window
    ]

    summary = summarize(sets, INFO, TODAY, 3)

    assert summary.week_starts == [date(2026, 11, 9), date(2026, 11, 16), date(2026, 11, 23)]
    assert [m.id for m in summary.muscles] == list(MUSCLES)
    muscles = {m.id: m for m in summary.muscles}
    assert [w.half_sets for w in muscles["chest"].weeks] == [0, 2, 4]
    assert [w.half_sets for w in muscles["triceps"].weeks] == [0, 1, 2]
    assert [w.half_sets for w in muscles["biceps"].weeks] == [0, 0, 2]
    assert muscles["chest"].last_day == date(2026, 11, 23)
    assert muscles["chest"].days_since == 2
    assert muscles["biceps"].last_day == date(2026, 11, 24)  # the older set is before the window
    assert muscles["biceps"].days_since == 1
    assert muscles["abs"].last_day is None
    assert muscles["abs"].days_since is None
    assert [w.half_sets for w in muscles["abs"].weeks] == [0, 0, 0]
    assert muscles["chest"].group == "chest"
    assert muscles["biceps"].group == "arms"


def test_a_set_of_an_unknown_exercise_and_a_future_day_are_harmless():
    sets = [work(date(2026, 11, 23), "gone", 1000, 1), work(date(2026, 11, 28), "press", 1000, 5)]

    summary = summarize(sets, INFO, TODAY, 1)

    assert [e.id for e in summary.exercises] == ["press"]
    chest = next(m for m in summary.muscles if m.id == "chest")
    assert chest.days_since == 0  # a workout dated ahead is "today", never a negative number
    assert chest.weeks[0].half_sets == 2
