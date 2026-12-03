import { describe, expect, it } from 'vitest';
import { fitDistance, isClick, localOf, ndcOf, worldPerPixel } from './pointer';

describe('ndcOf', () => {
  it('is 0,0 at the centre of the canvas wherever the canvas sits on the page', () => {
    expect(ndcOf(150, 250, { left: 100, top: 200, width: 100, height: 100 })).toEqual({ x: 0, y: 0 });
    expect(ndcOf(1050, 640, { left: 1000, top: 590, width: 100, height: 100 })).toEqual({ x: 0, y: 0 });
  });

  it('puts the corners at -1 and 1, with y up', () => {
    const box = { left: 40, top: 60, width: 200, height: 100 };
    expect(ndcOf(40, 60, box)).toEqual({ x: -1, y: 1 });
    expect(ndcOf(240, 160, box)).toEqual({ x: 1, y: -1 });
  });

  it('works in CSS pixels, so the device pixel ratio plays no part (the same box and point give the same answer)', () => {
    const box = { left: 10, top: 10, width: 300, height: 400 };
    expect(ndcOf(160, 210, box)).toEqual(ndcOf(160, 210, { ...box }));
    expect(ndcOf(160, 210, box)).toEqual({ x: 0, y: 0 });
  });

  it('gives null for an empty box', () => {
    expect(ndcOf(5, 5, { left: 0, top: 0, width: 0, height: 10 })).toBeNull();
    expect(ndcOf(5, 5, { left: 0, top: 0, width: 10, height: 0 })).toBeNull();
  });
});

describe('localOf', () => {
  it('is relative to the box, for placing the tip', () => {
    expect(localOf(130, 275, { left: 100, top: 200, width: 400, height: 500 })).toEqual({ x: 30, y: 75 });
  });
});

describe('isClick', () => {
  it('tells a click from a drag by the slop', () => {
    expect(isClick(10, 10, 12, 12, 6)).toBe(true);
    expect(isClick(10, 10, 30, 10, 6)).toBe(false);
  });
});

describe('fitDistance', () => {
  it('fits the height on a tall view and the width on a wide one', () => {
    const tall = fitDistance(30, 0.4, 1.8, 0.8, 1);
    const wide = fitDistance(30, 2, 1.8, 0.8, 1);
    const half = Math.tan((30 * Math.PI) / 360);
    expect(wide).toBeCloseTo(0.9 / half, 6);
    expect(tall).toBeCloseTo(0.4 / (half * 0.4), 6);
    expect(tall).toBeGreaterThan(wide);
  });

  it('grows with the padding', () => {
    expect(fitDistance(30, 1, 1.8, 0.8, 1.2)).toBeCloseTo(fitDistance(30, 1, 1.8, 0.8, 1) * 1.2, 6);
  });
});

describe('worldPerPixel', () => {
  it('is the visible height over the pixels, so an outline of n pixels stays n pixels', () => {
    const half = Math.tan((30 * Math.PI) / 360);
    expect(worldPerPixel(30, 3, 600)).toBeCloseTo((2 * 3 * half) / 600, 9);
    expect(worldPerPixel(30, 6, 600)).toBeCloseTo(worldPerPixel(30, 3, 600) * 2, 9);
  });
});
