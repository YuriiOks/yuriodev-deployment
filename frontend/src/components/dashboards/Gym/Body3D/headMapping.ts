import type { PictureShape, Placement } from '../../../../services/dashboards/gymPhoto';
import type { Rgb } from './bodyColors';

// Where the owner's head pictures go on the 3D figure, and every number that decides it. If the face sits too high, too
// low, too small or too big on the model, change the constants of HEAD_MAPPING below (nothing else needs to move).
//
// The pictures are projected onto a head-shaped dome built round the model's skull: the front picture from the front, the back
// picture from behind and the side picture (a profile facing right) from the side, blended across the diagonals. The dome is
// sized from the opaque silhouette of the picture seen in the front view (its alpha bounding box, in the world after the saved
// scale and offset), never from the picture's frame, so the head has the same height and width from every angle. The metres
// are the model's (Y up, the front on +Z, the person's left on +X, the feet at y = 0).

export const HEAD_MAPPING = {
  /**
   * The "head oval" the picture's placement is measured against, in metres: the chin-to-crown height of the figure's head
   * (the 2D map draws its head about 8.7 heads high, and so does this: 1.78 m / 8.7), and its width. A cut-out is as tall as
   * the oval times its saved scale (1.3 by default, hair and beard included), exactly as in 2D.
   */
  ovalHeight: 0.205,
  ovalWidth: 0.155,
  /** Moves the picture's centre up (+) or down (-) from the skull's centre, as a fraction of the oval height. Raise it if the face sits too low. */
  centreShiftY: 0.04,
  /** Moves the dome forward (+) or back (-), in metres from the skull's centre. */
  centreShiftZ: 0,
  /** Scales every picture, on top of its saved scale. Lower it if the head looks too big, raise it if too small. */
  sizeFactor: 0.86,
  /** The dome never gets smaller than the skull times this (it must cover the skull and the face muscles). */
  coverage: 1.02,
  /**
   * The dome's depth (front to back) is the skull's depth times this, so about 0.20 to 0.22 m, never more; a side picture is
   * fitted to it.
   */
  depthFactor: 1.06,
  /**
   * Which picture is on the head is decided by the camera's azimuth round the vertical axis alone (looking from above or below
   * changes nothing), never by the position on the dome: the front picture within `frontToSide` degrees of the front, the side
   * picture between that and `sideToBack`, the back picture beyond. With no side picture the front gives way to the back at
   * `frontToBack`. Across each boundary the incoming picture dissolves over the outgoing one inside a band `band` degrees wide,
   * and outside the bands the other pictures leave no trace.
   */
  azimuth: { frontToSide: 45, sideToBack: 135, frontToBack: 90, band: 10 },
  /**
   * The picture's own outline (its transparent parts cut the dome away) applies only while the camera looks along that picture's
   * axis: the dot product of the direction to the camera with the axis, from `from` (not at all) to `to` (fully). Turned away
   * from it the head is the solid dome, so it never gets holes from the side.
   */
  cutoutView: { from: 0.94, to: 0.985 },
  /**
   * The chosen picture keeps its full size over its own sector: nothing fades it by the angle of the surface. Only the last `edgeFeather`
   * (a fraction of the silhouette's width) at each side of its silhouette gives way to the fill, so the stretched edge pixels do not streak;
   * while the camera looks along the picture's axis (the dot product of the direction to the camera with it, from `viewFrom` to `viewTo`)
   * the whole picture shows, edge included.
   */
  edgeFeather: 0.06,
  edgeView: { from: 0.9, to: 0.985 },
  /** Lighting of the flat illustration: the darkest and the brightest factor, by how much the surface faces the camera. */
  shade: { min: 0.86, max: 1 },
  /**
   * The dome's shape: 2 is an ellipsoid, higher is squarer (a rounded box at about 4). A squarer dome reaches the corners of the
   * skull (the chin) so the jaw bone does not poke out below the picture; an ellipsoid is rounder.
   */
  squareness: 2.6,
  /**
   * The edge colour of the head that fills the sides (row by row, bottom to top of the head) is taken from the hair and beard only:
   * a pixel counts when its brightness is between `minLuma` and `maxLuma` (not a dark outline, not near-white) and within
   * `maxDistance` (RGB) of the picture's dominant hair colour. The rows are then blurred vertically over `blur` of the head's height,
   * so the side is one soft gradient, not bands, and lightened by `lighten` (a multiplier) so the fill matches the hair as drawn instead of looking darker.
   */
  rowFill: { minLuma: 45, maxLuma: 225, maxDistance: 110, blur: 0.15, lighten: 1.12 },
  /** The longest side of the texture in pixels (a larger picture is scaled down before it goes to the GPU). */
  maxTexture: 1024,
} as const;

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** The bounding box of the model's skull (or any stand-in), in metres. */
export interface SkullBox {
  readonly min: Vec3;
  readonly max: Vec3;
}

