/*
 * The shapes of the 3D muscle zones, as plain numbers (no three.js here, so it is testable and stays out of the main bundle
 * only through the lazy viewer that imports it).
 *
 * Units are the body mesh's (bodyMesh.json): the figure is 16.66 units tall, drawn as 186 cm, so 1 unit is about 11.2 cm.
 * +x is the body's LEFT, +y up, +z forward. Every zone is written for the left side and mirrored for the right.
 * A muscle is an ellipsoid (a centre and three scaled axes) or a tube (points and a radius). Flat muscles of the trunk are
 * placed on the skin itself: a ray is cast at the body and the ellipsoid lies just under the point it hits, along the skin.
 * Limb muscles are placed along the bone's line (shoulder to elbow and so on) with offsets to the front, back and sides.
 * The forms are schematic: they show where a muscle is and roughly its size, not its exact outline.
 */
export type Vec3 = readonly [number, number, number];
type Mat3 = readonly [Vec3, Vec3, Vec3]; // three columns: the ellipsoid's scaled axes

export interface Ellipsoid {
  readonly kind: 'ellipsoid';
  readonly centre: Vec3;
  readonly axes: Mat3;
  /** A limb muscle: its second axis is the long one, and it keeps its full width nearly to its ends. */
  readonly limb?: boolean;
}
export interface Tube {
  readonly kind: 'tube';
  readonly points: readonly Vec3[];
  readonly radius: number;
}
export type Shape = Ellipsoid | Tube;

/** Casts a ray from `origin` along the unit vector `dir` at the body; the first hit and the skin's outward normal there. */
export type Cast = (origin: Vec3, dir: Vec3) => { point: Vec3; normal: Vec3 } | null;

const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const length = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
const unit = (a: Vec3): Vec3 => mul(a, 1 / (length(a) || 1));
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => add(a, mul(sub(b, a), t));

/** A limb segment: `at(t, front, inward)` is the point a share `t` along it, moved forward and toward the body's midline. */
function segment(a: Vec3, b: Vec3) {
  const y = unit(sub(b, a));
  const front = unit(sub([0, 0, 1], mul(y, y[2])));
  const inward = unit(cross(y, front));
  return (t: number, f = 0, i = 0): Vec3 => add(add(lerp(a, b, t), mul(front, f)), mul(inward, i));
}

/* Landmarks of the left side (shoulders already widened in the mesh). */
const SHOULDER: Vec3 = [2.0, 4.82, 0.15];
const ELBOW: Vec3 = [3.5, 3.3, 0.38];
const WRIST: Vec3 = [4.52, 2.24, 1.88];
const HIP: Vec3 = [0.85, -0.3, 0.35];
const KNEE: Vec3 = [1.6, -4.1, 0.15];
const ANKLE: Vec3 = [2.13, -7.45, 0.0];
const arm = segment(SHOULDER, ELBOW);
const fore = segment(ELBOW, WRIST);
const thigh = segment(HIP, KNEE);
const shin = segment(KNEE, ANKLE);

type Spec =
  | { readonly k: 'axis'; readonly a: Vec3; readonly b: Vec3; readonly rx: number; readonly rz: number }
  | { readonly k: 'skin'; readonly origin: Vec3; readonly dir: Vec3; readonly r: Vec3; readonly spin: number; readonly depth: number }
  | { readonly k: 'tube'; readonly points: readonly Vec3[]; readonly radius: number };

/** An ellipsoid from `a` to `b` with the given thickness across. */
const axis = (a: Vec3, b: Vec3, rx: number, rz = rx): Spec => ({ k: 'axis', a, b, rx, rz });
/** An ellipsoid lying on the skin where a ray hits it: r = [across, along the body, thickness]; spin in degrees. */
const skin = (origin: Vec3, dir: Vec3, r: Vec3, spin = 0, depth = 0): Spec => ({ k: 'skin', origin, dir: unit(dir), r, spin, depth });
const front = (x: number, y: number, r: Vec3, spin = 0, depth = 0): Spec => skin([x, y, 6], [0, 0, -1], r, spin, depth);
const back = (x: number, y: number, r: Vec3, spin = 0, depth = 0): Spec => skin([x, y, -6], [0, 0, 1], r, spin, depth);
/** A skin ellipsoid aimed at `target` from `dist` units away along `dir`. */
const aim = (target: Vec3, dir: Vec3, r: Vec3, spin = 0, dist = 1.6): Spec => skin(sub(target, mul(unit(dir), dist)), dir, r, spin, 0);
const tube = (points: readonly Vec3[], radius: number): Spec => ({ k: 'tube', points, radius });

