import type { EntryInput, GymSet, MuscleSummary, SeriesPoint, SetInput, Workout, WorkoutInput } from './gymApi';
import { formatKg, parseKg } from './gymWeight';

/** Pure helpers of the Gym page: the form's draft and what it sends, the muscle figures, the chart's geometry. */

// ---------------------------------------------------------------------------
// The form's draft
// ---------------------------------------------------------------------------

export interface DraftSet {
  readonly key: string;
  /** Typed kilograms ("17.5"); empty = no weight. */
  readonly weight: string;
  readonly reps: string;
  readonly level: string;
  readonly warmup: boolean;
  /** A set's note comes back from an edit and is sent again unchanged. */
  readonly note: string;
}

export interface DraftEntry {
  readonly key: string;
  readonly exerciseId: string;
  readonly exerciseName: string;
  readonly setup: string;
  readonly feel: number | null;
  readonly note: string;
  readonly sets: readonly DraftSet[];
}

export interface Draft {
  readonly day: string;
  readonly title: string;
  readonly note: string;
  readonly feel: number | null;
  readonly entries: readonly DraftEntry[];
}

let counter = 0;
/** A key for a row of the form (never sent). */
export const nextKey = (): string => {
  counter += 1;
  return `k${counter}`;
};

export const emptySet = (): DraftSet => ({ key: nextKey(), weight: '', reps: '', level: '', warmup: false, note: '' });

export const emptyDraft = (day: string): Draft => ({ day, title: '', note: '', feel: null, entries: [] });

export const newEntry = (exerciseId: string, exerciseName: string): DraftEntry => ({ key: nextKey(), exerciseId, exerciseName, setup: '', feel: null, note: '', sets: [emptySet()] });

/** The form filled with a workout that is being edited. */
export function draftFromWorkout(workout: Workout): Draft {
  return {
    day: workout.day,
    title: workout.title ?? '',
    note: workout.note ?? '',
    feel: workout.feel,
    entries: workout.entries.map((entry) => ({
      key: nextKey(),
      exerciseId: entry.exerciseId,
      exerciseName: entry.exerciseName,
      setup: entry.setup ?? '',
      feel: entry.feel,
      note: entry.note ?? '',
      sets: entry.sets.map((set) => ({
        key: nextKey(),
        weight: set.weightG === null ? '' : formatKg(set.weightG),
        reps: set.reps === null ? '' : String(set.reps),
        level: set.level === null ? '' : String(set.level),
        warmup: set.warmup,
        note: set.note ?? '',
      })),
    })),
  };
}

export type DraftProblem = 'noEntries' | 'emptySet' | 'badWeight' | 'badReps' | 'badLevel' | 'badDay';

export type Built = { readonly ok: true; readonly input: WorkoutInput } | { readonly ok: false; readonly problem: DraftProblem };

const WHOLE = /^\d{1,4}$/;

/** The request body of the workout (weights in exact grams: 17.5 is 17500, 0 is sent as 0), or the first problem found. */
export function buildInput(draft: Draft): Built {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.day)) return { ok: false, problem: 'badDay' };
  if (draft.entries.length === 0) return { ok: false, problem: 'noEntries' };
  const entries: EntryInput[] = [];
  for (const entry of draft.entries) {
    const sets: SetInput[] = [];
    for (const set of entry.sets) {
      const weightText = set.weight.trim();
      const repsText = set.reps.trim();
      const levelText = set.level.trim();
      const weight = weightText === '' ? null : parseKg(weightText);
      if (weightText !== '' && weight === null) return { ok: false, problem: 'badWeight' };
      if (repsText !== '' && (!WHOLE.test(repsText) || Number(repsText) > 1000)) return { ok: false, problem: 'badReps' };
      if (levelText !== '' && (!WHOLE.test(levelText) || Number(levelText) > 999)) return { ok: false, problem: 'badLevel' };
      if (weightText === '' && repsText === '' && levelText === '') return { ok: false, problem: 'emptySet' };
      sets.push({
        ...(weight === null ? {} : { weight_g: weight }),
        ...(levelText === '' ? {} : { level: Number(levelText) }),
        ...(repsText === '' ? {} : { reps: Number(repsText) }),
        warmup: set.warmup,
        ...(set.note.trim() === '' ? {} : { note: set.note.trim() }),
      });
    }
    if (sets.length === 0) return { ok: false, problem: 'emptySet' };
    entries.push({
      exercise_id: entry.exerciseId,
      ...(entry.setup.trim() === '' ? {} : { setup: entry.setup.trim() }),
      ...(entry.feel === null ? {} : { feel: entry.feel }),
      ...(entry.note.trim() === '' ? {} : { note: entry.note.trim() }),
      sets,
    });
  }
  return {
    ok: true,
    input: {
      day: draft.day,
      ...(draft.title.trim() === '' ? {} : { title: draft.title.trim() }),
      ...(draft.note.trim() === '' ? {} : { note: draft.note.trim() }),
      ...(draft.feel === null ? {} : { feel: draft.feel }),
      entries,
    },
  };
}

