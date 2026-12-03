import { describe, expect, it } from 'vitest';
import { MUSCLES } from '../../../services/dashboards/gymApi';
import { layoutLabels } from './bodyLabels';
import { BACK_VIEW, BODY_H, BODY_W, FRONT_VIEW } from './bodyPaths';

const VIEWS = [
  ['front', FRONT_VIEW],
  ['back', BACK_VIEW],
] as const;

const numbers = (d: string): number[] => (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);

describe('the body map outlines', () => {
  it('draws every muscle of the taxonomy in at least one view, and nothing else', () => {
    const drawn = new Set([...FRONT_VIEW.shapes, ...BACK_VIEW.shapes].map((shape) => shape.muscle));
    expect([...drawn].sort()).toEqual([...MUSCLES].sort());
  });

  it('has the muscles that belong to one view only where they are seen', () => {
    const front = new Set(FRONT_VIEW.shapes.map((shape) => shape.muscle));
    const back = new Set(BACK_VIEW.shapes.map((shape) => shape.muscle));
    for (const muscle of ['upper_chest', 'serratus', 'hip_flexors', 'shins'] as const) expect(front.has(muscle) && !back.has(muscle)).toBe(true);
    for (const muscle of ['rotator_cuff', 'upper_back', 'hamstrings', 'glutes', 'lower_back'] as const) expect(back.has(muscle) && !front.has(muscle)).toBe(true);
  });

  it.each(VIEWS)('keeps every path of the %s view closed, finite and inside the box', (_name, view) => {
    expect(view.shapes.length).toBeGreaterThan(30);
    for (const shape of view.shapes) {
      expect(shape.d.startsWith('M')).toBe(true);
      expect(shape.d.endsWith('Z')).toBe(true);
      expect(shape.d).not.toMatch(/NaN|Infinity/);
      const values = numbers(shape.d);
      expect(values.length % 2).toBe(0);
      // The drawn side is the viewer's left half; its x stays in 0..100 (a little overshoot of a curve is allowed), y in the box.
      values.forEach((value, index) => {
        if (index % 2 === 0) expect(value).toBeGreaterThan(-2);
        if (index % 2 === 0) expect(value).toBeLessThan(102);
        if (index % 2 === 1) expect(value).toBeGreaterThan(-2);
        if (index % 2 === 1) expect(value).toBeLessThan(BODY_H + 2);
      });
      if (shape.fibres !== '') {
        expect(shape.fibres).not.toMatch(/NaN|Infinity/);
        expect(shape.fibres.startsWith('M')).toBe(true);
      }
      expect(shape.x).toBeGreaterThan(0);
      expect(shape.x).toBeLessThan(BODY_W / 2 + 2);
      expect(shape.y).toBeGreaterThan(0);
      expect(shape.y).toBeLessThan(BODY_H);
    }
    for (const d of [...view.ground, ...view.parts, ...view.cover, ...view.marks]) expect(d).not.toMatch(/NaN|Infinity/);
  });

  it.each(VIEWS)('has a head and ears in the cover layer of the %s view', (_name, view) => {
    expect(view.cover.length).toBe(2);
    for (const d of view.cover) expect(d.endsWith('Z')).toBe(true);
  });

  it.each(VIEWS)('puts one name per muscle of the %s view in two columns, kept apart and inside the figure height', (_name, view) => {
    const labels = layoutLabels(view);
    expect(new Set(labels.map((label) => label.muscle)).size).toBe(new Set(view.shapes.map((shape) => shape.muscle)).size);
    for (const side of ['left', 'right'] as const) {
      const column = labels.filter((label) => label.side === side).sort((a, b) => a.ly - b.ly);
      for (let i = 1; i < column.length; i += 1) expect(column[i].ly - column[i - 1].ly).toBeGreaterThanOrEqual(14.9);
      for (const label of column) {
        expect(label.ly).toBeGreaterThanOrEqual(0);
        expect(label.ly).toBeLessThanOrEqual(BODY_H);
      }
    }
    // A name on the right points at the mirrored side of the figure.
    for (const label of labels) expect(label.side === 'left' ? label.ax <= 100 : label.ax >= 100).toBe(true);
  });
});
