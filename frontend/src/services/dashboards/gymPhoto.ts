import { API_BASE, request } from './liveApi';

/*
 * The owner's picture for the head of the 2D figure, a photo or a drawing (GET|PUT|DELETE /gym/profile/photo/{slot}). It is kept in the
 * database; the page resizes and re-encodes it first (`photoImage.ts`), which also drops its EXIF data. The placement is integers: the picture
 * sits in a frame as large as the head's box times `scale`/1000, moved by `offsetX` and `offsetY` thousandths of the box's width and height.
 * An opaque photo covers that frame (`preserveAspectRatio="xMidYMid slice"`) and is clipped to the head, so no natural size is needed. A
 * picture with transparency is a cut-out: it replaces the drawn head, is not clipped, and is laid out by its own size (its height is the box's
 * height times the scale, its width follows its aspect), so hair, ears and a beard may reach past the head.
 */

export type PhotoSlot = 'front' | 'back' | 'side';

export const MIN_SCALE = 1000;
export const MAX_SCALE = 5000;
/** A cut-out is first shown about 1.3 times as tall as the head oval. */
export const CUTOUT_SCALE = 1300;
/** A cut-out may be moved this far from the centre (thousandths of the head box): it need not cover the head. */
const CUTOUT_ROOM = 500;

export interface Placement {
  /** Thousandths of the head box's width, -1000..1000. */
  readonly offsetX: number;
  /** Thousandths of the head box's height, -1000..1000. */
  readonly offsetY: number;
  /** Thousandths: 1000 is a photo just covering the head, or a cut-out as tall as the head box. */
  readonly scale: number;
}

/** What decides how a saved or chosen picture is laid out. */
export interface PictureShape {
  /** Transparent: it replaces the drawn head instead of being clipped to it. */
  readonly cutout: boolean;
  /** Its size in pixels, for the aspect of a cut-out. */
  readonly width: number;
  readonly height: number;
}

export interface HeadPhoto extends Placement, PictureShape {
  readonly slot: PhotoSlot;
  /** When it was saved: the version in the picture's address. */
  readonly version: string;
}

export const CENTRED: Placement = { offsetX: 0, offsetY: 0, scale: MIN_SCALE };
export const CUTOUT_CENTRED: Placement = { offsetX: 0, offsetY: 0, scale: CUTOUT_SCALE };

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const whole = (value: unknown): number | null => (typeof value === 'number' && Number.isInteger(value) ? value : null);
const isSlot = (value: unknown): value is PhotoSlot => value === 'front' || value === 'back' || value === 'side';

export function parsePhotos(body: unknown): HeadPhoto[] {
  if (!isObject(body) || !Array.isArray(body.photos)) return [];
  return body.photos.flatMap((raw): HeadPhoto[] => {
    if (!isObject(raw) || !isSlot(raw.slot) || typeof raw.updated_at !== 'string') return [];
    const offsetX = whole(raw.offset_x);
    const offsetY = whole(raw.offset_y);
    const scale = whole(raw.scale);
    if (offsetX === null || offsetY === null || scale === null) return [];
    const cutout = raw.cutout === true;
    return [{ slot: raw.slot, version: raw.updated_at, cutout, width: whole(raw.width) ?? 1, height: whole(raw.height) ?? 1, ...clampPlacement({ offsetX, offsetY, scale }, cutout) }];
  });
}

/** Keeps the placement where an opaque photo still covers the head (the scale in range, the offset within the spare room on each side), or where a cut-out is still near it. */
export function clampPlacement(placement: Placement, cutout = false): Placement {
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.round(placement.scale)));
  const room = cutout ? CUTOUT_ROOM : Math.floor((scale - MIN_SCALE) / 2);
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

/** The frame a picture fills, in the units of the head box. A photo fills a frame of the box's own shape; a cut-out is as tall as the box times the scale and as wide as its aspect says. */
export function frameRect(box: Box, placement: Placement, shape?: PictureShape): Box {
  const height = (box.height * placement.scale) / 1000;
  const width = shape?.cutout ? (height * shape.width) / Math.max(1, shape.height) : (box.width * placement.scale) / 1000;
  const centreX = box.x + box.width / 2 + (box.width * placement.offsetX) / 1000;
  const centreY = box.y + box.height / 2 + (box.height * placement.offsetY) / 1000;
  return { x: centreX - width / 2, y: centreY - height / 2, width, height };
}

/** The picture's address; `version` makes a replaced picture a new address. */
export const photoUrl = (slot: PhotoSlot, version: string): string => `${API_BASE}/gym/profile/photo/${slot}?v=${encodeURIComponent(version)}`;

export async function fetchPhotos(signal?: AbortSignal): Promise<HeadPhoto[]> {
  return parsePhotos(await request('/gym/profile/photo', { signal }));
}

/** Saves the picture of a slot: `data` is the re-encoded image with its shape, or null to keep the saved one and change only its placement. */
export async function savePhoto(slot: PhotoSlot, data: ArrayBuffer | null, contentType: string, placement: Placement, shape?: PictureShape): Promise<void> {
  const { offsetX, offsetY, scale } = clampPlacement(placement, shape?.cutout ?? false);
  const size = data && shape ? `&width=${shape.width}&height=${shape.height}&cutout=${shape.cutout}` : '';
  const query = `offset_x=${offsetX}&offset_y=${offsetY}&scale=${scale}${size}`;
  await request(`/gym/profile/photo/${slot}?${query}`, { method: 'PUT', raw: { data: data ?? new ArrayBuffer(0), contentType } });
}

export async function removePhoto(slot: PhotoSlot): Promise<void> {
  await request(`/gym/profile/photo/${slot}`, { method: 'DELETE' });
}