/** The skull of the committed model, used when the node cannot be measured (its box, to the millimetre). */
export const DEFAULT_SKULL: SkullBox = { min: { x: -0.073, y: 1.495, z: -0.104 }, max: { x: 0.075, y: 1.705, z: 0.1 } };

/** A box in the world: `left`/`right` along the picture's horizontal axis (X for the front and back, Z for the side), `bottom`/`top` along Y. */
export interface WorldBox {
  readonly left: number;
  readonly right: number;
  readonly bottom: number;
  readonly top: number;
}

/** The opaque area of a picture as fractions of its width and height, from its top left corner. */
export interface Bounds {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export interface Frame {
  /** The centre of the picture's frame along its horizontal axis and in Y, and its size, in metres. */
  readonly cx: number;
  readonly cy: number;
  readonly width: number;
  readonly height: number;
}

export interface Dome {
  /** The centre and the three half-axes of the ellipsoid, in metres. */
  readonly centre: Vec3;
  readonly radii: Vec3;
}

/** What the mapping needs to know of one decoded picture. */
export interface PictureInfo extends PictureShape {
  readonly placement: Placement;
  /** The opaque area; null when nothing is opaque (the whole frame is taken). */
  readonly bounds: Bounds | null;
}

export interface HeadPictures {
  readonly front: PictureInfo | null;
  readonly back: PictureInfo | null;
  readonly side: PictureInfo | null;
}

const WHOLE: Bounds = { x0: 0, y0: 0, x1: 1, y1: 1 };

/**
 * The frame a picture fills in the world, from the placement the owner saved (the same numbers as in 2D: a cut-out is as
 * tall as the head oval times `scale`/1000, its width follows its own aspect; a photo fills a frame of the oval's own shape;
 * the offsets move it by thousandths of the oval's width and height) and the skull the head sits on. `across` is the
 * horizontal centre it is measured from (the skull's X for a front or back picture, its Z for a side one).
 */
export function pictureFrame(skull: SkullBox, across: number, placement: Placement, shape: PictureShape): Frame {
  const m = HEAD_MAPPING;
  const centreY = (skull.min.y + skull.max.y) / 2 + m.centreShiftY * m.ovalHeight;
  const height = (m.ovalHeight * placement.scale * m.sizeFactor) / 1000;
  const width = shape.cutout ? (height * shape.width) / Math.max(1, shape.height) : (m.ovalWidth * placement.scale * m.sizeFactor) / 1000;
  return {
    cx: across + (m.ovalWidth * placement.offsetX) / 1000,
    // The saved offset is down-positive on the page (SVG), up-positive in the world.
    cy: centreY - (m.ovalHeight * placement.offsetY) / 1000,
    width,
    height,
  };
}

/** The world box of a picture's opaque area, from its frame. */
export function silhouetteBox(frame: Frame, bounds: Bounds | null): WorldBox {
  const b = bounds ?? WHOLE;
  const left = frame.cx - frame.width / 2;
  const top = frame.cy + frame.height / 2;
  return { left: left + b.x0 * frame.width, right: left + b.x1 * frame.width, top: top - b.y0 * frame.height, bottom: top - b.y1 * frame.height };
}

/**
 * A frame for a picture that is fitted to a given box: its silhouette gets exactly the box's height, width and centre, so the
 * silhouette's edge lies on the dome's rim and the picture's own outline is never drawn across the dome.
 */
function fittedFrame(bounds: Bounds | null, target: WorldBox): Frame {
  const b = bounds ?? WHOLE;
  const height = (target.top - target.bottom) / Math.max(1e-3, b.y1 - b.y0);
  const width = (target.right - target.left) / Math.max(1e-3, b.x1 - b.x0);
  const centreX = (target.left + target.right) / 2;
  const centreY = (target.top + target.bottom) / 2;
  return { cx: centreX - ((b.x0 + b.x1) / 2 - 0.5) * width, cy: centreY + ((b.y0 + b.y1) / 2 - 0.5) * height, width, height };
}

export interface HeadLayout {
  readonly dome: Dome;
  readonly front: Frame | null;
  readonly back: Frame | null;
  readonly side: Frame | null;
}

/**
 * Lays the pictures out. The first of front, back, side that exists is placed as the owner saved it; its silhouette (the alpha
 * bounding box, after the saved scale and offset) gives the dome its height, width and centre; the other pictures are scaled
 * and moved so their own silhouettes fit that same height and centre, whatever scale the owner saved them at (each was placed
 * against its own 2D figure), so the head has one height and width from every angle. The depth comes from the skull.
 */
export function layoutHead(skull: SkullBox, pictures: HeadPictures): HeadLayout {
  const m = HEAD_MAPPING;
  const skullCentreX = (skull.min.x + skull.max.x) / 2;
  const skullCentreY = (skull.min.y + skull.max.y) / 2 + m.centreShiftY * m.ovalHeight;
  const skullCentreZ = (skull.min.z + skull.max.z) / 2 + m.centreShiftZ;
  const skullHalf = { x: ((skull.max.x - skull.min.x) / 2) * m.coverage, y: ((skull.max.y - skull.min.y) / 2) * m.coverage, z: ((skull.max.z - skull.min.z) / 2) * m.depthFactor };

  const lead = pictures.front ?? pictures.back ?? pictures.side;
  let box: WorldBox | null = null;
  let leadFrame: Frame | null = null;
  if (lead) {
    leadFrame = pictureFrame(skull, lead === pictures.side ? skullCentreZ : skullCentreX, lead.placement, lead);
    box = silhouetteBox(leadFrame, lead.bounds);
  }
  // Height and centre come from the lead's silhouette; the width too when the lead is a front or back picture.
  const centreY = box ? (box.top + box.bottom) / 2 : skullCentreY;
  const halfH = Math.max(box ? (box.top - box.bottom) / 2 : 0, skullHalf.y);
  const leadIsSide = lead !== null && lead === pictures.side;
  const centreX = box && !leadIsSide ? (box.left + box.right) / 2 : skullCentreX;
  const halfW = Math.max(box && !leadIsSide ? (box.right - box.left) / 2 : 0, skullHalf.x);
  const fit: WorldBox = { left: centreX - halfW, right: centreX + halfW, top: centreY + halfH, bottom: centreY - halfH };

  // The dome's depth is the skull's. Every other picture is fitted so its silhouette is exactly the dome's size (height, and width
  // along its own axis: the dome's width for the back, its depth for the side), centred on the dome.
  const halfD = skullHalf.z;
  const frameOf = (picture: PictureInfo | null, own: Frame | null, centreAcross: number, halfAcross: number): Frame | null => {
    if (!picture) return null;
    if (own && picture === lead) return own;
    return fittedFrame(picture.bounds, { left: centreAcross - halfAcross, right: centreAcross + halfAcross, top: fit.top, bottom: fit.bottom });
  };
  const front = frameOf(pictures.front, leadFrame, centreX, halfW);
  const back = frameOf(pictures.back, leadFrame, centreX, halfW);
  const side = frameOf(pictures.side, leadFrame, skullCentreZ, halfD);
  return { dome: { centre: { x: centreX, y: centreY, z: skullCentreZ }, radii: { x: halfW, y: halfH, z: halfD } }, front, back, side };
}

/** The opaque bounding box of an RGBA grid (alpha above 127) as fractions of its size; null when nothing is opaque. */
export function opaqueBounds(data: ArrayLike<number>, width: number, height: number): Bounds | null {
  let x0 = width;
  let x1 = -1;
  let y0 = height;
  let y1 = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] > 127) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  return { x0: x0 / width, y0: y0 / height, x1: (x1 + 1) / width, y1: (y1 + 1) / height };
}

