import { describe, expect, it } from 'vitest';
import { DEFAULT_SKULL, HEAD_MAPPING, hairColour, layoutHead, opaqueBounds, pictureWeights, pictureFrame, rowEdgeColours, silhouetteBox, type PictureInfo } from './headMapping';

// Everything here is invented: generated pixel grids and made-up placements, no picture of anyone.

/** A width x height RGBA grid: `paint(x, y)` gives [r, g, b, a]. */
function grid(width: number, height: number, paint: (x: number, y: number) => [number, number, number, number]): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) data.set(paint(x, y), (y * width + x) * 4);
  return data;
}

const W = 576;
const H = 768;
/** A cut-out that mimics a real one: the silhouette fills about 90% of a 3:4 frame (a transparent margin round it), a light face in the middle 55% of the width, darker hair round it. */
const FIXTURE = grid(W, H, (x, y) => {
  const nx = (x - W / 2) / (W * 0.45);
  const ny = (y - H / 2) / (H * 0.45);
  if (nx * nx + ny * ny > 1) return [0, 0, 0, 0];
  const face = Math.abs(x - W / 2) < W * 0.275 && y > H * 0.3;
  return face ? [236, 190, 150, 255] : [74, 52, 38, 255];
});

const info = (placement: { offsetX: number; offsetY: number; scale: number }, data = FIXTURE): PictureInfo => ({ cutout: true, width: W, height: H, placement, bounds: opaqueBounds(data, W, H) });
const FRONT = info({ offsetX: 0, offsetY: 150, scale: 1550 });
const BACK = info({ offsetX: 0, offsetY: 275, scale: 1850 });

describe('the head mapping numbers', () => {
  it('make a head about 8 to 9 heads tall on the 1.78 m figure and narrower than it is tall', () => {
    expect(1.78 / HEAD_MAPPING.ovalHeight).toBeGreaterThan(8);
    expect(1.78 / HEAD_MAPPING.ovalHeight).toBeLessThan(9.2);
    expect(HEAD_MAPPING.ovalWidth).toBeLessThan(HEAD_MAPPING.ovalHeight);
  });
});

describe('opaqueBounds', () => {
  it('finds the opaque box of the fixture, about 90% of the frame each way', () => {
    const b = FRONT.bounds!;
    expect(b.y1 - b.y0).toBeGreaterThan(0.88);
    expect(b.y1 - b.y0).toBeLessThan(0.92);
    expect(b.x1 - b.x0).toBeGreaterThan(0.88);
    expect(b.x1 - b.x0).toBeLessThan(0.92);
    expect((b.x0 + b.x1) / 2).toBeCloseTo(0.5, 2);
  });

  it('is null for a picture with nothing opaque', () => {
    expect(opaqueBounds(grid(4, 4, () => [1, 2, 3, 0]), 4, 4)).toBeNull();
  });

  it('is the whole picture when everything is opaque', () => {
    expect(opaqueBounds(grid(4, 6, () => [1, 2, 3, 255]), 4, 6)).toEqual({ x0: 0, y0: 0, x1: 1, y1: 1 });
  });
});

describe('pictureFrame and silhouetteBox', () => {
  it('make a cut-out as tall as the head oval times its scale, as wide as its own aspect says', () => {
    const frame = pictureFrame(DEFAULT_SKULL, 0, { offsetX: 0, offsetY: 0, scale: 1300 }, { cutout: true, width: 400, height: 520 });
    expect(frame.height).toBeCloseTo(HEAD_MAPPING.ovalHeight * 1.3 * HEAD_MAPPING.sizeFactor, 9);
    expect(frame.width / frame.height).toBeCloseTo(400 / 520, 9);
  });

  it('moves by thousandths of the oval: right for a positive X, and up for a negative Y (the page counts down)', () => {
    const shape = { cutout: true, width: 400, height: 520 };
    const base = pictureFrame(DEFAULT_SKULL, 0, { offsetX: 0, offsetY: 0, scale: 1300 }, shape);
    const moved = pictureFrame(DEFAULT_SKULL, 0, { offsetX: 100, offsetY: -200, scale: 1300 }, shape);
    expect(moved.cx - base.cx).toBeCloseTo(0.1 * HEAD_MAPPING.ovalWidth, 9);
    expect(moved.cy - base.cy).toBeCloseTo(0.2 * HEAD_MAPPING.ovalHeight, 9);
  });

  it('puts the silhouette inside the frame', () => {
    const frame = pictureFrame(DEFAULT_SKULL, 0, FRONT.placement, FRONT);
    const box = silhouetteBox(frame, FRONT.bounds);
    expect(box.top - box.bottom).toBeLessThan(frame.height);
    expect(box.top - box.bottom).toBeCloseTo(frame.height * (FRONT.bounds!.y1 - FRONT.bounds!.y0), 9);
  });
});