// ---------------------------------------------------------------------------
// Showing sets and muscles
// ---------------------------------------------------------------------------

/** One set as a chip: "17.5 × 10" (kg), "bodyweight × 12" is just the reps, a stack level without kilograms is "lvl 7 × 10". Null when the set has nothing to show. */
export function setChip(set: Pick<GymSet, 'weightG' | 'level' | 'reps'>, words: { readonly level: string }): string {
  const reps = set.reps === null ? null : String(set.reps);
  const head = set.weightG !== null ? formatKg(set.weightG) : set.level !== null ? `${words.level} ${set.level}` : null;
  if (head !== null && reps !== null) return `${head} × ${reps}`;
  return head ?? reps ?? '';
}

/** Half-sets as sets with at most one decimal: 5 is "2.5", 6 is "3". */
export function setsLabel(half: number): string {
  return half % 2 === 0 ? String(half / 2) : `${Math.floor(half / 2)}.5`;
}

/** The week the muscle is shown for: the last (current) week of its list, in half-sets. */
export function thisWeekHalfSets(muscle: MuscleSummary): number {
  return muscle.weeks.length === 0 ? 0 : muscle.weeks[muscle.weeks.length - 1].halfSets;
}

/** Ten sets a week fill the bar. */
export const BAR_FULL_HALF_SETS = 20;

export function barPercent(half: number): number {
  return Math.max(0, Math.min(100, Math.round((half / BAR_FULL_HALF_SETS) * 100)));
}

export function setCount(workout: Workout): number {
  return workout.entries.reduce((total, entry) => total + entry.sets.length, 0);
}

// ---------------------------------------------------------------------------
// The charts
// ---------------------------------------------------------------------------

export interface ChartPoint {
  readonly x: number;
  readonly y: number;
  readonly day: string;
  readonly value: number;
}

export interface Chart {
  readonly points: readonly ChartPoint[];
  /** "M x y L x y ..." of the points in order; empty with no point. */
  readonly path: string;
  readonly ticks: readonly { readonly y: number; readonly value: number }[];
  readonly min: number;
  readonly max: number;
}

export const CHART_WIDTH = 320;
export const CHART_HEIGHT = 140;
const PAD = { left: 44, right: 12, top: 10, bottom: 24 };

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * The line of one value per workout day, spread evenly along the width (the days are workouts, not a calendar) and scaled to the range of the
 * values with a little room; a points with no value is left out. Three ticks: lowest, middle, highest.
 */
export function buildChart(series: readonly SeriesPoint[], pick: (point: SeriesPoint) => number | null): Chart {
  const known = series.flatMap((point) => {
    const value = pick(point);
    return value === null ? [] : [{ day: point.day, value }];
  });
  if (known.length === 0) return { points: [], path: '', ticks: [], min: 0, max: 0 };
  const low = Math.min(...known.map((p) => p.value));
  const high = Math.max(...known.map((p) => p.value));
  // A flat line gets a range of its own so it sits in the middle.
  const min = low === high ? Math.max(0, low - Math.max(1, Math.round(low / 10))) : low;
  const max = low === high ? high + Math.max(1, Math.round(high / 10)) : high;
  const innerW = CHART_WIDTH - PAD.left - PAD.right;
  const innerH = CHART_HEIGHT - PAD.top - PAD.bottom;
  const yOf = (value: number) => round1(PAD.top + innerH - ((value - min) / (max - min)) * innerH);
  const points = known.map((p, index) => ({
    x: round1(known.length === 1 ? PAD.left + innerW / 2 : PAD.left + (index / (known.length - 1)) * innerW),
    y: yOf(p.value),
    day: p.day,
    value: p.value,
  }));
  const path = points.map((p, index) => `${index === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
  const middle = Math.round((min + max) / 2);
  const ticks = [min, middle, max].map((value) => ({ y: yOf(value), value }));
  return { points, path, ticks, min, max };
}

export const CHART_PAD = PAD;
