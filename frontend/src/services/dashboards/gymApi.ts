import { request } from './liveApi';

/*
 * The gym API (/api/dashboards/v1/gym/...): the exercise catalogue, workouts with their entries and sets, and one summary (per muscle and per
 * exercise). Weights are whole grams. Every parser keeps only what it can use, so a wrong field drops a row and never breaks the page.
 */

export const MUSCLES = ['chest', 'upper_chest', 'front_delts', 'side_delts', 'rear_delts', 'rotator_cuff', 'triceps', 'biceps', 'forearms', 'neck', 'traps', 'lats', 'upper_back', 'lower_back', 'abs', 'serratus', 'obliques', 'hip_flexors', 'glutes', 'abductors', 'quads', 'adductors', 'hamstrings', 'calves', 'shins'] as const;
export type MuscleId = (typeof MUSCLES)[number];

export const MUSCLE_GROUPS = ['chest', 'shoulders', 'arms', 'back', 'core', 'legs'] as const;
export type MuscleGroup = (typeof MUSCLE_GROUPS)[number];

/** Which group each muscle belongs to (the server sends it too; this is the fallback and the order of the page). */
export const GROUP_OF: Readonly<Record<MuscleId, MuscleGroup>> = {
  chest: 'chest',
  upper_chest: 'chest',
  front_delts: 'shoulders',
  side_delts: 'shoulders',
  rear_delts: 'shoulders',
  rotator_cuff: 'shoulders',
  triceps: 'arms',
  biceps: 'arms',
  forearms: 'arms',
  neck: 'back',
  traps: 'back',
  lats: 'back',
  upper_back: 'back',
  lower_back: 'back',
  abs: 'core',
  serratus: 'core',
  obliques: 'core',
  hip_flexors: 'legs',
  glutes: 'legs',
  abductors: 'legs',
  quads: 'legs',
  adductors: 'legs',
  hamstrings: 'legs',
  calves: 'legs',
  shins: 'legs',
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
  /** The bar's or lever's own weight in grams, added once to a per-side load; null when none. */
  readonly barG: number | null;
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
  /** Strength has exercises; a stretch or cardio session may have none (its duration and note say it). */
  readonly kind: WorkoutKind;
  readonly durationMin: number | null;
  readonly entries: readonly GymEntry[];
}

export const KINDS = ['strength', 'stretch', 'cardio'] as const;
export type WorkoutKind = (typeof KINDS)[number];

