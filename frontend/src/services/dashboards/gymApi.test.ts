import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWorkout, deleteWorkout, parseExercises, parseSummary, parseWorkout, parseWorkoutPage, replaceWorkout } from './gymApi';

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
    expect(parsed).toEqual([{ id: 'a', name: 'A', equipment: 'other', perSide: true, note: null, archived: false, muscles: [{ muscle: 'chest', role: 'primary' }] }]);
    expect(parseExercises({})).toBeNull();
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
    expect(parseSummary({ as_of: '2026-11-23' })).toBeNull();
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
});
