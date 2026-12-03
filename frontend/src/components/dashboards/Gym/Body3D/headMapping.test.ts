import { describe, expect, it } from 'vitest';
import { DEFAULT_SKULL, domeFor, HEAD_MAPPING, hairColour, pictureFrame } from './headMapping';

// Everything here is invented: tiny generated pixel grids and made-up placements, no picture of anyone.

const cutout = { cutout: true, width: 400, height: 520 };
const photo = { cutout: false, width: 800, height: 600 };
const CENTRED = { offsetX: 0, offsetY: 0, scale: 1300 };

describe('the head mapping numbers', () => {
  it('make a head about 8 to 9 heads tall on the 1.78 m figure, narrower than it is tall, and a dome deeper than it is wide', () => {
    expect(1.78 / HEAD_MAPPING.ovalHeight).toBeGreaterThan(8);
    expect(1.78 / HEAD_MAPPING.ovalHeight).toBeLessThan(9.2);
    expect(HEAD_MAPPING.ovalWidth).toBeLessThan(HEAD_MAPPING.ovalHeight);
    expect(HEAD_MAPPING.minDepthRatio).toBeGreaterThan(1);
  });
});

describe('pictureFrame', () => {
  it('makes a cut-out as tall as the head oval times its scale, as wide as its own aspect says', () => {
    const frame = pictureFrame(DEFAULT_SKULL, CENTRED, cutout);
    expect(frame.height).toBeCloseTo((HEAD_MAPPING.ovalHeight * 1.3 * HEAD_MAPPING.sizeFactor), 9);
    expect(frame.width / frame.height).toBeCloseTo(400 / 520, 9);
  });

  it('centres the picture on the skull, a little above its middle by the shift', () => {
    const frame = pictureFrame(DEFAULT_SKULL, CENTRED, cutout);
    expect(frame.cx).toBeCloseTo((DEFAULT_SKULL.min.x + DEFAULT_SKULL.max.x) / 2, 9);
    expect(frame.cy).toBeCloseTo((DEFAULT_SKULL.min.y + DEFAULT_SKULL.max.y) / 2 + HEAD_MAPPING.centreShiftY * HEAD_MAPPING.ovalHeight, 9);
  });

  it('fills a photo with a frame of the oval\'s own shape, whatever the photo\'s aspect', () => {
    const frame = pictureFrame(DEFAULT_SKULL, { offsetX: 0, offsetY: 0, scale: 1000 }, photo);
    expect(frame.width / frame.height).toBeCloseTo(HEAD_MAPPING.ovalWidth / HEAD_MAPPING.ovalHeight, 9);
  });

  it('moves by thousandths of the oval: right for a positive X, and up for a negative Y (the page counts down)', () => {
    const base = pictureFrame(DEFAULT_SKULL, CENTRED, cutout);
    const moved = pictureFrame(DEFAULT_SKULL, { offsetX: 100, offsetY: -200, scale: 1300 }, cutout);
    expect(moved.cx - base.cx).toBeCloseTo(0.1 * HEAD_MAPPING.ovalWidth, 9);
    expect(moved.cy - base.cy).toBeCloseTo(0.2 * HEAD_MAPPING.ovalHeight, 9);
  });

  it('grows with the saved scale', () => {
    expect(pictureFrame(DEFAULT_SKULL, { offsetX: 0, offsetY: 0, scale: 2000 }, cutout).height).toBeGreaterThan(pictureFrame(DEFAULT_SKULL, CENTRED, cutout).height);
  });
});

describe('domeFor', () => {
  const halfOf = (box: typeof DEFAULT_SKULL) => ({ x: (box.max.x - box.min.x) / 2, y: (box.max.y - box.min.y) / 2, z: (box.max.z - box.min.z) / 2 });

  it('covers the skull in every direction, with a picture or without', () => {
    const half = halfOf(DEFAULT_SKULL);
    for (const frames of [[], [pictureFrame(DEFAULT_SKULL, CENTRED, cutout)]]) {
      const dome = domeFor(DEFAULT_SKULL, frames);
      expect(dome.radii.x).toBeGreaterThanOrEqual(half.x * HEAD_MAPPING.coverage - 1e-9);
      expect(dome.radii.y).toBeGreaterThanOrEqual(half.y * HEAD_MAPPING.coverage - 1e-9);
      expect(dome.radii.z).toBeGreaterThanOrEqual(half.z * HEAD_MAPPING.coverage - 1e-9);
    }
  });

  it('stays centred on the skull and grows to hold a picture that is placed off-centre', () => {
    const centred = domeFor(DEFAULT_SKULL, [pictureFrame(DEFAULT_SKULL, { offsetX: 0, offsetY: 0, scale: 2500 }, cutout)]);
    const shifted = domeFor(DEFAULT_SKULL, [pictureFrame(DEFAULT_SKULL, { offsetX: 400, offsetY: 0, scale: 2500 }, cutout)]);
    expect(shifted.centre).toEqual(centred.centre);
    expect(shifted.radii.x).toBeGreaterThan(centred.radii.x);
  });

  it('is deeper than the minimum ratio of its width', () => {
    const dome = domeFor(DEFAULT_SKULL, [pictureFrame(DEFAULT_SKULL, { offsetX: 0, offsetY: 0, scale: 3000 }, cutout)]);
    expect(dome.radii.z).toBeGreaterThanOrEqual(dome.radii.x * HEAD_MAPPING.minDepthRatio - 1e-9);
  });
});

/** A width x height RGBA grid: `paint(x, y)` gives [r, g, b, a]. */
function grid(width: number, height: number, paint: (x: number, y: number) => [number, number, number, number]): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) data.set(paint(x, y), (y * width + x) * 4);
  return data;
}

describe('hairColour', () => {
  it('averages the opaque pixels of the top band of the opaque area', () => {
    // Transparent top margin of 2 rows; then 2 rows of red "hair", then 6 rows of green "face".
    const data = grid(4, 10, (_x, y) => (y < 2 ? [0, 0, 0, 0] : y < 4 ? [200, 20, 10, 255] : [10, 200, 20, 255]));
    expect(hairColour(data, 4, 10)).toEqual([200, 20, 10]);
  });

  it('ignores transparent pixels inside the band', () => {
    const data = grid(4, 4, (x, y) => (y === 0 && x < 2 ? [100, 100, 100, 255] : y === 0 ? [255, 0, 0, 0] : [0, 0, 255, 255]));
    expect(hairColour(data, 4, 4)).toEqual([100, 100, 100]);
  });

  it('uses the top rows of a picture with no transparency', () => {
    const data = grid(3, 9, (_x, y) => (y < 2 ? [90, 60, 30, 255] : [250, 250, 250, 255]));
    expect(hairColour(data, 3, 9)).toEqual([90, 60, 30]);
  });

  it('gives null when nothing is opaque', () => {
    expect(hairColour(grid(3, 3, () => [1, 2, 3, 0]), 3, 3)).toBeNull();
  });
});
