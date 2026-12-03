import type { SeriesPoint } from './gymApi';
import { request } from './liveApi';

/*
 * Body-composition measurements from a bioimpedance scale (/api/dashboards/v1/gym/body-composition): every measurement is kept, keyed by the day and minute it was taken, every figure optional.
 * Every figure is a whole number on the wire, never a float: grams for a mass, per-mille for a share (224 is 22.4 percent), hundredths for
 * the skeletal muscle index and the waist-to-hip ratio, plain counts for the rest. What is typed is converted by integer maths, and what is
 * shown is formatted from the integer, so no figure ever passes through a float.
 */

/** How a figure is typed and shown: kilograms (grams stored), a percentage (per-mille), a ratio (hundredths) or a whole number. */
export type Unit = 'kg' | 'pct' | 'ratio' | 'count';

/** The figures with their wire name, unit and the range the server takes (both ends included). */
export const FIGURES = [
  { key: 'weightG', wire: 'weight_g', unit: 'kg', min: 20_000, max: 500_000 },
  { key: 'fatMassG', wire: 'fat_mass_g', unit: 'kg', min: 0, max: 300_000 },
  { key: 'fatPm', wire: 'fat_pm', unit: 'pct', min: 0, max: 1000 },
  { key: 'skeletalMuscleG', wire: 'skeletal_muscle_g', unit: 'kg', min: 0, max: 200_000 },
  { key: 'muscleG', wire: 'muscle_g', unit: 'kg', min: 0, max: 300_000 },
  { key: 'fatFreeG', wire: 'fat_free_g', unit: 'kg', min: 0, max: 450_000 },
  { key: 'waterG', wire: 'water_g', unit: 'kg', min: 0, max: 300_000 },
  { key: 'proteinG', wire: 'protein_g', unit: 'kg', min: 0, max: 100_000 },
  { key: 'boneG', wire: 'bone_g', unit: 'kg', min: 0, max: 20_000 },
  { key: 'visceralFat', wire: 'visceral_fat', unit: 'count', min: 0, max: 100 },
  { key: 'bmrKcal', wire: 'bmr_kcal', unit: 'count', min: 300, max: 10_000 },
  { key: 'subcutaneousFatPm', wire: 'subcutaneous_fat_pm', unit: 'pct', min: 0, max: 1000 },
  { key: 'smiX100', wire: 'smi_x100', unit: 'ratio', min: 0, max: 3000 },
  { key: 'metabolicAge', wire: 'metabolic_age', unit: 'count', min: 1, max: 120 },
  { key: 'whrX100', wire: 'whr_x100', unit: 'ratio', min: 30, max: 200 },
  { key: 'score', wire: 'score', unit: 'count', min: 0, max: 100 },
  { key: 'leftArmFatG', wire: 'left_arm_fat_g', unit: 'kg', min: 0, max: 100_000 },
  { key: 'leftArmMuscleG', wire: 'left_arm_muscle_g', unit: 'kg', min: 0, max: 200_000 },
  { key: 'rightArmFatG', wire: 'right_arm_fat_g', unit: 'kg', min: 0, max: 100_000 },
  { key: 'rightArmMuscleG', wire: 'right_arm_muscle_g', unit: 'kg', min: 0, max: 200_000 },
  { key: 'trunkFatG', wire: 'trunk_fat_g', unit: 'kg', min: 0, max: 100_000 },
  { key: 'trunkMuscleG', wire: 'trunk_muscle_g', unit: 'kg', min: 0, max: 200_000 },
  { key: 'leftLegFatG', wire: 'left_leg_fat_g', unit: 'kg', min: 0, max: 100_000 },
  { key: 'leftLegMuscleG', wire: 'left_leg_muscle_g', unit: 'kg', min: 0, max: 200_000 },
  { key: 'rightLegFatG', wire: 'right_leg_fat_g', unit: 'kg', min: 0, max: 100_000 },
  { key: 'rightLegMuscleG', wire: 'right_leg_muscle_g', unit: 'kg', min: 0, max: 200_000 },
] as const satisfies readonly { key: string; wire: string; unit: Unit; min: number; max: number }[];

