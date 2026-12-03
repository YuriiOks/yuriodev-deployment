import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { useDashboardLang } from '../../../context/useDashboardLang';
import type { MuscleId } from '../../../services/dashboards/gymApi';
import type { HeatLevel, HeatMode } from '../../../services/dashboards/gymModel';
import mesh from './anatomy/bodyMesh.json';
import { ZONE_DEFS, ZONES, type Zone } from './anatomy/regions';
import { shapesOf, type Cast, type Shape, type Vec3 } from './anatomy/shapes';
import bodyStyles from './Body.module.css';
import styles from './GymBody3D.module.css';

export interface GymBody3DProps {
  readonly levels: Readonly<Record<MuscleId, HeatLevel>>;
  readonly mode: HeatMode;
  readonly selected: MuscleId | null;
  readonly hovered: MuscleId | null;
  readonly onHover: (muscle: MuscleId | null) => void;
  readonly onSelect: (muscle: MuscleId) => void;
  readonly tip: (muscle: MuscleId) => string;
}

const LEVELS = [0, 1, 2, 3, 4, 5] as const;
const TARGET = new THREE.Vector3(0, 0.3, 0.4);

/** The body mesh from its JSON: Int16 positions (scaled) and Uint16 triangle indices, both base64. */
function bodyGeometry(): THREE.BufferGeometry {
  const bytes = (b64: string): ArrayBuffer => {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    return out.buffer;
  };
  const q = new Int16Array(bytes(mesh.pos));
  const pos = new Float32Array(q.length);
  for (let i = 0; i < q.length; i += 1) pos[i] = q[i] * mesh.scale;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(bytes(mesh.idx)), 1));
  geometry.computeVertexNormals();
  return geometry;
}

/** A computed CSS colour ("rgb(…)", "rgba(…)" or "color(srgb …)", which color-mix gives) as a three.js colour. */
function cssColour(value: string): THREE.Color {
  const nums = (value.match(/-?[\d.]+/g) ?? []).map(Number);
  if (value.startsWith('color(')) return new THREE.Color().setRGB(nums[0] ?? 0, nums[1] ?? 0, nums[2] ?? 0, THREE.SRGBColorSpace);
  return new THREE.Color().setRGB((nums[0] ?? 0) / 255, (nums[1] ?? 0) / 255, (nums[2] ?? 0) / 255, THREE.SRGBColorSpace);
}

/** How far (body units, about 11 cm each) a muscle's form reaches out to claim the skin over it. */
const REACH = 0.4;
/** How much the skin is raised over a muscle's middle, for relief. */
const BULGE = 0.05;
/** Where two zones meet within this share of each other's distance, the skin is the groove between them. */
const GROOVE = 0.9;
const TEXELS = 4;

/**
 * The left-side forms of every zone key as a float texture the shader reads (four texels a form), and the same test on
 * the CPU for picking and relief. An ellipsoid is kept as its inverse (grown by REACH) and centre, so its measure is the
 * length of `inverse * (p - centre)`: below 1 the form reaches the point. A tube is cut into capsules, measured as the
 * distance to the segment over its radius (grown by REACH). The right side is the same forms with x mirrored.
 */
function packForms(left: readonly (readonly Shape[])[]) {
  const rows: number[][] = [];
  left.forEach((shapes, key) => {
    for (const shape of shapes) {
      if (shape.kind === 'ellipsoid') {
        const cols = shape.axes.map((a) => {
          const v = new THREE.Vector3(...a);
          return v.setLength(v.length() + REACH);
        });
        const e = new THREE.Matrix3().set(cols[0].x, cols[1].x, cols[2].x, cols[0].y, cols[1].y, cols[2].y, cols[0].z, cols[1].z, cols[2].z).invert().elements;
        // Matrix3.elements is column-major: row r is elements[r], [r + 3], [r + 6].
        rows.push([e[0], e[3], e[6], 0, e[1], e[4], e[7], key, e[2], e[5], e[8], shape.limb ? 1 : 0, ...shape.centre, 0]);
      } else {
        for (let i = 1; i < shape.points.length; i += 1) rows.push([...shape.points[i - 1], 1, ...shape.points[i], key, shape.radius + REACH, 0, 0, 0, 0, 0, 0, 0]);
      }
    }
  });
  const data = new Float32Array(rows.flat());
  const texture = new THREE.DataTexture(data, rows.length * TEXELS, 1, THREE.RGBAFormat, THREE.FloatType);
  texture.needsUpdate = true;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const q = new THREE.Vector3();
  const line = new THREE.Line3(a, b);
  /** The nearest key at a point of the left side, its measure and the nearest other key's measure. */
  const nearest = (p: THREE.Vector3): { key: number; d1: number; d2: number } => {
    let key = -1;
    let d1 = 1e9;
    let d2 = 1e9;
    for (const r of rows) {
      let d: number;
      if (r[3] === 1) {
        a.set(r[0], r[1], r[2]);
        b.set(r[4], r[5], r[6]);
        d = line.closestPointToPoint(p, true, q).distanceTo(p) / r[8];
      } else {
        const x = p.x - r[12];
        const y = p.y - r[13];
        const z = p.z - r[14];
        d = measure(r[0] * x + r[1] * y + r[2] * z, r[4] * x + r[5] * y + r[6] * z, r[8] * x + r[9] * y + r[10] * z, r[11] === 1);
      }
      const k = r[7];
      if (d < d1) {
        if (k !== key) d2 = d1;
        d1 = d;
        key = k;
      } else if (k !== key && d < d2) d2 = d;
    }
    return { key, d1, d2 };
  };
  return { texture, count: rows.length, nearest };
}

