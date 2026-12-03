import type { PictureShape, Placement } from '../../../../services/dashboards/gymPhoto';
import type { Rgb } from './bodyColors';

// Where the owner's head picture goes on the 3D figure, and every number that decides it. If the face sits too high, too
// low, too small or too big on the model, change the constants of HEAD_MAPPING below (nothing else needs to move).
//
// The picture is projected onto a head-shaped dome (an ellipsoid) built round the model's skull: the front picture from the
// front onto the front half, the back picture from behind onto the rear half. The metres are the model's (Y up, the front on
// +Z, the feet at y = 0).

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
  /** Moves the picture's centre forward (+) or back (-), in metres from the skull's centre (it only matters for the depth of the dome). */
  centreShiftZ: 0,
  /** Scales every picture, on top of its saved scale. Lower it if the head looks too big, raise it if too small. */
  sizeFactor: 0.86,
  /** The dome is this fraction of the picture's half-size, so the dome's rim lies inside the picture's outline. */
  domeFill: 0.94,
  /** The dome never gets smaller than the skull times this (it must cover the skull and the face muscles). */
  coverage: 1.06,
  /** The dome's depth (front to back) is at least this fraction of its width; a head is deeper than wide. */
  minDepthRatio: 1.12,
  /**
   * The side seam: where the dome's surface turns away from the front or the back by more than this (the dot product of
   * its normal with the view axis, from `from` to `to`), it is filled with the picture's hair colour, opaque, so the sides
   * of the head are solid from every angle and the picture's own cut-out edge only shows where it faces the viewer.
   */
  seam: { from: 0.05, to: 0.32 },
  /**
   * The picture's own outline (its transparent parts cut the dome away) applies only while the camera looks along the picture's
   * axis: the dot product of the direction to the camera with the front or back axis, from `from` (not at all) to `to` (fully).
   * Turned away from that axis the head is the solid dome, so it never gets holes from the side.
   */
  cutoutView: { from: 0.8, to: 0.96 },
  /** Lighting of the flat illustration: the darkest and the brightest factor, by how much the surface faces the camera. */
  shade: { min: 0.78, max: 1 },
  /**
   * The dome's shape: 2 is an ellipsoid, higher is squarer (a rounded box at about 4). A squarer dome reaches the corners of the
   * skull (the chin) so the jaw bone does not poke out below the picture; an ellipsoid is rounder.
   */
  squareness: 2.6,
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

export interface Frame {
  /** The centre of the picture's frame in world X and Y, and its size, in metres. */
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

/**
 * The frame a picture fills in the world, from the placement the owner saved (the same numbers as in 2D: a cut-out is as
 * tall as the head oval times `scale`/1000, its width follows its own aspect; a photo fills a frame of the oval's own shape;
 * the offsets move it by thousandths of the oval's width and height) and the skull the head sits on.
 */
export function pictureFrame(skull: SkullBox, placement: Placement, shape: PictureShape): Frame {
  const m = HEAD_MAPPING;
  const centreX = (skull.min.x + skull.max.x) / 2;
  const centreY = (skull.min.y + skull.max.y) / 2 + m.centreShiftY * m.ovalHeight;
  const height = (m.ovalHeight * placement.scale * m.sizeFactor) / 1000;
  const width = shape.cutout ? (height * shape.width) / Math.max(1, shape.height) : (m.ovalWidth * placement.scale * m.sizeFactor) / 1000;
  return {
    cx: centreX + (m.ovalWidth * placement.offsetX) / 1000,
    // The saved offset is down-positive on the page (SVG), up-positive in the world.
    cy: centreY - (m.ovalHeight * placement.offsetY) / 1000,
    width,
    height,
  };
}

/** The dome for the frames of the pictures present (one or two): inside their outline, never smaller than the skull. */
export function domeFor(skull: SkullBox, frames: readonly Frame[]): Dome {
  const m = HEAD_MAPPING;
  const skullCentre = { x: (skull.min.x + skull.max.x) / 2, y: (skull.min.y + skull.max.y) / 2 + m.centreShiftY * m.ovalHeight, z: (skull.min.z + skull.max.z) / 2 + m.centreShiftZ };
  // The dome stays centred on the skull; a picture placed off-centre makes it larger on that side instead of moving it.
  const halfW = Math.max(((skull.max.x - skull.min.x) / 2) * m.coverage, ...frames.map((f) => (f.width / 2) * m.domeFill + Math.abs(f.cx - skullCentre.x)));
  const halfH = Math.max(((skull.max.y - skull.min.y) / 2) * m.coverage, ...frames.map((f) => (f.height / 2) * m.domeFill + Math.abs(f.cy - skullCentre.y)));
  const halfD = Math.max(((skull.max.z - skull.min.z) / 2) * m.coverage, halfW * m.minDepthRatio);
  return { centre: skullCentre, radii: { x: halfW, y: halfH, z: halfD } };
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
