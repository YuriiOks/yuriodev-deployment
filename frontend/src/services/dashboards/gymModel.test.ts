import { describe, expect, it } from 'vitest';
import type { MuscleSummary, SeriesPoint, Workout } from './gymApi';
import { bodyWeightSeries, buildChart, buildInput, CHART_HEIGHT, CHART_WIDTH, draftFromWorkout, emptyDraft, emptySet, heatLevel, isNeglected, lastSetsOf, loadLevel, matchExercises, mostRecentMuscle, musclesHit, newEntry, recentExerciseIds, recoveryLevel, setChip, setCount, setsLabel, sideKind, thisWeekHalfSets, type Draft } from './gymModel';

const draftWith = (sets: Partial<ReturnType<typeof emptySet>>[]): Draft => {
  const entry = newEntry('crunches', 'Crunches');
  return { ...emptyDraft('2026-11-23'), entries: [{ ...entry, sets: sets.map((set) => ({ ...emptySet(), ...set })) }] };
};

describe('buildInput', () => {
  it('turns typed kilograms into exact grams and sends a zero', () => {
    const built = buildInput(draftWith([{ weight: '17.5', reps: '10' }, { weight: '0', reps: '12', warmup: true }, { reps: '15' }, { level: '7' }]));
    expect(built).toEqual({
      ok: true,
      input: {
        day: '2026-11-23',
        entries: [
          {
            exercise_id: 'crunches',
            sets: [
              { weight_g: 17500, reps: 10, warmup: false },
              { weight_g: 0, reps: 12, warmup: true },
              { reps: 15, warmup: false },
              { level: 7, warmup: false },
            ],
          },
        ],
      },
    });
  });

  it('leaves out what is empty and trims what is typed', () => {
    const base = draftWith([{ reps: '5' }]);
    const draft: Draft = { ...base, title: '  Legs  ', note: ' ', feel: 2, entries: [{ ...base.entries[0], setup: ' seat 3 ', note: 'n' }] };
    const built = buildInput(draft);
    expect(built.ok && built.input).toMatchObject({ title: 'Legs', feel: 2, entries: [{ setup: 'seat 3', note: 'n' }] });
    expect(built.ok && 'note' in built.input).toBe(false);
  });

  it('names the first problem', () => {
    expect(buildInput(emptyDraft('2026-11-23'))).toEqual({ ok: false, problem: 'noEntries' });
    expect(buildInput(draftWith([{}]))).toEqual({ ok: false, problem: 'emptySet' });
    expect(buildInput(draftWith([{ weight: '1.2345' }]))).toEqual({ ok: false, problem: 'badWeight' });
    expect(buildInput(draftWith([{ weight: '-3', reps: '1' }]))).toEqual({ ok: false, problem: 'badWeight' });
    expect(buildInput(draftWith([{ reps: '1001' }]))).toEqual({ ok: false, problem: 'badReps' });
    expect(buildInput(draftWith([{ reps: 'x' }]))).toEqual({ ok: false, problem: 'badReps' });
    expect(buildInput(draftWith([{ level: '1000' }]))).toEqual({ ok: false, problem: 'badLevel' });
    expect(buildInput({ ...draftWith([{ reps: '1' }]), day: '' })).toEqual({ ok: false, problem: 'badDay' });
  });
});

describe('draftFromWorkout', () => {
  it('fills the form with a workout, weights back to kilograms, and builds the same body again', () => {
    const workout: Workout = {
      id: 'w',
      day: '2026-11-20',
      kind: 'strength',
      durationMin: null,
      title: 'Push day',
      note: null,
      feel: 4,
      entries: [{ id: 'e', exerciseId: 'crunches', exerciseName: 'Crunches', setup: 'Seat 4', feel: null, note: null, sets: [{ id: 's', weightG: 42500, level: null, reps: 8, warmup: true, note: null }] }],
    };
    const draft = draftFromWorkout(workout);
    expect(draft.entries[0].sets[0]).toMatchObject({ weight: '42.5', reps: '8', level: '', warmup: true });
    expect(buildInput(draft)).toEqual({
      ok: true,
      input: { day: '2026-11-20', title: 'Push day', feel: 4, entries: [{ exercise_id: 'crunches', setup: 'Seat 4', sets: [{ weight_g: 42500, reps: 8, warmup: true }] }] },
    });
  });
});

