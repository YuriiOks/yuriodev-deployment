import { request } from './liveApi';

/*
 * The gym API (/api/dashboards/v1/gym/...): the exercise catalogue, workouts with their entries and sets, and one summary (per muscle and per
 * exercise). Weights are whole grams. Every parser keeps only what it can use, so a wrong field drops a row and never breaks the page.
 */

export const MUSCLES = ['chest', 'front_delts', 'side_delts', 'rear_delts', 'triceps', 'biceps', 'forearms', 'lats', 'upper_back', 'lower_back', 'abs', 'obliques', 'glutes', 'quads', 'hamstrings', 'calves', 'adductors'] as const;
export type MuscleId = (typeof MUSCLES)[number];

export const MUSCLE_GROUPS = ['chest', 'shoulders', 'arms', 'back', 'core', 'legs'] as const;
export type MuscleGroup = (typeof MUSCLE_GROUPS)[number];

/** Which group each muscle belongs to (the server sends it too; this is the fallback and the order of the page). */
export const GROUP_OF: Readonly<Record<MuscleId, MuscleGroup>> = {
  chest: 'chest',
  front_delts: 'shoulders',
  side_delts: 'shoulders',
  rear_delts: 'shoulders',
  triceps: 'arms',
  biceps: 'arms',
  forearms: 'arms',
  lats: 'back',
  upper_back: 'back',
  lower_back: 'back',
  abs: 'core',
  obliques: 'core',
  glutes: 'legs',
  quads: 'legs',
  hamstrings: 'legs',
  calves: 'legs',
  adductors: 'legs',
};

export const EQUIPMENT = ['machine', 'dumbbell', 'barbell', 'cable', 'bodyweight', 'other'] as const;
export type Equipment = (typeof EQUIPMENT)[number];

export type MuscleRole = 'primary' | 'secondary';

export interface ExerciseMuscle {
  readonly muscle: MuscleId;
  readonly role: MuscleRole;
}

export interface Exercise {
  readonly id: string;
  readonly name: string;
  readonly equipment: Equipment;
  readonly perSide: boolean;
  readonly note: string | null;
  readonly archived: boolean;
  readonly muscles: readonly ExerciseMuscle[];
}

export interface GymSet {
  readonly id: string;
  readonly weightG: number | null;
  readonly level: number | null;
  readonly reps: number | null;
  readonly warmup: boolean;
  readonly note: string | null;
}

export interface GymEntry {
  readonly id: string;
  readonly exerciseId: string;
  readonly exerciseName: string;
  readonly setup: string | null;
  readonly feel: number | null;
  readonly note: string | null;
  readonly sets: readonly GymSet[];
}

export interface Workout {
  readonly id: string;
  readonly day: string;
  readonly title: string | null;
  readonly note: string | null;
  readonly feel: number | null;
  readonly entries: readonly GymEntry[];
}

export interface WorkoutPage {
  readonly workouts: readonly Workout[];
  readonly nextCursor: string | null;
}

export interface MuscleWeek {
  readonly weekStart: string;
  /** Work sets in halves: a primary muscle counts 2 per set, a secondary one 1. */
  readonly halfSets: number;
}

export interface MuscleSummary {
  readonly id: MuscleId;
  readonly group: MuscleGroup;
  readonly lastDay: string | null;
  readonly daysSince: number | null;
  readonly weeks: readonly MuscleWeek[];
}

export interface SeriesPoint {
  readonly day: string;
  readonly topWeightG: number | null;
  readonly topReps: number | null;
  readonly volumeG: number;
  readonly totalReps: number;
}

export interface BestSet {
  readonly day: string;
  readonly weightG: number | null;
  readonly level: number | null;
  readonly reps: number | null;
}

export interface ExerciseSummary {
  readonly id: string;
  readonly name: string;
  readonly equipment: Equipment;
  readonly perSide: boolean;
  readonly lastDay: string | null;
  readonly workouts: number;
  readonly bestSet: BestSet | null;
  readonly est1rmG: number | null;
  readonly series: readonly SeriesPoint[];
}