/** The owner's profile (GET|PUT /gym/profile). */
export interface GymProfile {
  readonly heightMm: number | null;
  readonly goal: string | null;
  readonly plan: Readonly<Record<WorkoutKind, number>>;
  readonly limitations: string | null;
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

/** The latest workout that trained a muscle with a work set: when, what kind and, when it has one, its title. */
export interface LastWorkout {
  readonly id: string;
  readonly day: string;
  readonly kind: WorkoutKind;
  readonly title: string | null;
}

export interface MuscleSummary {
  readonly id: MuscleId;
  readonly group: MuscleGroup;
  readonly lastDay: string | null;
  readonly lastWorkout: LastWorkout | null;
  readonly daysSince: number | null;
  readonly weeks: readonly MuscleWeek[];
}

export interface SeriesPoint {
  readonly day: string;
  readonly topWeightG: number | null;
  /** The highest stack level of the day (a level-only exercise has no weight to chart). */
  readonly topLevel: number | null;
  readonly topReps: number | null;
  /** Load x reps: a per-side weight counts twice, the bar once, a weightless bodyweight set counts the body weight. */
  readonly volumeG: number;
  /** The body weight that went into `volumeG`; null when none did. */
  readonly bodyWeightG: number | null;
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
  readonly barG: number | null;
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
  /** The current week: workouts with a work set, and the work sets. */
  readonly currentWeek: { readonly workouts: number; readonly workSets: number };
  /** The week's workouts by kind, against the weekly plan of the profile (zeros without one). */
  readonly done: Readonly<Record<WorkoutKind, number>>;
  readonly plan: Readonly<Record<WorkoutKind, number>>;
  readonly muscles: readonly MuscleSummary[];
  readonly exercises: readonly ExerciseSummary[];
}

export interface LastSet {
  readonly weightG: number | null;
  readonly level: number | null;
  readonly reps: number | null;
}

export interface MuscleExercise {
  readonly id: string;
  readonly name: string;
  readonly equipment: Equipment;
  readonly perSide: boolean;
  readonly barG: number | null;
  readonly role: MuscleRole;
  readonly lastDay: string | null;
  readonly lastSets: readonly LastSet[];
}

/** GET /gym/muscles/{id}. */
export interface MuscleDetail {
  readonly id: MuscleId;
  readonly group: MuscleGroup;
  readonly asOf: string;
  readonly lastDay: string | null;
  readonly lastWorkout: LastWorkout | null;
  readonly daysSince: number | null;
  readonly weeks: readonly MuscleWeek[];
  readonly exercises: readonly MuscleExercise[];
}

export interface BodyWeight {
  readonly day: string;
  readonly weightG: number;
}

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const str = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const int = (value: unknown): number | null => (typeof value === 'number' && Number.isInteger(value) ? value : null);
const isMuscle = (value: unknown): value is MuscleId => (MUSCLES as readonly unknown[]).includes(value);
const isGroup = (value: unknown): value is MuscleGroup => (MUSCLE_GROUPS as readonly unknown[]).includes(value);
const isKind = (value: unknown): value is WorkoutKind => (KINDS as readonly unknown[]).includes(value);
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
  return { id, name, equipment: isEquipment(raw.equipment) ? raw.equipment : 'other', perSide: raw.per_side === true, barG: int(raw.bar_g), note: str(raw.note), archived: raw.archived === true, muscles };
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
  return { id, day, title: str(raw.title), note: str(raw.note), feel: int(raw.feel), kind: isKind(raw.kind) ? raw.kind : 'strength', durationMin: int(raw.duration_min), entries };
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
  return day ? { day, topWeightG: int(raw.top_weight_g), topLevel: int(raw.top_level), topReps: int(raw.top_reps), volumeG: int(raw.volume_g) ?? 0, bodyWeightG: int(raw.body_weight_g), totalReps: int(raw.total_reps) ?? 0 } : null;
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
    barG: int(raw.bar_g),
    lastDay: str(raw.last_day),
    workouts: int(raw.workouts) ?? 0,
    bestSet: parseBest(raw.best_set),
    est1rmG: int(raw.est_1rm_g),
    series,
  };
}

function parseLastWorkout(raw: unknown): LastWorkout | null {
  if (!isObject(raw)) return null;
  const id = str(raw.id);
  const day = str(raw.day);
  return id && day ? { id, day, kind: isKind(raw.kind) ? raw.kind : 'strength', title: str(raw.title) } : null;
}

function parseMuscleSummary(raw: unknown): MuscleSummary | null {
  if (!isObject(raw) || !isMuscle(raw.id)) return null;
  const weeks = list(raw.weeks).flatMap((week): MuscleWeek[] => {
    const start = isObject(week) ? str(week.week_start) : null;
    return isObject(week) && start ? [{ weekStart: start, halfSets: int(week.half_sets) ?? 0 }] : [];
  });
  return { id: raw.id, group: isGroup(raw.group) ? raw.group : GROUP_OF[raw.id], lastDay: str(raw.last_day), lastWorkout: parseLastWorkout(raw.last_workout), daysSince: int(raw.days_since), weeks };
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
  const week = isObject(body.current_week) ? body.current_week : {};
  return { asOf, weeks: int(body.weeks) ?? weekStarts.length, weekStarts, currentWeek: { workouts: int(week.workouts) ?? 0, workSets: int(week.work_sets) ?? 0 }, done: parseKindCounts(body.done), plan: parseKindCounts(body.plan), muscles, exercises };
}

function parseKindCounts(value: unknown): Record<WorkoutKind, number> {
  const raw = isObject(value) ? value : {};
  return { strength: int(raw.strength) ?? 0, stretch: int(raw.stretch) ?? 0, cardio: int(raw.cardio) ?? 0 };
}

export function parseProfile(body: unknown): GymProfile | null {
  if (!isObject(body)) return null;
  return { heightMm: int(body.height_mm), goal: str(body.goal), plan: { strength: int(body.plan_strength) ?? 0, stretch: int(body.plan_stretch) ?? 0, cardio: int(body.plan_cardio) ?? 0 }, limitations: str(body.limitations) };
}

/** What the profile form sends: the whole profile (an empty text clears it). */
export interface ProfileInput {
  readonly height_mm: number | null;
  readonly goal: string | null;
  readonly plan_strength: number;
  readonly plan_stretch: number;
  readonly plan_cardio: number;
  readonly limitations: string | null;
}

