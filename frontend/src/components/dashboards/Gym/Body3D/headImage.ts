import type { PictureShape, Placement } from '../../../../services/dashboards/gymPhoto';
import { getPhotoBlob } from '../../../../services/dashboards/photoCache';
import type { Rgb } from './bodyColors';
import { type Bounds, HEAD_MAPPING, hairColour, opaqueBounds, rowEdgeColours } from './headMapping';

/** A head picture ready for the GPU: pixels on a canvas, its shape, where the owner placed it and its hair colour. */
export interface HeadImage extends PictureShape {
  readonly canvas: HTMLCanvasElement;
  readonly placement: Placement;
  /** Null when the picture has no opaque pixel. */
  readonly hair: Rgb | null;
  /** The opaque area, as fractions of the picture; null when nothing is opaque. */
  readonly bounds: Bounds | null;
  /** The colour at the head's outer edge in each row, bottom row first (a 1 x height RGBA strip): hair high, beard lower. */
  readonly rows: Uint8Array;
}

/** What `loadHeadImage` needs from the browser: swapped for fakes in tests. */
export interface HeadImageDeps {
  /** Waits this many milliseconds (a retry's pause). */
  readonly sleep?: (ms: number) => Promise<void>;
  readonly fetchImage: (url: string, signal?: AbortSignal) => Promise<Blob>;
  /** Draws the blob on a canvas no larger than `maxSide` and gives the canvas and its RGBA pixels. */
  readonly rasterise: (blob: Blob, maxSide: number) => Promise<{ readonly canvas: HTMLCanvasElement; readonly data: ArrayLike<number>; readonly width: number; readonly height: number }>;
}

/**
 * The picture's bytes: one request per address for the session (the shared photo cache), through the API's gate with the page's own
 * credentials, a 429 waited out. A caller that is no longer interested (`signal` aborted) just stops waiting; the request goes on for
 * the next one.
 */
export async function fetchImage(url: string, signal?: AbortSignal): Promise<Blob> {
  const blob = await getPhotoBlob(url);
  if (signal?.aborted) throw new Error('aborted');
  return blob;
}

/** Decodes with createImageBitmap (no object URL, so nothing to revoke and no `blob:` image for the CSP) and draws it, scaled down, on a canvas. */
async function rasterise(blob: Blob, maxSide: number) {
  const bitmap = await createImageBitmap(blob);
  try {
    const k = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * k));
    const height = Math.max(1, Math.round(bitmap.height * k));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('head picture: no 2D canvas');
    context.drawImage(bitmap, 0, 0, width, height);
    return { canvas, data: context.getImageData(0, 0, width, height).data, width, height };
  } finally {
    bitmap.close();
  }
}

const DEFAULT_DEPS: HeadImageDeps = { fetchImage, rasterise };

/** How long to wait before the one retry of a failed fetch or decode. */
export const RETRY_PAUSE_MS = 1500;

const pause = (ms: number): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, ms));

/**
 * `loadHeadImage`, retried once after a short pause when the fetch or the decoding fails (a busy server, a dropped connection); an abort
 * is never retried. Rejects with the second failure.
 */
export async function loadHeadImageWithRetry(url: string, placement: Placement, shape: PictureShape, signal?: AbortSignal, deps: HeadImageDeps = DEFAULT_DEPS): Promise<HeadImage> {
  try {
    return await loadHeadImage(url, placement, shape, signal, deps);
  } catch (error) {
    if (signal?.aborted) throw error;
    await (deps.sleep ?? pause)(RETRY_PAUSE_MS);
    if (signal?.aborted) throw error;
    return loadHeadImage(url, placement, shape, signal, deps);
  }
}

/** Fetches and decodes one head picture. Rejects when the picture cannot be read: the caller then shows the model as it is. */
export async function loadHeadImage(url: string, placement: Placement, shape: PictureShape, signal?: AbortSignal, deps: HeadImageDeps = DEFAULT_DEPS): Promise<HeadImage> {
  const blob = await deps.fetchImage(url, signal);
  const raster = await deps.rasterise(blob, HEAD_MAPPING.maxTexture);
  const hair = hairColour(raster.data, raster.width, raster.height);
  return {
    canvas: raster.canvas,
    cutout: shape.cutout,
    width: raster.width,
    height: raster.height,
    placement,
    hair,
    bounds: opaqueBounds(raster.data, raster.width, raster.height),
    rows: rowEdgeColours(raster.data, raster.width, raster.height, hair ?? [90, 70, 55]),
  };
}