/** A form's measure from the point in its own frame: an ellipsoid's length, or for a limb muscle a rounder-ended cylinder (a 4-norm along its length), so a limb is covered evenly to the joints. */
function measure(across: number, along: number, depth: number, limb: boolean): number {
  if (!limb) return Math.hypot(across, along, depth);
  const r = across * across + depth * depth;
  return Math.sqrt(Math.sqrt(r * r + along ** 4));
}

const VERTEX_HEAD = 'varying vec3 vBody;\n';
const FRAGMENT_HEAD = `
uniform highp sampler2D uForms;
uniform highp sampler2D uZones;
uniform int uCount;
uniform vec3 uBare;
uniform vec3 uGroove;
varying vec3 vBody;
vec3 zoneGlow;
vec3 zoneColour() {
  vec3 p = vec3(abs(vBody.x), vBody.yz);
  int side = vBody.x >= 0.0 ? 0 : 1;
  float d1 = 1e9;
  float d2 = 1e9;
  int key = -1;
  for (int i = 0; i < uCount; i++) {
    vec4 t0 = texelFetch(uForms, ivec2(i * ${TEXELS}, 0), 0);
    vec4 t1 = texelFetch(uForms, ivec2(i * ${TEXELS} + 1, 0), 0);
    vec4 t2 = texelFetch(uForms, ivec2(i * ${TEXELS} + 2, 0), 0);
    float d;
    if (t0.w > 0.5) {
      vec3 ab = t1.xyz - t0.xyz;
      float h = clamp(dot(p - t0.xyz, ab) / dot(ab, ab), 0.0, 1.0);
      d = length(p - t0.xyz - ab * h) / t2.x;
    } else {
      vec3 q = p - texelFetch(uForms, ivec2(i * ${TEXELS} + 3, 0), 0).xyz;
      vec3 u = vec3(dot(t0.xyz, q), dot(t1.xyz, q), dot(t2.xyz, q));
      if (t2.w > 0.5) {
        float across = dot(u.xz, u.xz);
        d = sqrt(sqrt(across * across + u.y * u.y * u.y * u.y));
      } else {
        d = length(u);
      }
    }
    int k = int(t1.w + 0.5);
    if (d < d1) {
      if (k != key) d2 = d1;
      d1 = d;
      key = k;
    } else if (k != key && d < d2) {
      d2 = d;
    }
  }
  zoneGlow = vec3(0.0);
  if (key < 0 || d1 >= 1.0) return uBare;
  ivec2 at = ivec2(key * 2 + side, 0);
  vec3 base = texelFetch(uZones, at, 0).rgb;
  // The groove: where the nearest other zone is almost as near, and a thin rim where the muscle ends.
  float r = d1 / d2;
  float w = fwidth(r) + 0.002;
  float inside = 1.0 - smoothstep(${GROOVE} - w, ${GROOVE} + w, r);
  float e = fwidth(d1) + 0.002;
  inside *= 1.0 - smoothstep(0.93 - e, 0.93 + e, d1);
  zoneGlow = texelFetch(uZones, at + ivec2(0, 1), 0).rgb * inside;
  return mix(uGroove, base, inside);
}
`;

interface Scene {
  readonly render: () => void;
  readonly frame: (view: 'front' | 'back') => void;
  readonly paint: (colour: (zone: Zone) => { base: THREE.Color; glow: THREE.Color; glowAmount: number }) => void;
  readonly pick: (x: number, y: number) => Zone | null;
  readonly dispose: () => void;
}