describe('stretch and cardio sessions', () => {
  const session = (kind: Draft['kind'], duration: string, note = ''): Draft => ({ ...emptyDraft('2026-11-23'), kind, duration, note });

  it('needs no exercise outside strength, and sends the kind and the minutes', () => {
    expect(buildInput(session('stretch', '20', 'hips'))).toEqual({ ok: true, input: { day: '2026-11-23', note: 'hips', kind: 'stretch', duration_min: 20, entries: [] } });
    expect(buildInput(session('cardio', ''))).toEqual({ ok: true, input: { day: '2026-11-23', kind: 'cardio', entries: [] } });
    expect(buildInput(session('strength', ''))).toEqual({ ok: false, problem: 'noEntries' });
  });

  it('refuses minutes that are not a whole number from 1 to 1440, and ignores them for strength', () => {
    for (const bad of ['0', '1441', '2.5', 'abc', '-3']) expect(buildInput(session('cardio', bad))).toEqual({ ok: false, problem: 'badDuration' });
    const strength = { ...draftWith([{ reps: '5' }]), duration: '999999' };
    expect(buildInput(strength)).toMatchObject({ ok: true });
    expect('duration_min' in (buildInput(strength) as { input: object }).input).toBe(false);
  });

  it('sends no exercise for a session whose rows the form hides', () => {
    const switched = { ...draftWith([{ reps: '5' }]), kind: 'stretch' as const, duration: '10' };
    expect(buildInput(switched)).toEqual({ ok: true, input: { day: '2026-11-23', kind: 'stretch', duration_min: 10, entries: [] } });
  });

  it('fills the form with the minutes of an edited session', () => {
    const workout = { id: 'w', day: '2026-11-20', kind: 'cardio', durationMin: 35, title: null, note: null, feel: null, entries: [] } as unknown as Workout;
    expect(draftFromWorkout(workout)).toMatchObject({ kind: 'cardio', duration: '35', entries: [] });
  });
});

describe('showing sets', () => {
  it('writes a set as a chip', () => {
    const words = { level: 'lvl' };
    expect(setChip({ weightG: 17500, level: null, reps: 10 }, words)).toBe('17.5 × 10');
    expect(setChip({ weightG: 0, level: null, reps: 12 }, words)).toBe('0 × 12');
    expect(setChip({ weightG: null, level: 7, reps: 10 }, words)).toBe('lvl 7 × 10');
    expect(setChip({ weightG: null, level: null, reps: 20 }, words)).toBe('20');
    expect(setChip({ weightG: 20000, level: null, reps: null }, words)).toBe('20');
    expect(setChip({ weightG: null, level: null, reps: null }, words)).toBe('');
  });

  it('counts the sets of a workout', () => {
    const workout = { entries: [{ sets: [{}, {}] }, { sets: [{}] }] } as unknown as Workout;
    expect(setCount(workout)).toBe(3);
  });
});

