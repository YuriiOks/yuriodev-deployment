import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWorkout, deleteBodyWeight, deleteWorkout, parseBodyWeights, parseExercises, parseMuscleDetail, parseProfile, parseSummary, parseWorkout, parseWorkoutPage, replaceWorkout, saveBodyWeight } from './gymApi';

const rawWorkout = {
  id: 'w-1',
  day: '2026-11-20',
  title: null,
  note: null,
  feel: 3,
  entries: [
    {
      id: 'e-1',
      exercise_id: 'crunches',
      exercise_name: 'Crunches',
      position: 0,
      setup: null,
      feel: null,
      note: null,
      sets: [
        { id: 's-1', position: 0, weight_g: null, level: null, reps: 20, warmup: false, note: null },
        { id: 's-2', position: 1, weight_g: 17500, level: 4, reps: 8, warmup: true, note: 'slow' },
        { position: 2, reps: 1 },
      ],
    },
    { id: 'broken' },
  ],
};

describe('the gym parsers', () => {
  it('reads a workout and drops what it cannot use', () => {
    const parsed = parseWorkout(rawWorkout);
    expect(parsed?.day).toBe('2026-11-20');
    expect(parsed?.feel).toBe(3);
    expect(parsed?.entries).toHaveLength(1);
    expect(parsed?.entries[0].sets.map((set) => [set.weightG, set.level, set.reps, set.warmup, set.note])).toEqual([
      [null, null, 20, false, null],
      [17500, 4, 8, true, 'slow'],
    ]);
    expect(parseWorkout({ id: 'x' })).toBeNull();
    expect(parseWorkout('nope')).toBeNull();
  });

  it('keeps a float or a string weight out: grams are whole numbers', () => {
    const parsed = parseWorkout({ ...rawWorkout, entries: [{ ...rawWorkout.entries[0], sets: [{ id: 's', weight_g: 17.5, reps: '8', warmup: false }] }] });
    expect(parsed?.entries[0].sets[0]).toMatchObject({ weightG: null, reps: null });
  });

  it('reads a page of workouts with its cursor, and refuses a body that is not one', () => {
    expect(parseWorkoutPage({ workouts: [rawWorkout, 5], next_cursor: 'abc' })).toMatchObject({ nextCursor: 'abc', workouts: [{ id: 'w-1' }] });
    expect(parseWorkoutPage({ workouts: [] })?.nextCursor).toBeNull();
    expect(parseWorkoutPage({})).toBeNull();
  });

  it('reads the catalogue: unknown muscles and roles are dropped, unknown equipment is "other"', () => {
    const parsed = parseExercises({
      exercises: [
        { id: 'a', name: 'A', equipment: 'sled', per_side: true, note: null, archived: false, muscles: [{ muscle: 'chest', role: 'primary' }, { muscle: 'wings', role: 'primary' }, { muscle: 'abs', role: 'tertiary' }] },
        { name: 'no id' },
      ],
    });
    expect(parsed).toEqual([{ id: 'a', name: 'A', equipment: 'other', perSide: true, barG: null, note: null, archived: false, muscles: [{ muscle: 'chest', role: 'primary' }] }]);
    expect(parseExercises({})).toBeNull();
    expect(parseExercises({ exercises: [{ id: 'b', name: 'B', bar_g: 20000 }, { id: 'c', name: 'C', bar_g: 20.5 }] })?.map((e) => e.barG)).toEqual([20000, null]);
  });

  it('reads one muscle with its weeks and its exercises, and drops what it cannot use', () => {
    const parsed = parseMuscleDetail({
      id: 'chest',
      group: 'chest',
      as_of: '2026-11-23',
      last_day: '2026-11-20',
      days_since: 3,
      week_starts: ['2026-11-16', '2026-11-23'],
      weeks: [{ week_start: '2026-11-16', half_sets: 4 }, { week_start: '2026-11-23', half_sets: 5 }, { nope: 1 }],
      exercises: [
        { id: 'press', name: 'Press', equipment: 'machine', per_side: false, bar_g: null, role: 'primary', last_day: '2026-11-20', last_sets: [{ weight_g: 40000, level: null, reps: 10 }, 7] },
        { id: 'fly', name: 'Fly', equipment: 'sled', per_side: true, bar_g: 20000, role: 'secondary', last_day: null, last_sets: [] },
        { id: 'odd', name: 'Odd', role: 'tertiary' },
      ],
    });
    expect(parsed?.weeks).toEqual([{ weekStart: '2026-11-16', halfSets: 4 }, { weekStart: '2026-11-23', halfSets: 5 }]);
    expect(parsed?.exercises.map((e) => [e.id, e.role, e.equipment, e.barG, e.lastSets.length])).toEqual([['press', 'primary', 'machine', null, 1], ['fly', 'secondary', 'other', 20000, 0]]);
    expect(parsed?.exercises[0].lastSets[0]).toEqual({ weightG: 40000, level: null, reps: 10 });
    expect(parseMuscleDetail({ id: 'wings', as_of: '2026-11-23' })).toBeNull();
    expect(parseMuscleDetail({ id: 'chest' })).toBeNull();
  });

  it('reads the last workout of a muscle, in the summary and in its own answer, and drops one it cannot use', () => {
    const summary = parseSummary({
      as_of: '2026-11-23',
      exercises: [],
      muscles: [
        { id: 'chest', last_day: '2026-11-20', days_since: 3, weeks: [], last_workout: { id: 'w-1', day: '2026-11-20', kind: 'strength', title: 'Push' } },
        { id: 'abs', weeks: [], last_workout: { id: 'w-2', day: '2026-11-21', kind: 'yoga', title: 5 } },
        { id: 'quads', weeks: [], last_workout: { day: '2026-11-21' } },
        { id: 'calves', weeks: [] },
      ],
    });
    expect(summary?.muscles.map((m) => m.lastWorkout)).toEqual([{ id: 'w-1', day: '2026-11-20', kind: 'strength', title: 'Push' }, { id: 'w-2', day: '2026-11-21', kind: 'strength', title: null }, null, null]);
    const detail = parseMuscleDetail({ id: 'chest', as_of: '2026-11-23', last_workout: { id: 'w-1', day: '2026-11-20', kind: 'cardio', title: null } });
    expect(detail?.lastWorkout).toEqual({ id: 'w-1', day: '2026-11-20', kind: 'cardio', title: null });
  });

  it('reads the kind and minutes of a workout, strength when the kind is missing or unknown', () => {
    expect(parseWorkout({ ...rawWorkout, kind: 'cardio', duration_min: 35, entries: [] })).toMatchObject({ kind: 'cardio', durationMin: 35, entries: [] });
    expect(parseWorkout({ ...rawWorkout, kind: 'yoga', duration_min: 2.5 })).toMatchObject({ kind: 'strength', durationMin: null });
    expect(parseWorkout(rawWorkout)).toMatchObject({ kind: 'strength', durationMin: null });
  });

  it('reads the profile, and the done and planned sessions of the summary', () => {
    expect(parseProfile({ height_mm: 1800, goal: 'g', plan_strength: 3, plan_stretch: 2, plan_cardio: 1, limitations: 'l' })).toEqual({ heightMm: 1800, goal: 'g', plan: { strength: 3, stretch: 2, cardio: 1 }, limitations: 'l' });
    expect(parseProfile({})).toEqual({ heightMm: null, goal: null, plan: { strength: 0, stretch: 0, cardio: 0 }, limitations: null });
    expect(parseProfile('nope')).toBeNull();
    const summary = parseSummary({ as_of: '2026-11-23', muscles: [], exercises: [], done: { strength: 1, stretch: 'x' }, plan: { strength: 3, cardio: 2 } });
    expect(summary?.done).toEqual({ strength: 1, stretch: 0, cardio: 0 });
    expect(summary?.plan).toEqual({ strength: 3, stretch: 0, cardio: 2 });
  });

  it('reads the body-weight log and keeps only whole grams', () => {
    expect(parseBodyWeights({ weights: [{ day: '2026-11-20', weight_g: 80400 }, { day: '2026-11-19', weight_g: 80.4 }, { weight_g: 1 }] })).toEqual([{ day: '2026-11-20', weightG: 80400 }]);
    expect(parseBodyWeights({})).toBeNull();
  });

  it('reads the summary', () => {
    const parsed = parseSummary({
      as_of: '2026-11-23',
      weeks: 2,
      week_starts: ['2026-11-16', '2026-11-23'],
      muscles: [{ id: 'chest', group: 'chest', last_day: '2026-11-20', days_since: 3, weeks: [{ week_start: '2026-11-16', half_sets: 4 }, { week_start: '2026-11-23', half_sets: 5 }] }, { id: 'wings' }],
      exercises: [{ id: 'crunches', name: 'Crunches', equipment: 'bodyweight', per_side: false, last_day: '2026-11-20', workouts: 3, best_set: { day: '2026-11-20', weight_g: null, level: null, reps: 30 }, est_1rm_g: null, series: [{ day: '2026-11-20', top_weight_g: null, top_reps: 30, volume_g: 0, total_reps: 30 }, { nope: 1 }] }],
    });
    expect(parsed?.muscles).toHaveLength(1);
    expect(parsed?.muscles[0]).toMatchObject({ id: 'chest', daysSince: 3, weeks: [{ halfSets: 4 }, { halfSets: 5 }] });
    expect(parsed?.exercises[0]).toMatchObject({ workouts: 3, est1rmG: null, bestSet: { reps: 30, weightG: null } });
    expect(parsed?.exercises[0].series).toHaveLength(1);
    expect(parsed?.currentWeek).toEqual({ workouts: 0, workSets: 0 });
    expect(parseSummary({ as_of: '2026-11-23' })).toBeNull();
  });

  it('reads the week totals, the top level and the body weight of a point', () => {
    const parsed = parseSummary({
      as_of: '2026-11-23',
      weeks: 1,
      week_starts: ['2026-11-23'],
      current_week: { workouts: 2, work_sets: 19 },
      muscles: [],
      exercises: [{ id: 'pull', name: 'Pull-ups', equipment: 'bodyweight', per_side: false, bar_g: 15000, last_day: '2026-11-23', workouts: 1, best_set: null, est_1rm_g: null, series: [{ day: '2026-11-23', top_weight_g: null, top_level: 7, top_reps: 8, volume_g: 640000, body_weight_g: 80000, total_reps: 8 }] }],
    });
    expect(parsed?.currentWeek).toEqual({ workouts: 2, workSets: 19 });
    expect(parsed?.exercises[0]).toMatchObject({ barG: 15000 });
    expect(parsed?.exercises[0].series[0]).toMatchObject({ topLevel: 7, bodyWeightG: 80000, volumeG: 640000 });
  });
});