function buildScene(canvas: HTMLCanvasElement, skinColour: THREE.Color, grooveColour: THREE.Color): Scene {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false;
  controls.minDistance = 6;
  controls.maxDistance = 60;
  controls.target.copy(TARGET);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.7));
  const key = new THREE.DirectionalLight(0xffffff, 1.5);
  key.position.set(6, 10, 14);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xffffff, 0.8);
  rim.position.set(-8, 4, -12);
  scene.add(rim);

  const body = bodyGeometry();
  const caster = new THREE.Mesh(body, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const ray = new THREE.Raycaster();
  const cast: Cast = (origin, dir) => {
    ray.set(new THREE.Vector3(...origin), new THREE.Vector3(...dir));
    const hit = ray.intersectObject(caster, false)[0];
    if (!hit?.face) return null;
    const n = hit.face.normal.clone();
    if (n.dot(ray.ray.direction) > 0) n.negate();
    return { point: hit.point.toArray() as unknown as Vec3, normal: n.toArray() as unknown as Vec3 };
  };
  const forms = packForms(ZONE_DEFS.map((def) => shapesOf(def.key, cast)));
  (caster.material as THREE.Material).dispose();

  // Relief: the skin over a muscle is raised a little, most over its middle.
  const position = body.getAttribute('position') as THREE.BufferAttribute;
  const normal = body.getAttribute('normal') as THREE.BufferAttribute;
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i < position.count; i += 1) {
    p.fromBufferAttribute(position, i);
    const near = forms.nearest(new THREE.Vector3(Math.abs(p.x), p.y, p.z));
    if (near.d1 >= 1) continue;
    n.fromBufferAttribute(normal, i).multiplyScalar(BULGE * (1 - near.d1));
    position.setXYZ(i, p.x + n.x, p.y + n.y, p.z + n.z);
  }
  body.computeVertexNormals();

  // Row 0: each zone's colour, row 1: its glow (colour times amount), at key * 2 + side.
  const zoneData = new Float32Array(ZONES.length * 2 * 4);
  const zones = new THREE.DataTexture(zoneData, ZONES.length, 2, THREE.RGBAFormat, THREE.FloatType);
  const material = new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0.02 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uForms = { value: forms.texture };
    shader.uniforms.uZones = { value: zones };
    shader.uniforms.uCount = { value: forms.count };
    shader.uniforms.uBare = { value: skinColour };
    shader.uniforms.uGroove = { value: grooveColour };
    shader.vertexShader = VERTEX_HEAD + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvBody = position;');
    shader.fragmentShader = (FRAGMENT_HEAD + shader.fragmentShader)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = zoneColour();')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += zoneGlow;');
  };
  const figure = new THREE.Mesh(body, material);
  scene.add(figure);

  const render = () => renderer.render(scene, camera);
  const resize = () => {
    const { clientWidth: w, clientHeight: h } = canvas.parentElement ?? canvas;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    render();
  };
  const frame = (view: 'front' | 'back') => {
    const half = Math.tan(((camera.fov / 2) * Math.PI) / 180);
    const dist = Math.max(9.6 / half, 5.6 / (half * Math.max(0.3, camera.aspect)));
    camera.position.set(TARGET.x + (view === 'front' ? 0.12 : -0.12) * dist, TARGET.y + 1, TARGET.z + (view === 'front' ? dist : -dist));
    controls.target.copy(TARGET);
    controls.update();
    render();
  };
  controls.addEventListener('change', render);
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => resize());
  observer?.observe(canvas.parentElement ?? canvas);
  resize();
  frame('front');

  return {
    render,
    frame,
    paint: (colour) => {
      ZONES.forEach((zone, i) => {
        const { base, glow, glowAmount } = colour(zone);
        zoneData.set([base.r, base.g, base.b, 1], i * 4);
        zoneData.set([glow.r * glowAmount, glow.g * glowAmount, glow.b * glowAmount, 1], (ZONES.length + i) * 4);
      });
      zones.needsUpdate = true;
      render();
    },
    pick: (x, y) => {
      const rect = canvas.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1), camera);
      const hit = ray.intersectObject(figure, false)[0];
      if (!hit) return null;
      const near = forms.nearest(new THREE.Vector3(Math.abs(hit.point.x), hit.point.y, hit.point.z));
      return near.d1 < 1 ? (ZONES[near.key * 2 + (hit.point.x >= 0 ? 0 : 1)] ?? null) : null;
    },
    dispose: () => {
      observer?.disconnect();
      controls.dispose();
      body.dispose();
      material.dispose();
      forms.texture.dispose();
      zones.dispose();
      renderer.dispose();
    },
  };
}

/**
 * The rotating 3D muscle map: a solid 186 cm male figure whose skin is painted by the muscle zone under it, coloured like the 2D map
 * (the same levels, read from the legend's own swatch colours so themes and spaces follow). Lazy-loaded with three.js.
 * Like the 2D figures it is `aria-hidden`: the keyboard and screen readers use the list beside it.
 */