describe('layoutHead: one head size from every angle', () => {
  const layout = layoutHead(DEFAULT_SKULL, { front: FRONT, back: BACK, side: null });
  const frontBox = silhouetteBox(layout.front!, FRONT.bounds);

  it('sizes the dome to the front picture\'s silhouette, not to its frame (no scale-squared egg)', () => {
    const silhouetteHeight = frontBox.top - frontBox.bottom;
    const frame = pictureFrame(DEFAULT_SKULL, 0, FRONT.placement, FRONT);
    expect(layout.dome.radii.y * 2).toBeGreaterThan(silhouetteHeight * 0.9);
    expect(layout.dome.radii.y * 2).toBeLessThan(silhouetteHeight * 1.1);
    expect(layout.dome.radii.y * 2).toBeLessThan(frame.height);
    // And a head, not an egg: under 0.3 m tall, about as wide as the silhouette.
    expect(layout.dome.radii.y * 2).toBeLessThan(0.3);
    expect(layout.dome.radii.x * 2).toBeGreaterThan((frontBox.right - frontBox.left) * 0.9);
    expect(layout.dome.radii.x * 2).toBeLessThan((frontBox.right - frontBox.left) * 1.1);
  });

  it('takes the depth from the skull, 0.20 to 0.22 m, never more', () => {
    expect(layout.dome.radii.z * 2).toBeGreaterThanOrEqual(0.2);
    expect(layout.dome.radii.z * 2).toBeLessThanOrEqual(0.22);
  });

  it('fits the back picture to the same silhouette height, whatever scale it was saved at', () => {
    const backBox = silhouetteBox(layout.back!, BACK.bounds);
    const frontHeight = frontBox.top - frontBox.bottom;
    expect(Math.abs(backBox.top - backBox.bottom - frontHeight) / frontHeight).toBeLessThan(0.1);
    // Centred on the same spot.
    expect((backBox.top + backBox.bottom) / 2).toBeCloseTo((frontBox.top + frontBox.bottom) / 2, 4);
  });

  it('has the same height from the front, the back and the side: the dome\'s own height, within 10%', () => {
    const side = layoutHead(DEFAULT_SKULL, { front: FRONT, back: BACK, side: info({ offsetX: 0, offsetY: 0, scale: 1200 }) });
    const heights = [side.front, side.back, side.side].map((frame, i) => {
      const bounds = [FRONT, BACK, side.side && info({ offsetX: 0, offsetY: 0, scale: 1200 })][i]!.bounds;
      const box = silhouetteBox(frame!, bounds);
      return box.top - box.bottom;
    });
    for (const h of heights) expect(Math.abs(h - side.dome.radii.y * 2) / (side.dome.radii.y * 2)).toBeLessThan(0.1);
  });

  it('covers the skull whatever the pictures say', () => {
    const tiny = layoutHead(DEFAULT_SKULL, { front: info({ offsetX: 0, offsetY: 0, scale: 1000 }), back: null, side: null });
    expect(tiny.dome.radii.y).toBeGreaterThanOrEqual(((DEFAULT_SKULL.max.y - DEFAULT_SKULL.min.y) / 2) * HEAD_MAPPING.coverage - 1e-9);
    expect(tiny.dome.radii.x).toBeGreaterThanOrEqual(((DEFAULT_SKULL.max.x - DEFAULT_SKULL.min.x) / 2) * HEAD_MAPPING.coverage - 1e-9);
  });

  it('stays centred on the skull front to back, with the skull\'s depth whatever a side picture says, and fits that picture to it', () => {
    const deep = layoutHead(DEFAULT_SKULL, { front: FRONT, back: null, side: info({ offsetX: 0, offsetY: 0, scale: 3000 }) });
    expect(deep.dome.centre.z).toBeCloseTo((DEFAULT_SKULL.min.z + DEFAULT_SKULL.max.z) / 2 + HEAD_MAPPING.centreShiftZ, 9);
    expect(deep.dome.radii.z).toBeCloseTo(((DEFAULT_SKULL.max.z - DEFAULT_SKULL.min.z) / 2) * HEAD_MAPPING.depthFactor, 9);
    const box = silhouetteBox(deep.side!, deep.side && info({ offsetX: 0, offsetY: 0, scale: 3000 }).bounds);
    expect((box.right - box.left) / 2).toBeCloseTo(deep.dome.radii.z, 9);
  });

  it('fits the back picture to the dome\'s width too, so no outline is drawn across the dome', () => {
    const box = silhouetteBox(layout.back!, BACK.bounds);
    expect((box.right - box.left) / 2).toBeCloseTo(layout.dome.radii.x, 9);
  });

  it('works from a back picture alone, or a side picture alone', () => {
    expect(layoutHead(DEFAULT_SKULL, { front: null, back: BACK, side: null }).back).not.toBeNull();
    const sideOnly = layoutHead(DEFAULT_SKULL, { front: null, back: null, side: FRONT });
    expect(sideOnly.side).not.toBeNull();
    expect(sideOnly.front).toBeNull();
  });
});

