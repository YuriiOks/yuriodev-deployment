import { describe, expect, it } from 'vitest';
import type { MuscleSummary, SeriesPoint, Workout } from './gymApi';
import { barPercent, buildChart, buildInput, CHART_HEIGHT, CHART_WIDTH, draftFromWorkout, emptyDraft, emptySet, newEntry, setChip, setCount, setsLabel, thisWeekHalfSets, type Draft } from './gymModel';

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

  it('fills the bar at ten sets and never past it', () => {
    expect(barPercent(0)).toBe(0);
    expect(barPercent(10)).toBe(50);
    expect(barPercent(20)).toBe(100);
    expect(barPercent(35)).toBe(100);
  });
});

describe('buildChart', () => {
  const point = (day: string, top: number | null): SeriesPoint => ({ day, topWeightG: top, topReps: null, volumeG: 0, totalReps: 0 });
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
  });
});