/**
 * The colour at the outer edge of the head in each row of a picture, bottom row first (a 1 x height RGBA strip, the order a
 * texture wants), for filling the sides of the dome where no picture shows. Per row it is the average of the hair and beard
 * pixels in the outer quarter of the row's opaque span on each side (see HEAD_MAPPING.rowFill: dark outlines, near-white and
 * pixels far from the dominant hair colour `hair` are left out); a row with no such pixel takes the nearest row that has some,
 * or `hair`. The rows are then blurred vertically over a fraction of the head's height, so the result is a soft gradient from
 * hair to beard with no bands.
 */
export function rowEdgeColours(data: ArrayLike<number>, width: number, height: number, hair: Rgb): Uint8Array {
  const f = HEAD_MAPPING.rowFill;
  const near = (r: number, g: number, b: number): boolean => {
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    return luma >= f.minLuma && luma <= f.maxLuma && Math.hypot(r - hair[0], g - hair[1], b - hair[2]) <= f.maxDistance;
  };
  const rows: (Rgb | null)[] = [];
  let top = height;
  let bottom = -1;
  for (let y = 0; y < height; y += 1) {
    let first = -1;
    let last = -1;
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] > 127) {
        if (first < 0) first = x;
        last = x;
      }
    }
    if (first < 0) {
      rows.push(null);
      continue;
    }
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
    const edge = Math.max(1, Math.round((last - first + 1) * 0.25));
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    for (let x = first; x <= last; x += 1) {
      if (x >= first + edge && x <= last - edge) continue;
      const at = (y * width + x) * 4;
      if (data[at + 3] > 127 && near(data[at], data[at + 1], data[at + 2])) {
        r += data[at];
        g += data[at + 1];
        b += data[at + 2];
        n += 1;
      }
    }
    rows.push(n > 0 ? [r / n, g / n, b / n] : null);
  }
  // Rows with nothing usable take the nearest row above that has something, then the nearest below, then the hair colour.
  const filled: Rgb[] = [];
  for (let y = 0; y < height; y += 1) {
    let found: Rgb | null = rows[y];
    for (let d = 1; found === null && (y - d >= 0 || y + d < height); d += 1) found = rows[y - d] ?? rows[y + d] ?? null;
    filled.push(found ?? hair);
  }
  // A box blur twice (a soft triangle) over a fraction of the head's height, the ends held at their own colour.
  const span = bottom >= top ? bottom - top + 1 : height;
  const radius = Math.max(0, Math.round((span * f.blur) / 4));
  let current: Rgb[] = filled;
  for (let pass = 0; pass < 2 && radius > 0; pass += 1) {
    const source = current;
    current = source.map((_, y) => {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let k = -radius; k <= radius; k += 1) {
        const c = source[Math.min(height - 1, Math.max(0, y + k))];
        r += c[0];
        g += c[1];
        b += c[2];
      }
      const n = radius * 2 + 1;
      return [r / n, g / n, b / n] as Rgb;
    });
  }
  const out = new Uint8Array(height * 4);
  for (let y = 0; y < height; y += 1) {
    const colour = current[y];
    // Bottom row first.
    const at = (height - 1 - y) * 4;
    out[at] = Math.min(255, Math.round(colour[0] * f.lighten));
    out[at + 1] = Math.min(255, Math.round(colour[1] * f.lighten));
    out[at + 2] = Math.min(255, Math.round(colour[2] * f.lighten));
    out[at + 3] = 255;
  }
  return out;
}