export type Figure = (typeof FIGURES)[number];
export type FigureKey = Figure['key'];

export const SEGMENTS = ['leftArm', 'rightArm', 'trunk', 'leftLeg', 'rightLeg'] as const;
export type Segment = (typeof SEGMENTS)[number];

/** The form's groups, in order: the figures of each. The segments are shown as a table, not in this list. */
export const GROUPS = {
  main: ['weightG', 'fatPm', 'skeletalMuscleG', 'fatMassG', 'muscleG'],
  makeup: ['fatFreeG', 'waterG', 'proteinG', 'boneG'],
  other: ['visceralFat', 'bmrKcal', 'subcutaneousFatPm', 'smiX100', 'metabolicAge', 'whrX100', 'score'],
} as const satisfies Record<string, readonly FigureKey[]>;

/** The headline figures of the latest measurement, in order. */
export const HEADLINE = ['weightG', 'fatPm', 'skeletalMuscleG'] as const satisfies readonly FigureKey[];

/** The figures drawn as a line once there are two measurements. */
export const TRENDS = ['fatPm', 'skeletalMuscleG'] as const satisfies readonly FigureKey[];

export const SEGMENT_KEYS: Readonly<Record<Segment, { readonly fat: FigureKey; readonly muscle: FigureKey }>> = {
  leftArm: { fat: 'leftArmFatG', muscle: 'leftArmMuscleG' },
  rightArm: { fat: 'rightArmFatG', muscle: 'rightArmMuscleG' },
  trunk: { fat: 'trunkFatG', muscle: 'trunkMuscleG' },
  leftLeg: { fat: 'leftLegFatG', muscle: 'leftLegMuscleG' },
  rightLeg: { fat: 'rightLegFatG', muscle: 'rightLegMuscleG' },
};

export type Values = Record<FigureKey, number | null>;

/** Where a measurement came from: typed by hand, read from a report, or brought by an automatic import. */
export type Source = 'manual' | 'upload' | 'import';

export interface Composition {
  readonly day: string;
  /** "HH:MM", the minute it was taken (the owner's zone). A day and a minute are one measurement. */
  readonly time: string;
  readonly source: Source;
  readonly values: Values;
}

/** The latest measurement of each day, newest day first, from the measurements newest first (several a day are kept by the server). */
export const latestPerDay = (items: readonly Composition[]): Composition[] => items.filter((item, index) => index === 0 || items[index - 1].day !== item.day);

const BY_KEY: Readonly<Record<FigureKey, Figure>> = Object.fromEntries(FIGURES.map((figure) => [figure.key, figure])) as Record<FigureKey, Figure>;

export const figureOf = (key: FigureKey): Figure => BY_KEY[key];

/** How many stored units make one shown unit, and how many decimals the shown one has. */
const SCALE: Readonly<Record<Unit, { readonly per: number; readonly decimals: number }>> = {
  kg: { per: 1000, decimals: 3 },
  pct: { per: 10, decimals: 1 },
  ratio: { per: 100, decimals: 2 },
  count: { per: 1, decimals: 0 },
};

/** The typed text of a figure as the stored integer, null for an empty text, undefined when it is not a number of that unit or out of range. */
export function parseFigure(text: string, key: FigureKey): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const figure = figureOf(key);
  const { per, decimals } = SCALE[figure.unit];
  const pattern = decimals === 0 ? /^(\d{1,7})$/ : new RegExp(`^(\\d{1,7})(?:[.,](\\d{1,${decimals}}))?$`);
  const match = pattern.exec(trimmed);
  if (!match) return undefined;
  const stored = Number(match[1]) * per + (decimals === 0 ? 0 : Number((match[2] ?? '').padEnd(decimals, '0')));
  return stored >= figure.min && stored <= figure.max ? stored : undefined;
}