export interface GymSummary {
  readonly asOf: string;
  readonly weeks: number;
  readonly weekStarts: readonly string[];
  readonly muscles: readonly MuscleSummary[];
  readonly exercises: readonly ExerciseSummary[];
}

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const str = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const int = (value: unknown): number | null => (typeof value === 'number' && Number.isInteger(value) ? value : null);
const isMuscle = (value: unknown): value is MuscleId => (MUSCLES as readonly unknown[]).includes(value);
const isGroup = (value: unknown): value is MuscleGroup => (MUSCLE_GROUPS as readonly unknown[]).includes(value);
const isEquipment = (value: unknown): value is Equipment => (EQUIPMENT as readonly unknown[]).includes(value);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

export function parseExercise(raw: unknown): Exercise | null {
  if (!isObject(raw)) return null;
  const id = str(raw.id);
  const name = str(raw.name);
  if (!id || name === null) return null;
  const muscles = list(raw.muscles).flatMap((entry): ExerciseMuscle[] =>
    isObject(entry) && isMuscle(entry.muscle) && (entry.role === 'primary' || entry.role === 'secondary') ? [{ muscle: entry.muscle, role: entry.role }] : [],
  );
  return { id, name, equipment: isEquipment(raw.equipment) ? raw.equipment : 'other', perSide: raw.per_side === true, note: str(raw.note), archived: raw.archived === true, muscles };
}

export function parseExercises(body: unknown): Exercise[] | null {
  if (!isObject(body) || !Array.isArray(body.exercises)) return null;
  return body.exercises.flatMap((raw) => {
    const found = parseExercise(raw);
    return found ? [found] : [];
  });
}

function parseSet(raw: unknown): GymSet | null {
  if (!isObject(raw)) return null;
  const id = str(raw.id);
  if (!id) return null;
  return { id, weightG: int(raw.weight_g), level: int(raw.level), reps: int(raw.reps), warmup: raw.warmup === true, note: str(raw.note) };
}

function parseEntry(raw: unknown): GymEntry | null {
  if (!isObject(raw)) return null;
  const id = str(raw.id);
  const exerciseId = str(raw.exercise_id);
  if (!id || !exerciseId) return null;
  const sets = list(raw.sets).flatMap((set) => {
    const found = parseSet(set);
    return found ? [found] : [];
  });
  return { id, exerciseId, exerciseName: str(raw.exercise_name) ?? exerciseId, setup: str(raw.setup), feel: int(raw.feel), note: str(raw.note), sets };
}

export function parseWorkout(raw: unknown): Workout | null {
  if (!isObject(raw)) return null;
  const id = str(raw.id);
  const day = str(raw.day);
  if (!id || !day) return null;
  const entries = list(raw.entries).flatMap((entry) => {
    const found = parseEntry(entry);
    return found ? [found] : [];
  });
  return { id, day, title: str(raw.title), note: str(raw.note), feel: int(raw.feel), entries };
}

export function parseWorkoutPage(body: unknown): WorkoutPage | null {
  if (!isObject(body) || !Array.isArray(body.workouts)) return null;
  const workouts = body.workouts.flatMap((raw) => {
    const found = parseWorkout(raw);
    return found ? [found] : [];
  });
  return { workouts, nextCursor: str(body.next_cursor) };
}

function parseBest(raw: unknown): BestSet | null {
  if (!isObject(raw)) return null;
  const day = str(raw.day);
  return day ? { day, weightG: int(raw.weight_g), level: int(raw.level), reps: int(raw.reps) } : null;
}

function parsePoint(raw: unknown): SeriesPoint | null {
  if (!isObject(raw)) return null;
  const day = str(raw.day);
  return day ? { day, topWeightG: int(raw.top_weight_g), topReps: int(raw.top_reps), volumeG: int(raw.volume_g) ?? 0, totalReps: int(raw.total_reps) ?? 0 } : null;
}

function parseExerciseSummary(raw: unknown): ExerciseSummary | null {
  if (!isObject(raw)) return null;
  const id = str(raw.id);
  const name = str(raw.name);
  if (!id || name === null) return null;
  const series = list(raw.series).flatMap((point) => {
    const found = parsePoint(point);
    return found ? [found] : [];
  });
  return {
    id,
    name,
    equipment: isEquipment(raw.equipment) ? raw.equipment : 'other',
    perSide: raw.per_side === true,
    lastDay: str(raw.last_day),
    workouts: int(raw.workouts) ?? 0,
    bestSet: parseBest(raw.best_set),
    est1rmG: int(raw.est_1rm_g),
    series,
  };
}