/**
 * The hair colour of a picture: the average of the opaque pixels in the top part of its opaque area (the hair, for a head with
 * hair on top). `data` is RGBA, 8 bits. Null when nothing is opaque. A picture with no transparency uses its top rows.
 */
export function hairColour(data: ArrayLike<number>, width: number, height: number): Rgb | null {
  let top = height;
  let bottom = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] > 127) {
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
    }
  }
  if (bottom < 0) return null;
  const band = Math.max(1, Math.round((bottom - top + 1) * 0.22));
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (let y = top; y < Math.min(height, top + band); y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4;
      if (data[at + 3] > 127) {
        r += data[at];
        g += data[at + 1];
        b += data[at + 2];
        n += 1;
      }
    }
  }
  return n === 0 ? null : [r / n, g / n, b / n];
}

export interface PictureWeights {
  readonly front: number;
  readonly side: number;
  readonly back: number;
}

/**
 * How much of each picture shows for a camera at `azimuthDegrees` round the head (0 in front of it, 90 at the person's left,
 * -90 at the right, 180 behind): the weights are in 0..1 and add up to 1, and outside the narrow bands round the boundaries
 * exactly one of them is not zero. The mirror image gives the same weights, so both sides of the head behave alike.
 */
export function pictureWeights(azimuthDegrees: number, hasSide: boolean): PictureWeights {
  const m = HEAD_MAPPING.azimuth;
  const a = Math.abs((((azimuthDegrees + 180) % 360) + 360) % 360 - 180);
  const across = (edge: number): number => {
    const t = Math.min(1, Math.max(0, (a - (edge - m.band / 2)) / m.band));
    return t * t * (3 - 2 * t);
  };
  if (!hasSide) {
    const back = across(m.frontToBack);
    return { front: 1 - back, side: 0, back };
  }
  const toSide = across(m.frontToSide);
  const toBack = across(m.sideToBack);
  return { front: 1 - toSide, side: toSide * (1 - toBack), back: toBack };
}
