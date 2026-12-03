import { describe, expect, it } from 'vitest';
import { BODY_W } from './bodyPaths';
import { headBox, HEAD_PATH } from './headPhoto';
import { MAX_EDGE, targetSize } from './photoImage';

describe('the head of the front figure', () => {
  it('has a box that is centred on the figure and about the size of a head', () => {
    const box = headBox();
    expect(box.x + box.width / 2).toBeCloseTo(BODY_W / 2, 5);
    expect(box.width).toBeGreaterThan(28);
    expect(box.width).toBeLessThan(40);
    expect(box.y).toBeLessThan(10);
    expect(box.height).toBeGreaterThan(40);
    expect(box.height).toBeLessThan(55);
    expect(HEAD_PATH.startsWith('M')).toBe(true);
  });

  it('is measured from the numbers of its path', () => {
    expect(headBox('M90 10C95 12 99 20 100 30L90 40Z')).toEqual({ x: 90, y: 10, width: 20, height: 30 });
  });
});

describe('resizing a picture before it is uploaded', () => {
  it('limits the long edge, keeps the ratio and never enlarges', () => {
    expect(targetSize(4000, 3000)).toEqual({ width: MAX_EDGE, height: 576 });
    expect(targetSize(3000, 4000)).toEqual({ width: 576, height: MAX_EDGE });
    expect(targetSize(500, 400)).toEqual({ width: 500, height: 400 });
    expect(targetSize(10000, 1)).toEqual({ width: MAX_EDGE, height: 1 });
  });
});