/** Every zone's shapes (left side), keyed like ZONE_DEFS. */
export const ZONE_SPECS: Readonly<Record<string, readonly Spec[]>> = {
  traps_upper: [back(0.55, 5.3, [0.42, 0.3, 0.08], 30), tube([[0.2, 6.15, 0.05], [0.55, 5.75, 0.0], [1.2, 5.38, 0.0]], 0.09)],
  traps_mid: [back(0.5, 4.62, [0.42, 0.22, 0.07])],
  traps_lower: [back(0.3, 3.95, [0.2, 0.45, 0.06], -25)],
  rhomboids: [back(0.42, 4.42, [0.2, 0.3, 0.05], -30, 0.07)],
  infraspinatus: [back(0.98, 4.27, [0.3, 0.25, 0.06], 15)],
  teres_major: [back(1.28, 4.0, [0.26, 0.11, 0.06], -30)],
  lats: [back(0.85, 3.25, [0.42, 0.82, 0.08], -28)],
  erectors_lumbar: [back(0.2, 1.9, [0.12, 0.85, 0.12])],
  erectors_thoracic: [back(0.2, 3.45, [0.1, 0.8, 0.08])],
  delt_front: [axis(add(SHOULDER, [-0.12, 0.22, 0.2]), arm(0.38, 0.12, -0.04), 0.14, 0.12)],
  delt_side: [axis(add(SHOULDER, [0.02, 0.3, 0.0]), arm(0.42, 0, -0.15), 0.16, 0.15)],
  delt_rear: [axis(add(SHOULDER, [-0.12, 0.22, -0.2]), arm(0.38, -0.12, -0.04), 0.14, 0.12)],
  pec_clavicular: [front(0.72, 4.8, [0.38, 0.15, 0.08], 8)],
  pec_sternal: [front(0.6, 4.38, [0.5, 0.26, 0.1], 15)],
  pec_abdominal: [front(0.55, 3.96, [0.4, 0.14, 0.07], 20)],
  biceps_long: [axis(arm(0.2, 0.14, -0.05), arm(0.88, 0.16, 0), 0.1, 0.12)],
  biceps_short: [axis(arm(0.22, 0.15, 0.08), arm(0.88, 0.15, 0.04), 0.1, 0.11)],
  brachialis: [axis(arm(0.55, 0.06, 0.02), arm(0.98, 0.07, 0.02), 0.13, 0.1)],
  triceps_long: [axis(arm(0.1, -0.14, 0.1), arm(0.9, -0.15, 0.04), 0.11, 0.12)],
  triceps_lateral: [axis(arm(0.15, -0.12, -0.1), arm(0.8, -0.16, -0.06), 0.11, 0.11)],
  triceps_medial: [axis(arm(0.5, -0.08, 0.1), arm(0.98, -0.12, 0.05), 0.1, 0.09)],
  brachioradialis: [axis(arm(0.72, 0.05, -0.15), fore(0.62, 0.05, -0.12), 0.09, 0.09)],
  forearm_flexors: [axis(fore(0.05, -0.02, 0.12), fore(0.78, -0.02, 0.07), 0.13, 0.11)],
  forearm_extensors: [axis(fore(0.08, 0.08, -0.1), fore(0.8, 0.06, -0.06), 0.11, 0.1)],
  abs_1: [front(0.25, 3.05, [0.19, 0.26, 0.08])],
  abs_2: [front(0.25, 2.47, [0.2, 0.26, 0.08])],
  abs_3: [front(0.25, 1.88, [0.2, 0.26, 0.08])],
  abs_4: [front(0.23, 1.08, [0.18, 0.44, 0.08])],
  obliques: [aim([0.92, 2.2, 0.72], [-0.75, 0, -0.66], [0.4, 0.58, 0.08], 15, 2.2)],
  glute_max: [back(0.62, 0.15, [0.5, 0.55, 0.16], 28)],
  glute_med: [aim([1.15, 0.78, 0.05], [-1, 0, 0.3], [0.34, 0.3, 0.1], 0, 1.4)],
  tfl: [aim([1.25, 0.35, 0.5], [-0.8, 0, -0.6], [0.14, 0.3, 0.07], 0, 1.3)],
  rectus_femoris: [axis(thigh(0.1, 0.5, -0.02), thigh(0.88, 0.48, 0), 0.17, 0.16)],
  vastus_lateralis: [axis(thigh(0.15, 0.12, -0.4), thigh(0.9, 0.22, -0.3), 0.2, 0.2)],
  vastus_medialis: [axis(thigh(0.55, 0.3, 0.3), thigh(0.95, 0.34, 0.22), 0.17, 0.16)],
  adductor_longus: [axis(thigh(0.03, 0.15, 0.3), thigh(0.45, 0.1, 0.28), 0.14, 0.12)],
  adductor_magnus: [axis(thigh(0.05, -0.1, 0.3), thigh(0.75, -0.12, 0.24), 0.16, 0.2)],
  gracilis: [axis(thigh(0.05, -0.02, 0.42), thigh(1.0, -0.1, 0.3), 0.06)],
  biceps_femoris: [axis(thigh(0.12, -0.3, -0.12), thigh(0.92, -0.28, -0.22), 0.14)],
  semitendinosus: [axis(thigh(0.12, -0.32, 0.12), thigh(0.92, -0.3, 0.2), 0.11, 0.12)],
  semimembranosus: [axis(thigh(0.35, -0.25, 0.2), thigh(0.95, -0.25, 0.24), 0.12)],
  gastroc_medial: [axis(shin(0.04, -0.24, 0.1), shin(0.52, -0.3, 0.06), 0.13, 0.17)],
  gastroc_lateral: [axis(shin(0.04, -0.24, -0.1), shin(0.45, -0.29, -0.08), 0.12, 0.15)],
  soleus: [axis(shin(0.3, -0.17, 0), shin(0.82, -0.18, 0), 0.2, 0.11)],
  sternocleidomastoid: [tube([[0.5, 6.8, 0.15], [0.34, 6.1, 0.48], [0.12, 5.12, 0.94]], 0.07)],
  serratus: [aim([1.1, 3.8, 0.6], [-1, 0, -0.25], [0.36, 0.32, 0.06], -12, 1.5)],
  sartorius: [tube([[0.98, 0.85, 0.74], thigh(0.3, 0.46, 0), thigh(0.7, 0.18, 0.32), [1.33, -4.28, 0.02]], 0.055)],
  tibialis_anterior: [axis(shin(0.08, 0.16, -0.12), shin(0.8, 0.13, -0.07), 0.09)],
  peroneus: [axis(shin(0.08, -0.04, -0.21), shin(0.75, -0.03, -0.18), 0.07)],
};

