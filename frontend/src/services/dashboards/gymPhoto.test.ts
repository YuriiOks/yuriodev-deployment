import { describe, expect, it } from 'vitest';
import { CENTRED, clampPlacement, frameRect, parsePhotos, photoUrl } from './gymPhoto';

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
        { slot: 'back', content_type: 'image/png', offset_x: 0, offset_y: 0, scale: 1000, updated_at: '2026-11-21T09:00:00Z' },
        { slot: 'front', offset_x: 'left', offset_y: 0, scale: 1000, updated_at: '2026-11-21T09:00:00Z' },
        { slot: 'front', offset_x: 0, offset_y: 0, scale: 1000 },
        'nonsense',
      ],
    };
    expect(parsePhotos(answer)).toEqual([
      { slot: 'front', version: '2026-11-20T09:00:00Z', offsetX: 400, offsetY: -3, scale: 1800 },
      { slot: 'side', version: '2026-11-21T09:00:00Z', offsetX: 0, offsetY: 0, scale: 1000 },
    ]);
    expect(parsePhotos(null)).toEqual([]);
    expect(parsePhotos({ photos: 'x' })).toEqual([]);
  });

  it('puts the version in the picture address so a replaced photo is a new address', () => {
    expect(photoUrl('front', '2026-11-20T09:00:00Z')).toBe('/api/dashboards/v1/gym/profile/photo/front?v=2026-11-20T09%3A00%3A00Z');
  });
});