describe('hairColour', () => {
  it('averages the opaque pixels of the top band of the opaque area', () => {
    const data = grid(4, 10, (_x, y) => (y < 2 ? [0, 0, 0, 0] : y < 4 ? [200, 20, 10, 255] : [10, 200, 20, 255]));
    expect(hairColour(data, 4, 10)).toEqual([200, 20, 10]);
  });

  it('uses the top rows of a picture with no transparency, and gives null when nothing is opaque', () => {
    expect(hairColour(grid(3, 9, (_x, y) => (y < 2 ? [90, 60, 30, 255] : [250, 250, 250, 255])), 3, 9)).toEqual([90, 60, 30]);
    expect(hairColour(grid(3, 3, () => [1, 2, 3, 0]), 3, 3)).toBeNull();
  });
});

describe('rowEdgeColours: a smooth fill from the hair only', () => {
  const HAIR: [number, number, number] = [74, 52, 38];
  /** A head 40 wide and 100 tall whose outer edge alternates, row by row, hair / dark outline / near-white / grey / skin ear (as a real illustration's edge does). */
  const striped = grid(40, 100, (x, y) => {
    const inside = x >= 4 && x < 36 && y >= 5 && y < 95;
    if (!inside) return [0, 0, 0, 0];
    const outer = x < 12 || x >= 28;
    if (!outer) return [236, 190, 150, 255];
    switch (y % 4) {
      case 0:
        return [74, 52, 38, 255];
      case 1:
        return [20, 14, 10, 255];
      case 2:
        return [250, 250, 250, 255];
      default:
        return [150, 150, 150, 255];
    }
  });
  const L = HEAD_MAPPING.rowFill.lighten;
  const rows = rowEdgeColours(striped, 40, 100, HAIR);
  const texel = (y: number) => Array.from(rows.slice((99 - y) * 4, (99 - y) * 4 + 3));

  it('gives one RGBA texel per row, bottom row first, opaque', () => {
    expect(rows.length).toBe(400);
    expect(rows[3]).toBe(255);
  });

  it('ignores outline, near-white and grey pixels, so every row is the hair colour (a little lightened)', () => {
    for (let y = 8; y < 92; y += 1) {
      const [r, g, b] = texel(y);
      expect(Math.abs(r - Math.round(74 * L))).toBeLessThanOrEqual(3);
      expect(Math.abs(g - Math.round(52 * L))).toBeLessThanOrEqual(3);
      expect(Math.abs(b - Math.round(38 * L))).toBeLessThanOrEqual(3);
    }
  });

  it('has no bands: neighbouring rows never differ by more than a few levels, whatever the picture does from row to row', () => {
    const noisy = grid(40, 100, (x, y) => {
      if (x < 4 || x >= 36 || y < 5 || y >= 95) return [0, 0, 0, 0];
      if (!(x < 12 || x >= 28)) return [236, 190, 150, 255];
      // Hair rows that really differ: brown, then a lighter brown, row by row.
      return y % 2 === 0 ? [74, 52, 38, 255] : [110, 80, 60, 255];
    });
    const smooth = rowEdgeColours(noisy, 40, 100, HAIR);
    let worst = 0;
    for (let y = 1; y < 100; y += 1) worst = Math.max(worst, Math.abs(smooth[y * 4] - smooth[(y - 1) * 4]));
    expect(worst).toBeLessThanOrEqual(4);
  });

  it('blends a hair top into a beard bottom over the head\'s height instead of stepping', () => {
    const beard = grid(40, 100, (x, y) => {
      if (x < 4 || x >= 36 || y < 5 || y >= 95) return [0, 0, 0, 0];
      if (!(x < 12 || x >= 28)) return [236, 190, 150, 255];
      return y < 50 ? [74, 52, 38, 255] : [110, 80, 60, 255];
    });
    const smooth = rowEdgeColours(beard, 40, 100, HAIR);
    const red = (y: number) => smooth[(99 - y) * 4];
    expect(red(20)).toBeLessThan(red(80));
    // The step is spread over several rows, not one.
    expect(Math.abs(red(51) - red(48))).toBeLessThan(36 * HEAD_MAPPING.rowFill.lighten * 0.6);
  });

  it('falls back to the hair colour for a row with nothing usable, and when nothing at all is opaque', () => {
    const L3 = HEAD_MAPPING.rowFill.lighten;
    expect(Array.from(rowEdgeColours(grid(2, 2, () => [9, 9, 9, 0]), 2, 2, [7, 8, 9]).slice(0, 4))).toEqual([Math.round(7 * L3), Math.round(8 * L3), Math.round(9 * L3), 255]);
    const whiteOnly = grid(20, 10, () => [250, 250, 250, 255]);
    const L2 = HEAD_MAPPING.rowFill.lighten;
    expect(Array.from(rowEdgeColours(whiteOnly, 20, 10, HAIR).slice(0, 4))).toEqual([Math.round(74 * L2), Math.round(52 * L2), Math.round(38 * L2), 255]);
  });
});