function parseMuscleWeeks(value: unknown): MuscleWeek[] {
  return list(value).flatMap((week): MuscleWeek[] => {
    const start = isObject(week) ? str(week.week_start) : null;
    return isObject(week) && start ? [{ weekStart: start, halfSets: int(week.half_sets) ?? 0 }] : [];
  });
}

function parseMuscleExercise(raw: unknown): MuscleExercise | null {
  if (!isObject(raw)) return null;
  const id = str(raw.id);
  const name = str(raw.name);
  if (!id || name === null || (raw.role !== 'primary' && raw.role !== 'secondary')) return null;
  const lastSets = list(raw.last_sets).flatMap((set): LastSet[] => (isObject(set) ? [{ weightG: int(set.weight_g), level: int(set.level), reps: int(set.reps) }] : []));
  return { id, name, equipment: isEquipment(raw.equipment) ? raw.equipment : 'other', perSide: raw.per_side === true, barG: int(raw.bar_g), role: raw.role, lastDay: str(raw.last_day), lastSets };
}

export function parseMuscleDetail(body: unknown): MuscleDetail | null {
  if (!isObject(body) || !isMuscle(body.id)) return null;
  const asOf = str(body.as_of);
  if (!asOf) return null;
  const exercises = list(body.exercises).flatMap((raw) => {
    const found = parseMuscleExercise(raw);
    return found ? [found] : [];
  });
  return { id: body.id, group: isGroup(body.group) ? body.group : GROUP_OF[body.id], asOf, lastDay: str(body.last_day), lastWorkout: parseLastWorkout(body.last_workout), daysSince: int(body.days_since), weeks: parseMuscleWeeks(body.weeks), exercises };
}

export function parseBodyWeights(body: unknown): BodyWeight[] | null {
  if (!isObject(body) || !Array.isArray(body.weights)) return null;
  return body.weights.flatMap((raw): BodyWeight[] => {
    const day = isObject(raw) ? str(raw.day) : null;
    const grams = isObject(raw) ? int(raw.weight_g) : null;
    return day && grams !== null ? [{ day, weightG: grams }] : [];
  });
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
  readonly kind?: WorkoutKind;
  readonly duration_min?: number;
  readonly entries: readonly EntryInput[];
}

export interface ExerciseInput {
  readonly name: string;
  readonly equipment?: Equipment;
  readonly per_side?: boolean;
  readonly bar_g?: number;
  readonly note?: string;
  readonly muscles?: readonly ExerciseMuscle[];
}

/** What PATCH /gym/exercises/{id} takes: only what changes; `bar_g: null` clears the bar, `muscles` replaces the list. */
export interface ExercisePatchInput {
  readonly name?: string;
  readonly equipment?: Equipment;
  readonly per_side?: boolean;
  readonly bar_g?: number | null;
  readonly archived?: boolean;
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

export async function updateExercise(id: string, patch: ExercisePatchInput): Promise<Exercise> {
  const parsed = parseExercise(await request(`/gym/exercises/${encodeURIComponent(id)}`, { method: 'PATCH', body: patch }));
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

export async function fetchMuscleDetail(muscle: MuscleId, signal?: AbortSignal): Promise<MuscleDetail> {
  const parsed = parseMuscleDetail(await request(`/gym/muscles/${encodeURIComponent(muscle)}`, { signal }));
  if (!parsed) throw BAD('muscle');
  return parsed;
}

/** The body-weight log, newest day first. */
export async function fetchBodyWeights(signal?: AbortSignal): Promise<BodyWeight[]> {
  const parsed = parseBodyWeights(await request('/gym/body-weight?limit=120', { signal }));
  if (!parsed) throw BAD('body weight');
  return parsed;
}

/** Sets the weight of a day (a day logged again is replaced). */
export async function saveBodyWeight(day: string, weightG: number): Promise<void> {
  await request('/gym/body-weight', { method: 'POST', body: { day, weight_g: weightG } });
}

export async function fetchProfile(signal?: AbortSignal): Promise<GymProfile> {
  const parsed = parseProfile(await request('/gym/profile', { signal }));
  if (!parsed) throw BAD('profile');
  return parsed;
}

export async function saveProfile(input: ProfileInput): Promise<GymProfile> {
  const parsed = parseProfile(await request('/gym/profile', { method: 'PUT', body: input }));
  if (!parsed) throw BAD('profile');
  return parsed;
}

export async function deleteBodyWeight(day: string): Promise<void> {
  await request(`/gym/body-weight/${encodeURIComponent(day)}`, { method: 'DELETE' });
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
