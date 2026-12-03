import { describe, expect, it } from 'vitest';
import { CENTRED, clampPlacement, CUTOUT_CENTRED, frameRect, parsePhotos, photoUrl } from './gymPhoto';

const BOX = { x: 80, y: 5, width: 40, height: 50 };

describe('the head photo placement', () => {
  it('covers the box exactly at 1.0x and grows and moves from its centre', () => {
    expect(frameRect(BOX, CENTRED)).toEqual(BOX);
    expect(frameRect(BOX, { offsetX: 0, offsetY: 0, scale: 2000 })).toEqual({ x: 60, y: -20, width: 80, height: 100 });
    // A quarter of the width to the right, a tenth of the height down.
    expect(frameRect(BOX, { offsetX: 250, offsetY: 100, scale: 2000 })).toEqual({ x: 70, y: -15, width: 80, height: 100 });
  });

  it('keeps the photo covering the head: the scale in range, the offset within the spare room', () => {
    expect(clampPlacement({ offsetX: 400, offsetY: -400, scale: 1000 })).toEqual({ offsetX: 0, offsetY: 0, scale: 1000 });
    expect(clampPlacement({ offsetX: 400, offsetY: -400, scale: 1500 })).toEqual({ offsetX: 250, offsetY: -250, scale: 1500 });
    expect(clampPlacement({ offsetX: 10, offsetY: 10, scale: 99999 })).toEqual({ offsetX: 10, offsetY: 10, scale: 5000 });
    expect(clampPlacement({ offsetX: 0, offsetY: 0, scale: 10 }).scale).toBe(1000);
    expect(clampPlacement({ offsetX: 12.6, offsetY: 0, scale: 1500 }).offsetX).toBe(13);
  });

  it('lays a cut-out out by its own aspect: as tall as the box times the scale, as wide as its size says, never cropped', () => {
    const shape = { cutout: true, width: 1086, height: 1448 };
    const frame = frameRect(BOX, { offsetX: 0, offsetY: 0, scale: 1300 }, shape);
    expect(frame.height).toBeCloseTo(65, 9);
    expect(frame.width).toBeCloseTo(65 * 0.75, 9);
    // Centred on the box.
    expect(frame.x + frame.width / 2).toBeCloseTo(100, 9);
    expect(frame.y + frame.height / 2).toBeCloseTo(30, 9);
    // A photo of the same size is still laid out as the box's own shape.
    expect(frameRect(BOX, { offsetX: 0, offsetY: 0, scale: 1300 }, { ...shape, cutout: false }).width).toBeCloseTo(52, 9);
  });

  it('lets a cut-out move by half a head even at its first scale, where a photo has no room at all', () => {
    expect(clampPlacement({ offsetX: 800, offsetY: -800, scale: 1300 }, true)).toEqual({ offsetX: 500, offsetY: -500, scale: 1300 });
    expect(clampPlacement({ offsetX: 800, offsetY: -800, scale: 1000 }, false)).toEqual({ offsetX: 0, offsetY: 0, scale: 1000 });
    expect(CUTOUT_CENTRED.scale).toBe(1300);
  });

  it('keeps every frame over the whole box wherever a clamped placement puts it', () => {
    for (const scale of [1000, 1200, 2500, 5000]) {
      for (const offset of [-1000, -300, 0, 300, 1000]) {
        const frame = frameRect(BOX, clampPlacement({ offsetX: offset, offsetY: offset, scale }));
        expect(frame.x).toBeLessThanOrEqual(BOX.x + 1e-9);
        expect(frame.y).toBeLessThanOrEqual(BOX.y + 1e-9);
        expect(frame.x + frame.width).toBeGreaterThanOrEqual(BOX.x + BOX.width - 1e-9);
        expect(frame.y + frame.height).toBeGreaterThanOrEqual(BOX.y + BOX.height - 1e-9);
      }
    }
  });
});

describe('reading the saved photos', () => {
  it('keeps what it can use and clamps what it keeps', () => {
    const answer = {
      photos: [
        { slot: 'front', content_type: 'image/png', offset_x: 5000, offset_y: -3, scale: 1800, updated_at: '2026-11-20T09:00:00Z' },
        { slot: 'side', content_type: 'image/png', offset_x: 0, offset_y: 0, scale: 1000, updated_at: '2026-11-21T09:00:00Z' },
        { slot: 'back', content_type: 'image/webp', offset_x: 900, offset_y: -900, scale: 1300, width: 1086, height: 1448, cutout: true, updated_at: '2026-11-22T09:00:00Z' },
        { slot: 'left', content_type: 'image/png', offset_x: 0, offset_y: 0, scale: 1000, updated_at: '2026-11-21T09:00:00Z' },
        { slot: 'front', offset_x: 'left', offset_y: 0, scale: 1000, updated_at: '2026-11-21T09:00:00Z' },
        { slot: 'front', offset_x: 0, offset_y: 0, scale: 1000 },
        'nonsense',
      ],
    };
    expect(parsePhotos(answer)).toEqual([
      { slot: 'front', version: '2026-11-20T09:00:00Z', offsetX: 400, offsetY: -3, scale: 1800, cutout: false, width: 1, height: 1 },
      { slot: 'side', version: '2026-11-21T09:00:00Z', offsetX: 0, offsetY: 0, scale: 1000, cutout: false, width: 1, height: 1 },
      // A cut-out may sit up to half a head from the centre.
      { slot: 'back', version: '2026-11-22T09:00:00Z', offsetX: 500, offsetY: -500, scale: 1300, cutout: true, width: 1086, height: 1448 },
    ]);
    expect(parsePhotos(null)).toEqual([]);
    expect(parsePhotos({ photos: 'x' })).toEqual([]);
  });

  it('puts the version in the picture address so a replaced photo is a new address', () => {
    expect(photoUrl('front', '2026-11-20T09:00:00Z')).toBe('/api/dashboards/v1/gym/profile/photo/front?v=2026-11-20T09%3A00%3A00Z');
  });
});