/** A stored integer as text in its unit: kilograms drop trailing zeros ("81.2"), a share keeps one decimal ("22.4"), a ratio two ("0.86"). */
export function formatFigure(value: number, key: FigureKey): string {
  const { unit } = figureOf(key);
  const { per, decimals } = SCALE[unit];
  if (decimals === 0) return String(value);
  const sign = value < 0 ? '-' : '';
  const whole = Math.floor(Math.abs(value) / per);
  const rest = String(Math.abs(value) % per).padStart(decimals, '0');
  const fraction = unit === 'kg' ? rest.replace(/0+$/, '') : rest;
  return `${sign}${whole}${fraction ? `.${fraction}` : ''}`;
}

/** The signed difference of two stored figures as text ("+0.4", "-1.2"), or null when it is nothing or a figure is missing. */
export function formatChange(current: number | null, before: number | null, key: FigureKey): string | null {
  if (current === null || before === null || current === before) return null;
  return `${current > before ? '+' : '-'}${formatFigure(Math.abs(current - before), key)}`;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const int = (value: unknown): number | null => (typeof value === 'number' && Number.isInteger(value) ? value : null);

function parseOne(raw: unknown): Composition | null {
  if (!isObject(raw) || typeof raw.day !== 'string' || typeof raw.time !== 'string') return null;
  const values = Object.fromEntries(FIGURES.map((figure) => [figure.key, int(raw[figure.wire])])) as Values;
  const source: Source = raw.source === 'upload' || raw.source === 'import' ? raw.source : 'manual';
  return { day: raw.day, time: raw.time, source, values };
}

export function parseCompositions(body: unknown): Composition[] | null {
  if (!isObject(body) || !Array.isArray(body.measurements)) return null;
  return body.measurements.flatMap((raw): Composition[] => {
    const parsed = parseOne(raw);
    return parsed ? [parsed] : [];
  });
}

/** The measurements, newest day first. */
export async function fetchCompositions(signal?: AbortSignal): Promise<Composition[]> {
  const parsed = parseCompositions(await request('/gym/body-composition?limit=120', { signal }));
  if (!parsed) throw new Error('gym body composition: unreadable answer');
  return parsed;
}

/** What PUT /gym/body-composition/{day}/{time} takes: the figures that are known (a missing one is left out) and where they came from. */
export function compositionBody(values: Values, source: Source = 'manual'): Record<string, number | string> {
  const body: Record<string, number | string> = { source };
  for (const figure of FIGURES) {
    const value = values[figure.key];
    if (value !== null) body[figure.wire] = value;
  }
  return body;
}

const addressOf = (day: string, time: string) => `/gym/body-composition/${encodeURIComponent(day)}/${encodeURIComponent(time)}`;

/** Sets the measurement taken on a day at a minute (it replaces that one whole; a weight also sets the day's body weight when it is the day's latest). */
export async function saveComposition(day: string, time: string, values: Values, source: Source = 'manual'): Promise<void> {
  await request(addressOf(day, time), { method: 'PUT', body: compositionBody(values, source) });
}

export async function deleteComposition(day: string, time: string): Promise<void> {
  await request(addressOf(day, time), { method: 'DELETE' });
}

/** One figure of the measurements (newest first) as the oldest-first series the line chart draws; the figure is in `topWeightG`. */
export const compositionSeries = (items: readonly Composition[], key: FigureKey): SeriesPoint[] =>
  [...items].reverse().map((item) => ({ day: item.day, topWeightG: item.values[key], topLevel: null, topReps: null, volumeG: 0, bodyWeightG: null, totalReps: 0 }));

export const emptyValues = (): Values => Object.fromEntries(FIGURES.map((figure) => [figure.key, null])) as Values;
