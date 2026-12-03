import { API_BASE, request } from './liveApi';

/*
 * The owner's photo for the head of the 2D figure (GET|PUT|DELETE /gym/profile/photo/{slot}). The photo is kept in the database; the page
 * resizes and re-encodes it first (`gymPhotoImage.ts`), which also drops its EXIF data. The placement is integers: the photo sits in a frame
 * as large as the head's box times `scale`/1000, moved by `offsetX` and `offsetY` thousandths of the box's width and height, and covers that
 * frame (`preserveAspectRatio="xMidYMid slice"`), so no natural size is ever needed.
 */

export type PhotoSlot = 'front' | 'side';

export const MIN_SCALE = 1000;
export const MAX_SCALE = 5000;

export interface Placement {
  /** Thousandths of the head box's width, -1000..1000. */
  readonly offsetX: number;
  /** Thousandths of the head box's height, -1000..1000. */
  readonly offsetY: number;
  /** Thousandths: 1000 is the photo just covering the head. */
  readonly scale: number;
}

export interface HeadPhoto extends Placement {
  readonly slot: PhotoSlot;
  /** When it was saved: the version in the picture's address. */
  readonly version: string;
}

export const CENTRED: Placement = { offsetX: 0, offsetY: 0, scale: MIN_SCALE };

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const whole = (value: unknown): number | null => (typeof value === 'number' && Number.isInteger(value) ? value : null);

export function parsePhotos(body: unknown): HeadPhoto[] {
  if (!isObject(body) || !Array.isArray(body.photos)) return [];
  return body.photos.flatMap((raw): HeadPhoto[] => {
    if (!isObject(raw) || (raw.slot !== 'front' && raw.slot !== 'side') || typeof raw.updated_at !== 'string') return [];
    const offsetX = whole(raw.offset_x);
    const offsetY = whole(raw.offset_y);
    const scale = whole(raw.scale);
    if (offsetX === null || offsetY === null || scale === null) return [];
    return [{ slot: raw.slot, version: raw.updated_at, ...clampPlacement({ offsetX, offsetY, scale }) }];
  });
}

/** Keeps the placement where the photo still covers the head: the scale in range, and the offset no larger than the spare room on each side. */
export function clampPlacement(placement: Placement): Placement {
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.round(placement.scale)));
  const room = Math.floor((scale - MIN_SCALE) / 2);
  // `+ 0` turns a negative zero into a plain one.
  const limit = (value: number): number => Math.min(room, Math.max(-room, Math.round(value))) + 0;
  return { offsetX: limit(placement.offsetX), offsetY: limit(placement.offsetY), scale };
}

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The frame the photo fills, in the units of the box it covers. */
export function frameRect(box: Box, placement: Placement): Box {
  const width = (box.width * placement.scale) / 1000;
  const height = (box.height * placement.scale) / 1000;
  const centreX = box.x + box.width / 2 + (box.width * placement.offsetX) / 1000;
  const centreY = box.y + box.height / 2 + (box.height * placement.offsetY) / 1000;
  return { x: centreX - width / 2, y: centreY - height / 2, width, height };
}

/** The picture's address; `version` makes a replaced photo a new address. */
export const photoUrl = (slot: PhotoSlot, version: string): string => `${API_BASE}/gym/profile/photo/${slot}?v=${encodeURIComponent(version)}`;

export async function fetchPhotos(signal?: AbortSignal): Promise<HeadPhoto[]> {
  return parsePhotos(await request('/gym/profile/photo', { signal }));
}

/** Saves the photo of a slot: `data` is the re-encoded image, or null to keep the saved one and change only its placement. */
export async function savePhoto(slot: PhotoSlot, data: ArrayBuffer | null, contentType: string, placement: Placement): Promise<void> {
  const { offsetX, offsetY, scale } = clampPlacement(placement);
  const query = `offset_x=${offsetX}&offset_y=${offsetY}&scale=${scale}`;
  await request(`/gym/profile/photo/${slot}?${query}`, { method: 'PUT', raw: { data: data ?? new ArrayBuffer(0), contentType } });
}

export async function removePhoto(slot: PhotoSlot): Promise<void> {
  await request(`/gym/profile/photo/${slot}`, { method: 'DELETE' });
}
