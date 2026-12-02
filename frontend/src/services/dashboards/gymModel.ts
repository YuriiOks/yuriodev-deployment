import type { BodyWeight, EntryInput, Equipment, GymSet, MuscleSummary, SeriesPoint, SetInput, Workout, WorkoutInput, WorkoutKind } from './gymApi';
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
  readonly kind: WorkoutKind;
  /** Typed minutes of a stretch or cardio session; empty = none. */
  readonly duration: string;
  readonly entries: readonly DraftEntry[];
}

let counter = 0;
/** A key for a row of the form (never sent). */
export const nextKey = (): string => {
  counter += 1;
  return `k${counter}`;
};

export const emptySet = (): DraftSet => ({ key: nextKey(), weight: '', reps: '', level: '', warmup: false, note: '' });

export const emptyDraft = (day: string): Draft => ({ day, title: '', note: '', feel: null, kind: 'strength', duration: '', entries: [] });

export const newEntry = (exerciseId: string, exerciseName: string): DraftEntry => ({ key: nextKey(), exerciseId, exerciseName, setup: '', feel: null, note: '', sets: [emptySet()] });

/** The form filled with a workout that is being edited. */
export function draftFromWorkout(workout: Workout): Draft {
  return {
    day: workout.day,
    title: workout.title ?? '',
    note: workout.note ?? '',
    feel: workout.feel,
    kind: workout.kind,
    duration: workout.durationMin === null ? '' : String(workout.durationMin),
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

export type DraftProblem = 'noEntries' | 'emptySet' | 'badWeight' | 'badReps' | 'badLevel' | 'badDay' | 'badDuration';

export type Built = { readonly ok: true; readonly input: WorkoutInput } | { readonly ok: false; readonly problem: DraftProblem };

const WHOLE = /^\d{1,4}$/;

/** The request body of the workout (weights in exact grams: 17.5 is 17500, 0 is sent as 0), or the first problem found. */
export function buildInput(draft: Draft): Built {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.day)) return { ok: false, problem: 'badDay' };
  // Only a strength workout needs exercises; a stretch or cardio one may be a duration and a note.
  if (draft.entries.length === 0 && draft.kind === 'strength') return { ok: false, problem: 'noEntries' };
  // The form shows no exercise rows for a stretch or cardio session, so none are sent for one.
  const rows = draft.kind === 'strength' ? draft.entries : [];
  const durationText = draft.duration.trim();
  if (draft.kind !== 'strength' && durationText !== '' && (!WHOLE.test(durationText) || Number(durationText) < 1 || Number(durationText) > 1440)) return { ok: false, problem: 'badDuration' };
  const entries: EntryInput[] = [];
  for (const entry of rows) {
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
      ...(draft.kind === 'strength' ? {} : { kind: draft.kind }),
      ...(draft.kind === 'strength' || durationText === '' ? {} : { duration_min: Number(durationText) }),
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

/** What a per-side weight is per: a dumbbell's is per hand, a plate-loaded machine's or a bar's per side; null when the weight is the whole load. */
export function sideKind(exercise: { readonly perSide: boolean; readonly equipment: Equipment }): 'hand' | 'side' | null {
  if (!exercise.perSide) return null;
  return exercise.equipment === 'dumbbell' ? 'hand' : 'side';
}

/** Half-sets as sets with at most one decimal: 5 is "2.5", 6 is "3". */
export function setsLabel(half: number): string {
  return half % 2 === 0 ? String(half / 2) : `${Math.floor(half / 2)}.5`;
}

/** The week the muscle is shown for: the last (current) week of its list, in half-sets. */
export function thisWeekHalfSets(muscle: MuscleSummary): number {
  return muscle.weeks.length === 0 ? 0 : muscle.weeks[muscle.weeks.length - 1].halfSets;
}

export function setCount(workout: Workout): number {
  return workout.entries.reduce((total, entry) => total + entry.sets.length, 0);
}

// ---------------------------------------------------------------------------
// The body map
// ---------------------------------------------------------------------------

/** What colours the figure: this week's work sets, or the days since a muscle was trained. */
export type HeatMode = 'load' | 'recovery';

/** 0 is "none" (no sets this week, or never trained); 1..5 are the steps of the scale. */
export type HeatLevel = 0 | 1 | 2 | 3 | 4 | 5;

/** The half-sets a week from which each load step starts: under 3 sets, 3 to 5, 6 to 9, 10 to 14, 15 and more. */
export const LOAD_FROM_HALF_SETS: readonly [number, number, number, number, number] = [1, 6, 12, 20, 30];

export function loadLevel(halfSets: number): HeatLevel {
  let level: HeatLevel = 0;
  LOAD_FROM_HALF_SETS.forEach((from, index) => {
    if (halfSets >= from) level = (index + 1) as HeatLevel;
  });
  return level;
}

/** The days a recovery step starts from, stale to fresh: 14 and more, 7 to 13, 4 to 6, 2 to 3, today or yesterday (never trained is 0). */
export const RECOVERY_DAYS: readonly [number, number, number, number] = [14, 7, 4, 2];

export function recoveryLevel(daysSince: number | null): HeatLevel {
  if (daysSince === null) return 0;
  if (daysSince >= RECOVERY_DAYS[0]) return 1;
  if (daysSince >= RECOVERY_DAYS[1]) return 2;
  if (daysSince >= RECOVERY_DAYS[2]) return 3;
  if (daysSince >= RECOVERY_DAYS[3]) return 4;
  return 5;
}

export const heatLevel = (muscle: MuscleSummary, mode: HeatMode): HeatLevel => (mode === 'load' ? loadLevel(thisWeekHalfSets(muscle)) : recoveryLevel(muscle.daysSince));

/** A muscle is neglected when it was never trained or not for a week. */
export const NEGLECTED_DAYS = 7;

export const isNeglected = (muscle: MuscleSummary): boolean => muscle.daysSince === null || muscle.daysSince >= NEGLECTED_DAYS;

/** The muscle trained most recently (the first of the list on a tie), what the detail panel starts on; null when none ever was. */
export function mostRecentMuscle(muscles: readonly MuscleSummary[]): MuscleSummary | null {
  return muscles.reduce<MuscleSummary | null>((best, muscle) => (muscle.daysSince !== null && (best === null || muscle.daysSince < (best.daysSince ?? Infinity)) ? muscle : best), null);
}

/** The muscles that got a work set this week. */
export const musclesHit = (muscles: readonly MuscleSummary[]): number => muscles.filter((muscle) => thisWeekHalfSets(muscle) > 0).length;

/** The sets of the exercise's latest workout in the loaded workouts (newest first), as form rows without the warm-ups; null when it is not in them. */
export function lastSetsOf(workouts: readonly Workout[], exerciseId: string): DraftSet[] | null {
  for (const workout of workouts) {
    const found = workout.entries.filter((entry) => entry.exerciseId === exerciseId).flatMap((entry) => entry.sets.filter((set) => !set.warmup));
    if (found.length > 0) {
      return found.map((set) => ({
        key: nextKey(),
        weight: set.weightG === null ? '' : formatKg(set.weightG),
        reps: set.reps === null ? '' : String(set.reps),
        level: set.level === null ? '' : String(set.level),
        warmup: false,
        note: '',
      }));
    }
  }
  return null;
}

/**
 * The exercises the picker offers: with something typed, those whose name has it (a name that starts with it first, then one with a word
 * that does, then the rest), without, the recent ones first; ties go to the more recent, then to the name; archived ones come last; at most `limit`.
 */
export function matchExercises<T extends { readonly id: string; readonly name: string; readonly archived: boolean }>(exercises: readonly T[], recentIds: readonly string[], query: string, limit = 8): T[] {
  const needle = query.trim().toLocaleLowerCase();
  const recency = (exercise: T) => {
    const at = recentIds.indexOf(exercise.id);
    return at < 0 ? recentIds.length : at;
  };
  const fit = (exercise: T): number => {
    const name = exercise.name.toLocaleLowerCase();
    if (needle === '' || name.startsWith(needle)) return 0;
    return name.includes(` ${needle}`) ? 1 : 2;
  };
  return exercises
    .filter((exercise) => needle === '' || exercise.name.toLocaleLowerCase().includes(needle))
    .sort((a, b) => Number(a.archived) - Number(b.archived) || fit(a) - fit(b) || recency(a) - recency(b) || a.name.localeCompare(b.name))
    .slice(0, limit);
}

/** The ids of the exercises of the loaded workouts, most recently done first, each once: what the picker offers before anything is typed. */
export function recentExerciseIds(workouts: readonly Workout[]): string[] {
  const seen: string[] = [];
  for (const workout of workouts) {
    for (const entry of workout.entries) if (!seen.includes(entry.exerciseId)) seen.push(entry.exerciseId);
  }
  return seen;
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
  /** The drawing's own size: the SVG's viewBox, so one unit is one pixel and the type stays its size. */
  readonly width: number;
  readonly height: number;
}

/** The body-weight log (newest first) as the oldest-first series a chart draws; the weight is in `topWeightG`. */
export const bodyWeightSeries = (weights: readonly BodyWeight[]): SeriesPoint[] =>
  [...weights].reverse().map((entry) => ({ day: entry.day, topWeightG: entry.weightG, topLevel: null, topReps: null, volumeG: 0, bodyWeightG: null, totalReps: 0 }));

export const CHART_WIDTH = 560;
export const CHART_HEIGHT = 200;
export const CHART_PAD = { left: 48, right: 16, top: 16, bottom: 28 };

const round1 = (n: number) => Math.round(n * 10) / 10;

/** A round step (1, 2 or 5 times a power of ten) that fits about three steps in `range`. */
function niceStep(range: number): number {
  const raw = range / 3;
  const power = 10 ** Math.floor(Math.log10(raw));
  const fraction = raw / power;
  return (fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10) * power;
}

/**
 * The line of one value per workout day, spread evenly along the width (the days are workouts, not a calendar) and scaled between two round
 * numbers around the values; a point with no value is left out. The ticks are the round numbers between (three or four of them). A flat line
 * or one point gets a range of its own so it sits in the middle, never on an edge.
 */
export function buildChart(series: readonly SeriesPoint[], pick: (point: SeriesPoint) => number | null, width: number = CHART_WIDTH, height: number = CHART_HEIGHT): Chart {
  const known = series.flatMap((point) => {
    const value = pick(point);
    return value === null ? [] : [{ day: point.day, value }];
  });
  if (known.length === 0) return { points: [], path: '', ticks: [], min: 0, max: 0, width, height };
  const low = Math.min(...known.map((p) => p.value));
  const high = Math.max(...known.map((p) => p.value));
  const flat = low === high;
  const step = niceStep(flat ? Math.max(low, 1) * 0.3 : high - low);
  const min = Math.max(0, Math.floor(low / step) * step - (flat ? step : 0));
  const max = Math.max(Math.ceil(high / step) * step + (flat ? step : 0), min + step);
  const innerW = width - CHART_PAD.left - CHART_PAD.right;
  const innerH = height - CHART_PAD.top - CHART_PAD.bottom;
  const yOf = (value: number) => round1(CHART_PAD.top + innerH - ((value - min) / (max - min)) * innerH);
  const points = known.map((p, index) => ({
    x: round1(known.length === 1 ? CHART_PAD.left + innerW / 2 : CHART_PAD.left + (index / (known.length - 1)) * innerW),
    y: yOf(p.value),
    day: p.day,
    value: p.value,
  }));
  const path = points.map((p, index) => `${index === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
  const ticks: { y: number; value: number }[] = [];
  for (let value = min; value <= max + step / 1000; value += step) ticks.push({ y: yOf(value), value: Math.round(value) });
  return { points, path, ticks, min, max, width, height };
}