function resolve(spec: Spec, cast: Cast): Shape | null {
  if (spec.k === 'tube') return { kind: 'tube', points: spec.points, radius: spec.radius };
  if (spec.k === 'axis') {
    const d = sub(spec.b, spec.a);
    const y = unit(d);
    let x = cross(y, [0, 0, 1]);
    x = length(x) < 1e-3 ? [1, 0, 0] : unit(x);
    const z = cross(x, y);
    return { kind: 'ellipsoid', centre: lerp(spec.a, spec.b, 0.5), axes: [mul(x, spec.rx), mul(y, length(d) / 2), mul(z, spec.rz)], limb: true };
  }
  const hit = cast(spec.origin, spec.dir);
  if (!hit) return null;
  const n = hit.normal;
  const [rx, ry, rz] = spec.r;
  let up = sub([0, 1, 0], mul(n, n[1]));
  up = length(up) < 1e-3 ? [1, 0, 0] : unit(up);
  const across = cross(up, n);
  const s = (spec.spin * Math.PI) / 180;
  const x = add(mul(across, Math.cos(s)), mul(up, Math.sin(s)));
  const y = add(mul(across, -Math.sin(s)), mul(up, Math.cos(s)));
  return { kind: 'ellipsoid', centre: sub(hit.point, mul(n, rz * 0.85 + spec.depth)), axes: [mul(x, rx), mul(y, ry), mul(n, rz)] };
}

/** The same shape on the right side: x negated (the first axis flipped too, so the frame stays right-handed). */
export function mirror(shape: Shape): Shape {
  const m = (v: Vec3): Vec3 => [-v[0], v[1], v[2]];
  if (shape.kind === 'tube') return { ...shape, points: shape.points.map(m) };
  const [a, b, c] = shape.axes;
  return { ...shape, centre: m(shape.centre), axes: [[a[0], -a[1], -a[2]], m(b), m(c)] };
}

/** The shapes of a zone key on the left side; the skin ones need `cast` (a zone whose rays all miss has none). */
export const shapesOf = (key: string, cast: Cast): Shape[] =>
  (ZONE_SPECS[key] ?? []).map((spec) => resolve(spec, cast)).filter((shape): shape is Shape => shape !== null);
