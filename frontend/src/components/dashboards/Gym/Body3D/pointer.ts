// Pointer maths of the 3D view, kept free of three and of the DOM so it can be tested.

/** The part of a DOMRect the maths needs (CSS pixels, from getBoundingClientRect). */
export interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Normalised device coordinates (x right, y up, both -1..1) of a pointer at client coordinates, for a canvas whose
 * box on the page is `box`. Everything is in CSS pixels, so the canvas' own offset on the page is taken into account
 * and the device pixel ratio does not matter (the canvas' bitmap size is never used). Null for an empty box.
 */
export function ndcOf(clientX: number, clientY: number, box: Box): { readonly x: number; readonly y: number } | null {
  if (box.width <= 0 || box.height <= 0) return null;
  return { x: ((clientX - box.left) / box.width) * 2 - 1, y: -((clientY - box.top) / box.height) * 2 + 1 };
}

/** The pointer's position inside the canvas' box, in CSS pixels (where the tip is placed). */
export function localOf(clientX: number, clientY: number, box: Box): { readonly x: number; readonly y: number } {
  return { x: clientX - box.left, y: clientY - box.top };
}

/** True when the pointer moved less than `slop` pixels between press and release: a click, not a drag. */
export function isClick(downX: number, downY: number, upX: number, upY: number, slop: number): boolean {
  return Math.hypot(upX - downX, upY - downY) <= slop;
}

/**
 * The distance at which a figure of `height` by `width` metres (centred on the camera's target) fits a view with the
 * given vertical field of view (degrees) and aspect (width / height), with `padding` as a factor of margin.
 */
export function fitDistance(fovDegrees: number, aspect: number, height: number, width: number, padding: number): number {
  const half = Math.tan((fovDegrees * Math.PI) / 360);
  return Math.max(height / 2 / half, width / 2 / (half * aspect)) * padding;
}

/** The world size of one CSS pixel at `distance` for a view of `viewHeightPx` pixels: what keeps an outline a constant width on screen. */
export function worldPerPixel(fovDegrees: number, distance: number, viewHeightPx: number): number {
  return (2 * distance * Math.tan((fovDegrees * Math.PI) / 360)) / Math.max(1, viewHeightPx);
}
