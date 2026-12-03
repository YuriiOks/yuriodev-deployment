/*
 * Resizes and re-encodes a chosen picture in the browser before it is uploaded: at most MAX_EDGE pixels on the long edge, always a JPEG drawn
 * on a canvas, so no EXIF block (and with it no location) ever leaves the page, and the server's limit is never near. Everything goes through
 * data: addresses, which the page's CSP allows (`img-src 'self' data:`); a blob: address would be refused.
 */

export const MAX_EDGE = 768;
/** The server takes 1,000,000 bytes at most. */
export const MAX_BYTES = 900_000;
export const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp'] as const;

export interface Prepared {
  readonly blob: Blob;
  /** The same picture as a data: address, for the preview. */
  readonly dataUrl: string;
}

/** The size the picture is drawn at: the long edge at most MAX_EDGE, never enlarged. */
export function targetSize(width: number, height: number, edge: number = MAX_EDGE): { width: number; height: number } {
  const ratio = Math.min(1, edge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)) };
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

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
}

export async function prepareImage(file: Blob): Promise<Prepared> {
  const image = await loadImage(await readDataUrl(file));
  const { width, height } = targetSize(image.naturalWidth, image.naturalHeight);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('no canvas');
  // A JPEG has no transparency: a see-through PNG is drawn on white.
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);
  for (const quality of [0.85, 0.7, 0.55, 0.4]) {
    const blob = await toBlob(canvas, quality);
    if (blob && blob.size <= MAX_BYTES) return { blob, dataUrl: await readDataUrl(blob) };
  }
  throw new Error('too large');
}