describe('the gym calls', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('uses POST, PUT and DELETE on the workout addresses', async () => {
    const seen: { method: string; url: string }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        seen.push({ method: init?.method ?? 'GET', url });
        return init?.method === 'DELETE' ? new Response(null, { status: 204 }) : new Response(JSON.stringify(rawWorkout), { status: 200, headers: { 'content-type': 'application/json' } });
      }),
    );
    const input = { day: '2026-11-20', entries: [{ exercise_id: 'crunches', sets: [{ reps: 20, warmup: false }] }] };
    await createWorkout(input);
    await replaceWorkout('w-1', input);
    await deleteWorkout('w-1');
    expect(seen).toEqual([
      { method: 'POST', url: '/api/dashboards/v1/gym/workouts' },
      { method: 'PUT', url: '/api/dashboards/v1/gym/workouts/w-1' },
      { method: 'DELETE', url: '/api/dashboards/v1/gym/workouts/w-1' },
    ]);
  });

  it('logs and removes a body weight by its day', async () => {
    const seen: { method: string; url: string; body: unknown }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        seen.push({ method: init?.method ?? 'GET', url, body: init?.body ? JSON.parse(String(init.body)) : null });
        return init?.method === 'DELETE' ? new Response(null, { status: 204 }) : new Response(JSON.stringify({ day: '2026-11-20', weight_g: 80400 }), { status: 201, headers: { 'content-type': 'application/json' } });
      }),
    );
    await saveBodyWeight('2026-11-20', 80400);
    await deleteBodyWeight('2026-11-20');
    expect(seen).toEqual([
      { method: 'POST', url: '/api/dashboards/v1/gym/body-weight', body: { day: '2026-11-20', weight_g: 80400 } },
      { method: 'DELETE', url: '/api/dashboards/v1/gym/body-weight/2026-11-20', body: null },
    ]);
  });
});