function parseMuscleSummary(raw: unknown): MuscleSummary | null {
  if (!isObject(raw) || !isMuscle(raw.id)) return null;
  const weeks = list(raw.weeks).flatMap((week): MuscleWeek[] => {
    const start = isObject(week) ? str(week.week_start) : null;
    return isObject(week) && start ? [{ weekStart: start, halfSets: int(week.half_sets) ?? 0 }] : [];
  });
  return { id: raw.id, group: isGroup(raw.group) ? raw.group : GROUP_OF[raw.id], lastDay: str(raw.last_day), daysSince: int(raw.days_since), weeks };
}

export function parseSummary(body: unknown): GymSummary | null {
  if (!isObject(body)) return null;
  const asOf = str(body.as_of);
  if (!asOf || !Array.isArray(body.muscles) || !Array.isArray(body.exercises)) return null;
  const muscles = body.muscles.flatMap((raw) => {
    const found = parseMuscleSummary(raw);
    return found ? [found] : [];
  });
  const exercises = body.exercises.flatMap((raw) => {
    const found = parseExerciseSummary(raw);
    return found ? [found] : [];
  });
  const weekStarts = list(body.week_starts).flatMap((day) => (typeof day === 'string' ? [day] : []));
  return { asOf, weeks: int(body.weeks) ?? weekStarts.length, weekStarts, muscles, exercises };
}

/** What the form sends for one set (grams already; a missing figure is left out). */
export interface SetInput {
  readonly weight_g?: number;
  readonly level?: number;
  readonly reps?: number;
  readonly warmup?: boolean;
  readonly note?: string;
}

export interface EntryInput {
  readonly exercise_id: string;
  readonly setup?: string;
  readonly feel?: number;
  readonly note?: string;
  readonly sets: readonly SetInput[];
}

export interface WorkoutInput {
  readonly day: string;
  readonly title?: string;
  readonly note?: string;
  readonly feel?: number;
  readonly entries: readonly EntryInput[];
}

export interface ExerciseInput {
  readonly name: string;
  readonly equipment?: Equipment;
  readonly per_side?: boolean;
  readonly note?: string;
  readonly muscles?: readonly ExerciseMuscle[];
}

const BAD = (what: string) => new Error(`gym ${what}: unreadable answer`);

export async function fetchExercises(signal?: AbortSignal): Promise<Exercise[]> {
  const parsed = parseExercises(await request('/gym/exercises', { signal }));
  if (!parsed) throw BAD('exercises');
  return parsed;
}

export async function createExercise(input: ExerciseInput): Promise<Exercise> {
  const parsed = parseExercise(await request('/gym/exercises', { method: 'POST', body: input }));
  if (!parsed) throw BAD('exercise');
  return parsed;
}

export async function fetchWorkouts(cursor: string | null = null, limit = 20, signal?: AbortSignal): Promise<WorkoutPage> {
  const query = new URLSearchParams({ limit: String(limit) });
  if (cursor) query.set('cursor', cursor);
  const parsed = parseWorkoutPage(await request(`/gym/workouts?${query.toString()}`, { signal }));
  if (!parsed) throw BAD('workouts');
  return parsed;
}

export async function fetchSummary(signal?: AbortSignal): Promise<GymSummary> {
  const parsed = parseSummary(await request('/gym/summary', { signal }));
  if (!parsed) throw BAD('summary');
  return parsed;
}

export async function createWorkout(input: WorkoutInput): Promise<Workout> {
  const parsed = parseWorkout(await request('/gym/workouts', { method: 'POST', body: input }));
  if (!parsed) throw BAD('workout');
  return parsed;
}

export async function replaceWorkout(id: string, input: WorkoutInput): Promise<Workout> {
  const parsed = parseWorkout(await request(`/gym/workouts/${encodeURIComponent(id)}`, { method: 'PUT', body: input }));
  if (!parsed) throw BAD('workout');
  return parsed;
}

export async function deleteWorkout(id: string): Promise<void> {
  await request(`/gym/workouts/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
