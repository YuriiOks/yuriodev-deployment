/*
 * Resizes and re-encodes a chosen picture in the browser before it is uploaded: at most MAX_EDGE pixels on the long edge, always drawn on a
 * canvas, so no EXIF block (and with it no location) ever leaves the page. An opaque picture becomes a JPEG; a picture with any transparent
 * pixel keeps its transparency (WebP with alpha, or a PNG where the browser cannot encode WebP) and is a cut-out. The result is stepped down
 * (quality, then size) until it is under the cap, never refused for being a little large. Everything goes through data: addresses, which the
 * page's CSP allows (`img-src 'self' data:`); a blob: address would be refused.
 */

export const MAX_EDGE = 768;
/** The server takes 1,000,000 bytes at most. */
export const MAX_BYTES = 900_000;
export const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp'] as const;

export interface Prepared {
  readonly blob: Blob;
  /** The same picture as a data: address, for the preview. */
  readonly dataUrl: string;
  /** Some pixel is not opaque: the picture is a cut-out that replaces the drawn head. */
  readonly hasAlpha: boolean;
  /** The size in pixels of the encoded picture. */
  readonly width: number;
  readonly height: number;
}

/** The size the picture is drawn at: the long edge at most `edge`, never enlarged. */
export function targetSize(width: number, height: number, edge: number = MAX_EDGE): { width: number; height: number } {
  const ratio = Math.min(1, edge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)) };
}

/** Whether any pixel of RGBA data (four bytes a pixel) is not fully opaque. */
export function hasTransparency(pixels: ArrayLike<number>): boolean {
  for (let at = 3; at < pixels.length; at += 4) if (pixels[at] < 255) return true;
  return false;
}

function readDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('unreadable')));
    reader.onerror = () => reject(new Error('unreadable'));
    reader.readAsDataURL(blob);
  });
}

/** The bytes of a blob (read through a FileReader, which every browser has). */
export function toBuffer(blob: Blob): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => (reader.result !== null && typeof reader.result !== 'string' ? resolve(reader.result) : reject(new Error('unreadable')));
    reader.onerror = () => reject(new Error('unreadable'));
    reader.readAsArrayBuffer(blob);
  });
}

function loadImage(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('not an image'));
    image.src = source;
  });
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

function drawn(image: HTMLImageElement, width: number, height: number): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('no canvas');
  context.drawImage(image, 0, 0, width, height);
  return { canvas, context };
}

/** Encodes a canvas with transparency: WebP (quality steps), else PNG, where a browser cannot encode WebP (it then answers PNG, whatever was asked). */
async function encodeAlpha(canvas: HTMLCanvasElement): Promise<Blob | null> {
  for (const quality of [0.9, 0.8, 0.65, 0.5]) {
    const blob = await toBlob(canvas, 'image/webp', quality);
    if (blob && blob.type === 'image/webp') {
      if (blob.size <= MAX_BYTES) return blob;
    } else {
      // No WebP encoder: a PNG has no quality, so asking again only changes the size.
      const png = await toBlob(canvas, 'image/png');
      return png && png.size <= MAX_BYTES ? png : null;
    }
  }
  return null;
}

async function encodeOpaque(canvas: HTMLCanvasElement): Promise<Blob | null> {
  for (const quality of [0.85, 0.7, 0.55, 0.4]) {
    const blob = await toBlob(canvas, 'image/jpeg', quality);
    if (blob && blob.size <= MAX_BYTES) return blob;
  }
  return null;
}

export async function prepareImage(file: Blob): Promise<Prepared> {
  const image = await loadImage(await readDataUrl(file));
  let size = targetSize(image.naturalWidth, image.naturalHeight);
  const first = drawn(image, size.width, size.height);
  const hasAlpha = hasTransparency(first.context.getImageData(0, 0, size.width, size.height).data);
  let canvas = first.canvas;
  // Too large for the cap: a smaller picture, step by step (about 15% a step), rather than a refusal.
  for (let step = 0; step < 8; step += 1) {
    const blob = await (hasAlpha ? encodeAlpha(canvas) : encodeOpaque(canvas));
    if (blob) return { blob, dataUrl: await readDataUrl(blob), hasAlpha, width: canvas.width, height: canvas.height };
    size = { width: Math.max(1, Math.round(size.width * 0.85)), height: Math.max(1, Math.round(size.height * 0.85)) };
    canvas = drawn(image, size.width, size.height).canvas;
  }
  throw new Error('too large');
}
