import type { SeriesPoint } from './gymApi';
import { request } from './liveApi';

/*
 * Tape measurements (/api/dashboards/v1/gym/body-measurements): one row per day, every size optional. A size is a whole number of
 * millimetres on the wire; it is typed in centimetres with one decimal and converted by integer maths, and shown from the integer, so no
 * size ever passes through a float.
 */

/** The sizes with their wire name. The range the server takes is the same for all: 100 to 3000 mm, both included. */
export const TAPES = [
  { key: 'neckMm', wire: 'neck_mm' },
  { key: 'shouldersMm', wire: 'shoulders_mm' },
  { key: 'chestMm', wire: 'chest_mm' },
  { key: 'waistMm', wire: 'waist_mm' },
  { key: 'hipsMm', wire: 'hips_mm' },
  { key: 'leftArmMm', wire: 'left_arm_mm' },
  { key: 'rightArmMm', wire: 'right_arm_mm' },
  { key: 'leftForearmMm', wire: 'left_forearm_mm' },
  { key: 'rightForearmMm', wire: 'right_forearm_mm' },
  { key: 'leftThighMm', wire: 'left_thigh_mm' },
  { key: 'rightThighMm', wire: 'right_thigh_mm' },
  { key: 'leftCalfMm', wire: 'left_calf_mm' },
  { key: 'rightCalfMm', wire: 'right_calf_mm' },
] as const satisfies readonly { key: string; wire: string }[];

export type TapeKey = (typeof TAPES)[number]['key'];

export const TAPE_MIN = 100;
export const TAPE_MAX = 3000;

export type Sizes = Record<TapeKey, number | null>;

export interface Measurement {
  readonly day: string;
  readonly sizes: Sizes;
}

/** The typed centimetres ("38.5", "38,5", "84") as whole millimetres, null for an empty text, undefined when it is not a number or out of range. */
export function parseSize(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const match = /^(\d{1,4})(?:[.,](\d))?$/.exec(trimmed);
  if (!match) return undefined;
  const mm = Number(match[1]) * 10 + Number(match[2] ?? '0');
  return mm >= TAPE_MIN && mm <= TAPE_MAX ? mm : undefined;
}

/** Millimetres as centimetres: one decimal, a ".0" dropped ("38.5", "84"). */
export function formatSize(mm: number): string {
  const whole = Math.floor(mm / 10);
  const tenth = mm % 10;
  return tenth === 0 ? String(whole) : `${whole}.${tenth}`;
}

/** The signed difference of two sizes in centimetres ("+0.5", "-1"), or null when it is nothing or one is missing. */
export function formatSizeChange(current: number | null, before: number | null): string | null {
  if (current === null || before === null || current === before) return null;
  return `${current > before ? '+' : '-'}${formatSize(Math.abs(current - before))}`;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const int = (value: unknown): number | null => (typeof value === 'number' && Number.isInteger(value) ? value : null);

export function parseMeasurements(body: unknown): Measurement[] | null {
  if (!isObject(body) || !Array.isArray(body.measurements)) return null;
  return body.measurements.flatMap((raw): Measurement[] => {
    if (!isObject(raw) || typeof raw.day !== 'string') return [];
    const sizes = Object.fromEntries(TAPES.map((tape) => [tape.key, int(raw[tape.wire])])) as Sizes;
    return [{ day: raw.day, sizes }];
  });
}

/** The measurements, newest day first. */
export async function fetchMeasurements(signal?: AbortSignal): Promise<Measurement[]> {
  const parsed = parseMeasurements(await request('/gym/body-measurements?limit=120', { signal }));
  if (!parsed) throw new Error('gym body measurements: unreadable answer');
  return parsed;
}

/** What PUT /gym/body-measurements/{day} takes: the sizes that are known (a missing one is left out). */
export function measurementBody(sizes: Sizes): Record<string, number> {
  const body: Record<string, number> = {};
  for (const tape of TAPES) {
    const value = sizes[tape.key];
    if (value !== null) body[tape.wire] = value;
  }
  return body;
}

/** Sets the sizes of a day (it replaces that day's whole row). */
export async function saveMeasurement(day: string, sizes: Sizes): Promise<void> {
  await request(`/gym/body-measurements/${encodeURIComponent(day)}`, { method: 'PUT', body: measurementBody(sizes) });
}

export async function deleteMeasurement(day: string): Promise<void> {
  await request(`/gym/body-measurements/${encodeURIComponent(day)}`, { method: 'DELETE' });
}

/** One size of the measurements (newest first) as the oldest-first series the line chart draws; the size is in `topWeightG`. */
export const measurementSeries = (items: readonly Measurement[], key: TapeKey): SeriesPoint[] =>
  [...items].reverse().map((item) => ({ day: item.day, topWeightG: item.sizes[key], topLevel: null, topReps: null, volumeG: 0, bodyWeightG: null, totalReps: 0 }));

export const emptySizes = (): Sizes => Object.fromEntries(TAPES.map((tape) => [tape.key, null])) as Sizes;

/** The size one measurement before the latest that has it: the figure a change is counted against. */
export function previousSize(items: readonly Measurement[], key: TapeKey): { readonly day: string; readonly value: number } | null {
  for (const item of items.slice(1)) {
    const value = item.sizes[key];
    if (value !== null) return { day: item.day, value };
  }
  return null;
}
