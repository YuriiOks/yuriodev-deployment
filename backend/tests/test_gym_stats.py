"""The gym summary maths, with no database: work sets in, integer figures out."""

from datetime import UTC, date, datetime

import pytest

from src.dashboards.gym.muscles import MUSCLE_GROUPS, MUSCLES
from src.dashboards.gym.stats import (
    BodyWeights,
    ExerciseInfo,
    LoggedSet,
    WorkSet,
    estimate_1rm_g,
    latest_sets,
    monday,
    muscle_detail,
    set_load_g,
    summarize,
)

TODAY = date(2026, 11, 25)  # a Wednesday
PRESS = ExerciseInfo("Press", "machine", False, [("chest", "primary"), ("triceps", "secondary")])
CURL = ExerciseInfo("Curl", "dumbbell", True, [("biceps", "primary")])
INFO = {"press": PRESS, "curl": CURL}


def work(day, exercise, weight, reps, workout="w", level=None):
    return WorkSet(day, workout, exercise, weight, level, reps)


def test_the_muscle_catalogue_is_the_fixed_set_with_its_groups():
    assert len(MUSCLES) == 25
    assert len(set(MUSCLES)) == 25
    assert dict(MUSCLE_GROUPS)["front_delts"] == "shoulders"
    assert dict(MUSCLE_GROUPS)["traps"] == "back"
    assert dict(MUSCLE_GROUPS)["upper_chest"] == "chest"
    assert all(len(muscle) <= 16 for muscle in MUSCLES)  # the column's width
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
        "top_level": None,
        "top_reps": 12,
        "volume_g": 50_000 * 10 + 50_000 * 12,
        "body_weight_g": None,
        "total_reps": 22,
    }
    assert second.model_dump() == {
        "day": date(2026, 11, 23),
        "top_weight_g": 52_500,
        "top_level": None,
        "top_reps": 8,
        "volume_g": 52_500 * 8 + 52_500 * 6,
        "body_weight_g": None,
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


def test_a_muscle_remembers_the_latest_workout_that_trained_it_with_its_kind_and_title():
    def at(hour):
        return datetime(2026, 11, 23, hour, tzinfo=UTC)

    sets = [
        WorkSet(date(2026, 11, 16), "w1", "press", 50_000, None, 10, "strength", "Old", at(9)),
        WorkSet(date(2026, 11, 23), "w2", "press", 52_500, None, 8, "strength", "Morning", at(9)),
        WorkSet(date(2026, 11, 23), "w3", "press", 55_000, None, 6, "strength", None, at(18)),
        WorkSet(date(2026, 11, 24), "w4", "curl", 12_000, None, 10, "strength", "Arms", at(9)),
    ]

    muscles = {m.id: m for m in summarize(sets, INFO, TODAY, 4).muscles}

    assert muscles["chest"].last_workout.model_dump() == {
        "id": "w3",  # the later entry of the same day
        "day": date(2026, 11, 23),
        "kind": "strength",
        "title": None,
    }
    assert muscles["triceps"].last_workout.id == "w3"  # a secondary muscle counts too
    assert muscles["biceps"].last_workout.title == "Arms"
    assert muscles["abs"].last_workout is None
    assert all(m.last_workout is None for m in summarize([], INFO, TODAY, 1).muscles)


def test_a_muscle_detail_carries_the_same_last_workout():
    stamp = datetime(2026, 11, 20, 9, tzinfo=UTC)
    day = date(2026, 11, 20)
    logged = [LoggedSet(day, stamp, "w1", "press", 0, 0, 50_000, None, 8, "cardio", "T")]

    detail = muscle_detail("chest", logged, INFO, TODAY, 2)

    last = detail.last_workout
    assert (last.id, last.kind, last.title) == ("w1", "cardio", "T")
    assert muscle_detail("abs", logged, INFO, TODAY, 2).last_workout is None


def test_the_current_week_has_its_workouts_and_work_sets():
    sets = [
        work(date(2026, 11, 22), "press", 50_000, 10, "last-week"),  # a Sunday: the week before
        work(date(2026, 11, 23), "press", 52_500, 8, "w1"),
        work(date(2026, 11, 23), "press", 52_500, 6, "w1"),
        work(date(2026, 11, 25), "curl", 12_000, 10, "w2"),
    ]

    summary = summarize(sets, INFO, TODAY, 4)

    assert summary.current_week.model_dump() == {"workouts": 2, "work_sets": 3}
    empty = summarize([], INFO, TODAY, 1)
    assert empty.current_week.model_dump() == {"workouts": 0, "work_sets": 0}


def test_a_set_of_an_unknown_exercise_and_a_future_day_are_harmless():
    sets = [work(date(2026, 11, 23), "gone", 1000, 1), work(date(2026, 11, 28), "press", 1000, 5)]

    summary = summarize(sets, INFO, TODAY, 1)

    assert [e.id for e in summary.exercises] == ["press"]
    chest = next(m for m in summary.muscles if m.id == "chest")
    assert chest.days_since == 0  # a workout dated ahead is "today", never a negative number
    assert chest.weeks[0].half_sets == 2


def test_the_best_level_only_set_is_the_highest_level_not_the_first():
    sets = [
        work(date(2026, 11, 16), "curl", None, 10, "w1", level=9),
        work(date(2026, 11, 23), "curl", None, 10, "w2", level=4),
        work(date(2026, 11, 23), "curl", None, 12, "w2", level=6),
    ]

    (curl,) = summarize(sets, INFO, TODAY, 8).exercises

    assert (curl.best_set.level, curl.best_set.day) == (9, date(2026, 11, 16))
    assert [p.top_level for p in curl.series] == [9, 6]


def test_a_bar_is_added_once_to_the_per_side_load_in_volume_and_the_estimate():
    plated = ExerciseInfo("Sled press", "machine", True, [("quads", "primary")], bar_g=40_000)
    bare = ExerciseInfo("Press", "machine", False, [("chest", "primary")], bar_g=20_000)
    info = {"sled": plated, "bar": bare}
    sets = [
        work(date(2026, 11, 23), "sled", 50_000, 10, "w"),
        work(date(2026, 11, 23), "bar", 30_000, 5, "w"),
    ]

    summary = summarize(sets, info, TODAY, 8)

    by_id = {e.id: e for e in summary.exercises}
    assert set_load_g(50_000, plated) == 140_000
    assert by_id["sled"].series[0].volume_g == 140_000 * 10
    assert by_id["sled"].bar_g == 40_000
    assert by_id["sled"].est_1rm_g == estimate_1rm_g(140_000, 10)  # the whole load, not a hand
    assert by_id["bar"].series[0].volume_g == 50_000 * 5
    assert by_id["bar"].est_1rm_g == estimate_1rm_g(50_000, 5)
    assert by_id["bar"].best_set.weight_g == 30_000  # the entered weight is what the set shows


def test_weightless_bodyweight_sets_use_the_latest_body_weight_on_or_before_the_day():
    pull = ExerciseInfo("Pull-ups", "bodyweight", False, [("lats", "primary")])
    weights = BodyWeights([(date(2026, 11, 20), 80_000), (date(2026, 11, 1), 82_000)])
    sets = [
        work(date(2026, 11, 19), "pull", None, 8, "w1"),  # the 1 November weight is the latest
        work(date(2026, 11, 20), "pull", None, 8, "w2"),
        work(date(2026, 11, 23), "pull", None, 5, "w3"),
        work(date(2026, 11, 23), "pull", 10_000, 5, "w3"),  # a set with a weight keeps its own
    ]

    (summary,) = summarize(sets, {"pull": pull}, TODAY, 8, weights).exercises

    assert [(p.volume_g, p.body_weight_g) for p in summary.series] == [
        (82_000 * 8, 82_000),
        (80_000 * 8, 80_000),
        (80_000 * 5 + 10_000 * 5, 80_000),
    ]
    assert weights.on(date(2026, 10, 31)) is None
    (none,) = summarize(sets[:1], {"pull": pull}, TODAY, 8).exercises
    assert (none.series[0].volume_g, none.series[0].body_weight_g) == (0, None)


def _logged(day, workout, exercise, entry, position, weight, reps, hour=9):
    stamp = datetime(day.year, day.month, day.day, hour, tzinfo=UTC)
    return LoggedSet(day, stamp, workout, exercise, entry, position, weight, None, reps)


def test_the_latest_sets_are_those_of_the_newest_workout_in_the_order_done():
    logged = [
        _logged(date(2026, 11, 16), "w1", "press", 0, 0, 40_000, 10),
        _logged(date(2026, 11, 23), "w2", "press", 0, 1, 50_000, 8),
        _logged(date(2026, 11, 23), "w2", "press", 0, 0, 52_500, 8),
        _logged(date(2026, 11, 23), "w3", "press", 0, 0, 55_000, 6, hour=18),  # later that day
        _logged(date(2026, 11, 20), "w4", "curl", 1, 0, 12_000, 10),
    ]

    last = latest_sets(logged)

    assert [(s.workout_id, s.weight_g) for s in last["press"]] == [("w3", 55_000)]
    assert [s.weight_g for s in last["curl"]] == [12_000]
    sets = latest_sets(logged[1:3])["press"]
    assert [s.weight_g for s in sets] == [52_500, 50_000]


def test_a_muscle_detail_lists_its_exercises_with_their_latest_sets():
    other = ExerciseInfo("Fly", "machine", False, [("chest", "secondary")])
    skipped = ExerciseInfo("Never done", "machine", False, [("chest", "secondary")])
    info = {"press": PRESS, "curl": CURL, "fly": other, "skipped": skipped}
    logged = [
        _logged(date(2026, 11, 16), "w1", "press", 0, 0, 50_000, 10),
        _logged(date(2026, 11, 23), "w2", "press", 0, 0, 52_500, 8),
        _logged(date(2026, 11, 23), "w2", "press", 0, 1, 52_500, 6),
        _logged(date(2026, 11, 20), "w3", "fly", 0, 0, 30_000, 12),
        _logged(date(2026, 11, 24), "w4", "curl", 0, 0, 12_000, 10),  # trains no chest
    ]

    detail = muscle_detail("chest", logged, info, TODAY, 3)

    assert (detail.id, detail.group, detail.last_day, detail.days_since) == (
        "chest",
        "chest",
        date(2026, 11, 23),
        2,
    )
    assert [w.half_sets for w in detail.weeks] == [0, 2 + 1, 4]  # the fly adds a half-set
    assert [(e.id, e.role, e.last_day) for e in detail.exercises] == [
        ("press", "primary", date(2026, 11, 23)),
        ("fly", "secondary", date(2026, 11, 20)),
        ("skipped", "secondary", None),
    ]
    assert [(s.weight_g, s.reps) for s in detail.exercises[0].last_sets] == [
        (52_500, 8),
        (52_500, 6),
    ]
    assert detail.exercises[2].last_sets == []
