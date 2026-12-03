import { afterEach, describe, expect, it, vi } from 'vitest';
import { fadeColor, levelColor, muscleLook, parseCssColor, PALETTE_SOURCES, readBodyPalette, type BodyPalette, type Rgb } from './bodyColors';

const rgb = (n: number): Rgb => [n, n, n];
const palette: BodyPalette = {
  none: rgb(10),
  heat: [rgb(21), rgb(22), rgb(23), rgb(24), rgb(25)],
  rec: [rgb(31), rgb(32), rgb(33), rgb(34), rgb(35)],
  accent: [200, 0, 0],
  ink: [255, 255, 255],
  neutral: rgb(60),
  bone: rgb(90),
};

describe('parseCssColor', () => {
  it('reads what getComputedStyle gives', () => {
    expect(parseCssColor('rgb(0, 212, 255)')).toEqual([0, 212, 255]);
    expect(parseCssColor('rgb(0 212 255 / 50%)')).toEqual([0, 212, 255]);
    expect(parseCssColor('rgba(10, 20, 30, 0.4)')).toEqual([10, 20, 30]);
    expect(parseCssColor('#0af')).toEqual([0, 170, 255]);
    expect(parseCssColor('#26314B')).toEqual([0x26, 0x31, 0x4b]);
  });

  it('reads a resolved color-mix, which serialises as color(srgb ...)', () => {
    const [r, g, b] = parseCssColor('color(srgb 0.5 0.25 1)') as Rgb;
    expect([r, g, b].map((n) => Math.round(n))).toEqual([128, 64, 255]);
    expect(parseCssColor('color(srgb 0 0 0 / 0.5)')).toEqual([0, 0, 0]);
  });

  it('gives null for what it cannot read', () => {
    expect(parseCssColor('')).toBeNull();
    expect(parseCssColor('var(--x)')).toBeNull();
    expect(parseCssColor('oklab(0.5 0.1 0.1)')).toBeNull();
    expect(parseCssColor('rgb(1 2)')).toBeNull();
  });
});

describe('levelColor', () => {
  it('uses the load scale in load mode and the recovery scale in recovery mode, level 1 to 5', () => {
    expect(levelColor(palette, 'load', 1)).toEqual(rgb(21));
    expect(levelColor(palette, 'load', 5)).toEqual(rgb(25));
    expect(levelColor(palette, 'recovery', 1)).toEqual(rgb(31));
    expect(levelColor(palette, 'recovery', 5)).toEqual(rgb(35));
  });

  it('shows level 0, and any level below 1, as untrained', () => {
    expect(levelColor(palette, 'load', 0)).toEqual(rgb(10));
    expect(levelColor(palette, 'recovery', 0)).toEqual(rgb(10));
  });

  it('never runs past the scale', () => {
    expect(levelColor(palette, 'load', 9)).toEqual(rgb(25));
  });
});

describe('muscleLook', () => {
  const idle = { selected: false, hovered: false };

  it('has no glow at rest', () => {
    expect(muscleLook(palette, 'load', 3, idle)).toEqual({ color: rgb(23), emissive: [0, 0, 0], glow: 0 });
  });

  it('glows in the text colour on hover and in the accent when selected, the accent winning', () => {
    expect(muscleLook(palette, 'load', 3, { selected: false, hovered: true })).toMatchObject({ emissive: palette.ink });
    const selected = muscleLook(palette, 'load', 3, { selected: true, hovered: false });
    expect(selected.emissive).toEqual(palette.accent);
    expect(selected.glow).toBeGreaterThan(0.3);
    expect(muscleLook(palette, 'load', 3, { selected: true, hovered: true }).emissive).toEqual(palette.accent);
  });

  it('keeps an untrained muscle neutral even while selected (the glow, not the colour, marks it)', () => {
    expect(muscleLook(palette, 'load', 0, { selected: true, hovered: false }).color).toEqual(palette.none);
  });
});

describe('readBodyPalette', () => {
  afterEach(() => vi.restoreAllMocks());

  const resolved: Record<string, string> = {
    [PALETTE_SOURCES.none]: 'rgb(10, 10, 10)',
    [PALETTE_SOURCES.accent]: 'rgb(0, 200, 255)',
    [PALETTE_SOURCES.ink]: 'rgb(250, 250, 250)',
    [PALETTE_SOURCES.neutral]: 'color(srgb 0.2 0.2 0.2)',
    [PALETTE_SOURCES.bone]: 'rgb(90, 90, 90)',
    ...Object.fromEntries(PALETTE_SOURCES.heat.map((css, i) => [css, `rgb(${i + 1}, 0, 0)`])),
    ...Object.fromEntries(PALETTE_SOURCES.rec.map((css, i) => [css, `rgb(0, ${i + 1}, 0)`])),
  };

  function stubComputed(table: Record<string, string>): void {
    vi.spyOn(window, 'getComputedStyle').mockImplementation(((element: Element) => ({ color: table[(element as HTMLElement).style.color] ?? '' })) as typeof window.getComputedStyle);
  }

  it('reads every entry through a probe on the given element and removes the probe', () => {
    stubComputed(resolved);
    const root = document.createElement('div');
    const read = readBodyPalette(root);
    expect(read?.none).toEqual([10, 10, 10]);
    expect(read?.heat.map((c) => c[0])).toEqual([1, 2, 3, 4, 5]);
    expect(read?.rec.map((c) => c[1])).toEqual([1, 2, 3, 4, 5]);
    expect(read?.accent).toEqual([0, 200, 255]);
    expect(read?.neutral.map(Math.round)).toEqual([51, 51, 51]);
    expect(root.childElementCount).toBe(0);
  });

  it('gives null when one token cannot be read, so the caller keeps its last palette', () => {
    stubComputed({ ...resolved, [PALETTE_SOURCES.accent]: '' });
    expect(readBodyPalette(document.createElement('div'))).toBeNull();
  });
});

describe('fadeColor', () => {
  it('keeps the colour at 0, gives the other at 1 and mixes between', () => {
    expect(fadeColor([0, 100, 200], [100, 0, 0], 0)).toEqual([0, 100, 200]);
    expect(fadeColor([0, 100, 200], [100, 0, 0], 1)).toEqual([100, 0, 0]);
    expect(fadeColor([0, 100, 200], [100, 0, 0], 0.5)).toEqual([50, 50, 100]);
  });

  it('clamps the amount', () => {
    expect(fadeColor([10, 10, 10], [20, 20, 20], 3)).toEqual([20, 20, 20]);
    expect(fadeColor([10, 10, 10], [20, 20, 20], -1)).toEqual([10, 10, 10]);
  });
});