describe('pictureWeights: one picture at a time, by azimuth alone', () => {
  const nonZero = (w: { front: number; side: number; back: number }) => [w.front, w.side, w.back].filter((x) => x > 1e-9).length;
  const band = HEAD_MAPPING.azimuth.band / 2;

  it('shows exactly one picture outside the bands, on both sides of the head (with a side picture)', () => {
    const outside: [number, 'front' | 'side' | 'back'][] = [
      [0, 'front'],
      [20, 'front'],
      [45 - band, 'front'],
      [45 + band, 'side'],
      [60, 'side'],
      [90, 'side'],
      [120, 'side'],
      [135 - band, 'side'],
      [135 + band, 'back'],
      [160, 'back'],
      [180, 'back'],
    ];
    for (const [azimuth, picture] of outside) {
      for (const sign of [1, -1]) {
        const w = pictureWeights(sign * azimuth, true);
        expect(nonZero(w), `${sign * azimuth} degrees`).toBe(1);
        expect(w[picture], `${sign * azimuth} degrees`).toBe(1);
      }
    }
  });

  it('gives the front picture until 90 degrees and the back one beyond, with no side picture, with one dissolve at 90', () => {
    for (const sign of [1, -1]) {
      expect(pictureWeights(sign * 0, false)).toEqual({ front: 1, side: 0, back: 0 });
      expect(pictureWeights(sign * 60, false)).toEqual({ front: 1, side: 0, back: 0 });
      expect(pictureWeights(sign * 90 + sign * band + 0.001, false).back).toBeCloseTo(1, 3);
      expect(pictureWeights(sign * 135, false)).toEqual({ front: 0, side: 0, back: 1 });
      expect(pictureWeights(sign * 180, false)).toEqual({ front: 0, side: 0, back: 1 });
    }
    const mid = pictureWeights(90, false);
    expect(mid.front).toBeCloseTo(0.5, 9);
    expect(mid.back).toBeCloseTo(0.5, 9);
  });

  it('dissolves across a boundary only inside its band, and the weights always add up to 1', () => {
    expect(pictureWeights(45, true).front).toBeCloseTo(0.5, 9);
    expect(pictureWeights(45, true).side).toBeCloseTo(0.5, 9);
    expect(pictureWeights(135, true).side).toBeCloseTo(0.5, 9);
    expect(pictureWeights(135, true).back).toBeCloseTo(0.5, 9);
    for (let azimuth = -180; azimuth <= 180; azimuth += 3) {
      for (const hasSide of [true, false]) {
        const w = pictureWeights(azimuth, hasSide);
        expect(w.front + w.side + w.back).toBeCloseTo(1, 9);
        expect(nonZero(w)).toBeLessThanOrEqual(2);
      }
    }
  });

  it('is the same for a camera turned round the circle once more, and is symmetric', () => {
    expect(pictureWeights(50 + 360, true)).toEqual(pictureWeights(50, true));
    expect(pictureWeights(-50, true)).toEqual(pictureWeights(50, true));
  });
});