const GymBody3D: React.FC<GymBody3DProps> = ({ levels, mode, selected, hovered, onHover, onSelect, tip }) => {
  const { t, lang } = useDashboardLang();
  const m = t.gym.map;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const probesRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<Scene | null>(null);
  const [failed, setFailed] = useState(false);
  const [theme, setTheme] = useState(0);
  const [pointed, setPointed] = useState<{ zone: Zone; x: number; y: number; edge: 'start' | 'middle' | 'end' } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const probes = probesRef.current;
    if (!canvas || !probes) return undefined;
    try {
      const colour = (probe: string) => cssColour(getComputedStyle(probes.querySelector(`[data-probe="${probe}"]`) ?? probes).color);
      sceneRef.current = buildScene(canvas, colour('skin'), colour('groove'));
    } catch {
      setFailed(true);
      return undefined;
    }
    // Theme and space live on ancestors: repaint when either changes.
    const watch = new MutationObserver(() => setTheme((n) => n + 1));
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    const space = canvas.closest('[data-space]');
    if (space) watch.observe(space, { attributes: true, attributeFilter: ['data-space'] });
    return () => {
      watch.disconnect();
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    const scene = sceneRef.current;
    const probes = probesRef.current;
    if (!scene || !probes) return;
    const read = (selector: string, prop: 'backgroundColor' | 'color') => cssColour(getComputedStyle(probes.querySelector(selector) ?? probes)[prop]);
    const scale = LEVELS.map((level) => read(`[data-level="${level}"]`, 'backgroundColor'));
    const accent = read('[data-probe="accent"]', 'color');
    const ink = read('[data-probe="ink"]', 'color');
    const black = new THREE.Color(0, 0, 0);
    scene.paint((zone) => {
      if (zone.muscle === null) return { base: scale[0].clone().lerp(ink, 0.08), glow: pointed?.zone.id === zone.id ? ink : black, glowAmount: 0.18 };
      const base = scale[levels[zone.muscle]];
      if (zone.muscle === selected) return { base, glow: accent, glowAmount: 0.55 };
      if (zone.muscle === hovered || pointed?.zone.id === zone.id) return { base, glow: ink, glowAmount: 0.22 };
      return { base, glow: black, glowAmount: 0 };
    });
  }, [levels, mode, selected, hovered, pointed, theme]);

  const down = useRef<[number, number] | null>(null);
  const onPointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (event.buttons) return;
    const zone = sceneRef.current?.pick(event.clientX, event.clientY) ?? null;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left;
    // The tip grows away from the nearer side, so it stays inside the stage.
    const edge = x < rect.width / 3 ? 'start' : x > (rect.width * 2) / 3 ? 'end' : 'middle';
    setPointed(zone ? { zone, x, y: event.clientY - rect.top, edge } : null);
    onHover(zone?.muscle ?? null);
  };
  const onPointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const start = down.current;
    down.current = null;
    if (!start || Math.hypot(event.clientX - start[0], event.clientY - start[1]) > 5) return;
    const zone = sceneRef.current?.pick(event.clientX, event.clientY) ?? null;
    if (zone?.muscle) onSelect(zone.muscle);
  };
  const tipText = (zone: Zone) => `${lang === 'ru' ? zone.ru : zone.en} · ${zone.muscle ? tip(zone.muscle) : m.notTracked}`;

  return (
    <div className={styles.wrap}>
      <div className={styles.stage} aria-hidden="true">
        {failed ? (
          <p className={styles.failed}>{m.failed3d}</p>
        ) : (
          <canvas
            ref={canvasRef}
            className={styles.canvas}
            onPointerDown={(event) => {
              down.current = [event.clientX, event.clientY];
            }}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerLeave={() => {
              setPointed(null);
              onHover(null);
            }}
          />
        )}
        {pointed && (
          <span className={styles.tip} data-edge={pointed.edge} style={{ left: `${pointed.x}px`, top: `${pointed.y}px` }}>
            {tipText(pointed.zone)}
          </span>
        )}
        <div ref={probesRef} className={styles.probes}>
          {LEVELS.map((level) => (
            <span key={level} className={bodyStyles.swatch} data-scale={mode} data-level={level} />
          ))}
          <span data-probe="accent" className={styles.probeAccent} />
          <span data-probe="ink" className={styles.probeInk} />
          <span data-probe="skin" className={styles.probeSkin} />
          <span data-probe="groove" className={styles.probeGroove} />
        </div>
      </div>
      {!failed && (
        <div className={styles.bar}>
          <button type="button" className={styles.button} onClick={() => sceneRef.current?.frame('front')}>
            {m.front}
          </button>
          <button type="button" className={styles.button} onClick={() => sceneRef.current?.frame('back')}>
            {m.back}
          </button>
          <span className={styles.hint}>{m.hint3d}</span>
        </div>
      )}
    </div>
  );
};

export default GymBody3D;
