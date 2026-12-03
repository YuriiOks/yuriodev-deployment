import { describe, expect, it } from 'vitest';
import { MUSCLES } from '../../../../services/dashboards/gymApi';
import mesh from './bodyMesh.json';
import { ZONE_DEFS, ZONES, zonesOf } from './regions';
import { mirror, shapesOf, ZONE_SPECS, type Cast, type Shape } from './shapes';

/** A stand-in for the body: every ray hits one unit before its origin's target, with the normal facing back along it. */
const cast: Cast = (origin, dir) => ({ point: [origin[0] + dir[0] * 5, origin[1] + dir[1] * 5, origin[2] + dir[2] * 5], normal: [-dir[0], -dir[1], -dir[2]] });
const finite = (shape: Shape): boolean =>
  shape.kind === 'tube' ? shape.points.flat().every(Number.isFinite) : [...shape.centre, ...shape.axes.flat()].every(Number.isFinite);

describe('3D muscle zones', () => {
  it('gives every Gym muscle at least one zone on each side', () => {
    for (const muscle of MUSCLES) {
      const zones = zonesOf(muscle);
      expect(zones.some((zone) => zone.side === 'l'), muscle).toBe(true);
      expect(zones.some((zone) => zone.side === 'r'), muscle).toBe(true);
    }
  });

  it('has unique keys, both sides of each and names in both languages', () => {
    const keys = ZONE_DEFS.map((def) => def.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(ZONES).toHaveLength(keys.length * 2);
    for (const def of ZONE_DEFS) {
      expect(def.en.length).toBeGreaterThan(2);
      expect(def.ru.length).toBeGreaterThan(2);
    }
  });

  it('has a shape for every zone and only for zones', () => {
    expect(Object.keys(ZONE_SPECS).sort()).toEqual(ZONE_DEFS.map((def) => def.key).sort());
    for (const def of ZONE_DEFS) {
      const shapes = shapesOf(def.key, cast);
      expect(shapes.length, def.key).toBeGreaterThan(0);
      expect(shapes.every(finite), def.key).toBe(true);
    }
  });

  it('puts the limb zones on the left (+x) and mirrors every zone exactly to the right', () => {
    // Zones placed on the skin depend on the real mesh, so only the limb (axis) ones are checked for their side here.
    for (const def of ZONE_DEFS.filter((d) => ZONE_SPECS[d.key].every((spec) => spec.k === 'axis'))) {
      for (const shape of shapesOf(def.key, cast).filter((s) => s.kind === 'ellipsoid')) {
        if (shape.kind !== 'ellipsoid') continue;
        expect(shape.centre[0], def.key).toBeGreaterThan(0);
        const right = mirror(shape);
        if (right.kind !== 'ellipsoid') throw new Error('mirror changed the kind');
        expect(right.centre).toEqual([-shape.centre[0], shape.centre[1], shape.centre[2]]);
      }
    }
  });

  it('ships a body mesh of whole triangles', () => {
    const vertices = atob(mesh.pos).length / 2 / 3;
    const indices = atob(mesh.idx).length / 2;
    expect(indices % 3).toBe(0);
    expect(vertices).toBeGreaterThan(10000);
    expect(mesh.heightCm).toBe(186);
  });
});