describe('muscles', () => {
  it('writes half-sets as sets', () => {
    expect(setsLabel(0)).toBe('0');
    expect(setsLabel(5)).toBe('2.5');
    expect(setsLabel(6)).toBe('3');
  });

  it('takes the current week, the last of the list', () => {
    const muscle = { weeks: [{ weekStart: 'a', halfSets: 4 }, { weekStart: 'b', halfSets: 7 }] } as unknown as MuscleSummary;
    expect(thisWeekHalfSets(muscle)).toBe(7);
    expect(thisWeekHalfSets({ weeks: [] } as unknown as MuscleSummary)).toBe(0);
  });

  const muscle = (daysSince: number | null, half: number) => ({ id: 'chest', group: 'chest', lastDay: null, daysSince, weeks: [{ weekStart: 'a', halfSets: half }] }) as unknown as MuscleSummary;

  it('steps the load by the sets of the week: none, under 3, 3 to 5, 6 to 9, 10 to 14, 15 and more', () => {
    expect([0, 1, 5, 6, 11, 12, 19, 20, 29, 30, 80].map(loadLevel)).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
  });

  it('steps the recovery by the days since: never, 14 and more, 7 to 13, 4 to 6, 2 to 3, yesterday and today', () => {
    expect([null, 40, 14, 13, 7, 6, 4, 3, 2, 1, 0].map(recoveryLevel)).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
  });

  it('picks the level by the mode, and counts the muscles hit and the neglected ones', () => {
    expect(heatLevel(muscle(3, 12), 'load')).toBe(3);
    expect(heatLevel(muscle(3, 12), 'recovery')).toBe(4);
    expect(isNeglected(muscle(null, 0))).toBe(true);
    expect(isNeglected(muscle(7, 0))).toBe(true);
    expect(isNeglected(muscle(6, 0))).toBe(false);
    expect(musclesHit([muscle(1, 2), muscle(9, 0), muscle(null, 0)])).toBe(1);
  });

  it('starts the detail on the muscle trained most recently', () => {
    const a = { ...muscle(4, 0), id: 'abs' } as MuscleSummary;
    const b = { ...muscle(1, 0), id: 'biceps' } as MuscleSummary;
    const c = { ...muscle(1, 0), id: 'calves' } as MuscleSummary;
    expect(mostRecentMuscle([muscle(null, 0), a, b, c])?.id).toBe('biceps');
    expect(mostRecentMuscle([muscle(null, 0)])).toBeNull();
    expect(mostRecentMuscle([])).toBeNull();
  });
});

describe('the body-weight series', () => {
  it('turns the newest-first log into an oldest-first series of weights', () => {
    const series = bodyWeightSeries([{ day: '2026-11-20', weightG: 80000 }, { day: '2026-11-10', weightG: 80400 }]);
    expect(series.map((point) => [point.day, point.topWeightG])).toEqual([['2026-11-10', 80400], ['2026-11-20', 80000]]);
    expect(buildChart(series, (point) => point.topWeightG).points).toHaveLength(2);
  });
});

describe('matchExercises', () => {
  const ex = (id: string, name: string, archived = false) => ({ id, name, archived });
  const catalogue = [ex('a', 'Cable crossover'), ex('b', 'Chest press machine'), ex('c', 'Incline chest press'), ex('d', 'Pec fly machine'), ex('e', 'Old chest fly', true), ex('f', 'Crunches')];

  it('offers the recent ones first, then the rest by name, when nothing is typed', () => {
    expect(matchExercises(catalogue, ['d', 'f'], '').map((e) => e.id)).toEqual(['d', 'f', 'a', 'b', 'c', 'e']);
  });

  it('keeps names that have what was typed: a start first, then a word start, then the middle, archived last', () => {
    expect(matchExercises(catalogue, [], 'CHEST').map((e) => e.id)).toEqual(['b', 'c', 'e']);
    expect(matchExercises(catalogue, [], 'ess').map((e) => e.id)).toEqual(['b', 'c']);
    expect(matchExercises(catalogue, [], 'zzz')).toEqual([]);
  });

  it('shows at most eight, and the more recent of two equal fits first', () => {
    const many = Array.from({ length: 20 }, (_, i) => ex(`x${i}`, `Press ${String.fromCharCode(97 + i)}`));
    expect(matchExercises(many, [], 'press')).toHaveLength(8);
    expect(matchExercises(many, ['x5'], 'press')[0].id).toBe('x5');
  });
});

describe('per hand or per side', () => {
  it('says hand for a dumbbell and side for any other per-side weight, nothing for a whole load', () => {
    expect(sideKind({ perSide: true, equipment: 'dumbbell' })).toBe('hand');
    expect(sideKind({ perSide: true, equipment: 'machine' })).toBe('side');
    expect(sideKind({ perSide: true, equipment: 'barbell' })).toBe('side');
    expect(sideKind({ perSide: false, equipment: 'dumbbell' })).toBeNull();
  });
});

describe('repeating an exercise', () => {
  const sets = (list: [number | null, number, boolean][]) => list.map(([weightG, reps, warmup], i) => ({ id: `s${i}`, weightG, level: null, reps, warmup, note: null }));
  const workouts = [
    { id: 'w2', day: '2026-11-20', title: null, note: null, feel: null, entries: [{ id: 'e', exerciseId: 'press', exerciseName: 'Press', setup: null, feel: null, note: null, sets: sets([[20000, 12, true], [40000, 10, false], [42500, 8, false]]) }] },
    { id: 'w1', day: '2026-11-13', title: null, note: null, feel: null, entries: [{ id: 'f', exerciseId: 'fly', exerciseName: 'Fly', setup: null, feel: null, note: null, sets: sets([[35000, 12, false]]) }] },
  ] as unknown as Workout[];

  it('takes the sets of the latest workout that has the exercise, without the warm-ups', () => {
    expect(lastSetsOf(workouts, 'press')?.map((set) => [set.weight, set.reps, set.warmup])).toEqual([['40', '10', false], ['42.5', '8', false]]);
    expect(lastSetsOf(workouts, 'fly')?.map((set) => set.weight)).toEqual(['35']);
    expect(lastSetsOf(workouts, 'crunches')).toBeNull();
  });

  it('lists the exercises most recently done first, each once', () => {
    expect(recentExerciseIds(workouts)).toEqual(['press', 'fly']);
  });
});

describe('buildChart', () => {
  const point = (day: string, top: number | null): SeriesPoint => ({ day, topWeightG: top, topLevel: null, topReps: null, volumeG: 0, bodyWeightG: null, totalReps: 0 });
  const pick = (p: SeriesPoint) => p.topWeightG;

  it('has nothing to draw without values', () => {
    expect(buildChart([], pick).points).toEqual([]);
    expect(buildChart([point('2026-11-01', null)], pick).path).toBe('');
  });

  it('spreads the workouts along the width and scales the values to the height, the highest at the top', () => {
    const chart = buildChart([point('2026-11-01', 40000), point('2026-11-08', null), point('2026-11-15', 50000), point('2026-11-22', 45000)], pick);
    expect(chart.points.map((p) => p.day)).toEqual(['2026-11-01', '2026-11-15', '2026-11-22']);
    expect(chart.points[0].x).toBeLessThan(chart.points[2].x);
    expect(chart.points[1].y).toBeLessThan(chart.points[0].y);
    expect(chart.points.every((p) => p.x >= 0 && p.x <= CHART_WIDTH && p.y >= 0 && p.y <= CHART_HEIGHT)).toBe(true);
    expect(chart.path.startsWith('M ')).toBe(true);
    expect(chart.path.match(/L /g)).toHaveLength(2);
    expect(chart.ticks.map((tick) => tick.value)).toEqual([40000, 45000, 50000]);
  });

  it('puts a flat line or a single point in the middle, not on an edge', () => {
    const one = buildChart([point('2026-11-01', 40000)], pick);
    expect(one.points).toHaveLength(1);
    expect(one.points[0].y).toBeGreaterThan(0);
    expect(one.points[0].y).toBeLessThan(CHART_HEIGHT);
    const flat = buildChart([point('2026-11-01', 40000), point('2026-11-08', 40000)], pick);
    expect(flat.points[0].y).toBe(flat.points[1].y);
    expect(flat.max).toBeGreaterThan(flat.min);
    expect(flat.min).toBeLessThan(40000);
    expect(flat.max).toBeGreaterThan(40000);
  });

  it('puts the ticks on round numbers around the values and draws in the size it is given', () => {
    const chart = buildChart([point('2026-11-01', 41200), point('2026-11-08', 52500)], pick, 320, 160);
    expect(chart.ticks.map((tick) => tick.value)).toEqual([40000, 45000, 50000, 55000]);
    expect(chart.min).toBe(40000);
    expect(chart.max).toBe(55000);
    expect([chart.width, chart.height]).toEqual([320, 160]);
    expect(chart.points.every((p) => p.x <= 320 && p.y <= 160)).toBe(true);
    expect(chart.ticks[0].y).toBeGreaterThan(chart.ticks[3].y);
  });
});
