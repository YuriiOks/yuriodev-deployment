import {
  BackSide,
  Color,
  DirectionalLight,
  DoubleSide,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Raycaster,
  SRGBColorSpace,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { HeatMode } from '../../../../services/dashboards/gymModel';
import { isBoneNode, MODEL_URL, muscleOfNode } from './bodyNodes';
import { muscleLook, type BodyPalette, type Rgb } from './bodyColors';

// The imperative three.js side of the 3D body view. This is the only file that touches three (it ships no types, see
// src/types/three.d.ts), so everything here is typed through the small interfaces below. The scene renders on demand
// (a change of data, a camera move, a resize), never in an idle loop, and not at all while hidden.

export type ViewPreset = 'front' | 'back' | 'left' | 'right';

export interface BodyScene {
  setPalette(palette: BodyPalette): void;
  /** Level 0..5 per muscle id; an id missing here is untrained. Only these ids can be hovered or picked. */
  setData(levels: Readonly<Record<string, number>>, mode: HeatMode): void;
  setSelected(id: string | null): void;
  /** The muscle lit from outside the canvas (the list beside the map). The pointer's own hover is kept apart. */
  setHovered(id: string | null): void;
  setView(preset: ViewPreset): void;
  reset(): void;
  dispose(): void;
}

export interface BodySceneOptions {
  readonly container: HTMLElement;
  readonly reducedMotion: boolean;
  readonly palette: BodyPalette;
  /** The pointer moved over a muscle (or off it: id null). Coordinates are in the container's own box. */
  onHover(id: string | null, x: number, y: number): void;
  onPick(id: string): void;
}

interface Material {
  color: { setRGB(r: number, g: number, b: number, space: string): void };
  emissive: { setRGB(r: number, g: number, b: number, space: string): void };
  emissiveIntensity: number;
  dispose(): void;
}

interface SceneNode {
  name: string;
  isMesh?: boolean;
  material: Material | Material[];
  geometry: { dispose(): void };
  add(child: OutlineMesh): void;
}

/** A back-face hull drawn around a lit muscle: its silhouette outline. */
interface OutlineMesh {
  renderOrder: number;
  parent: { remove(child: OutlineMesh): void } | null;
}

interface OutlineMaterial {
  uniforms: { c: { value: { setRGB(r: number, g: number, b: number, space: string): void } } };
  dispose(): void;
}

interface Hit {
  object: SceneNode;
}

const FIT_PADDING = 1.1;
const BODY_CENTER_Y = 0.88;
const BODY_HEIGHT = 1.78;
const BODY_WIDTH = 0.72;
const VERTICAL_FOV = 30;
const CAMERA_TWEEN_MS = 380;
const DEFAULT_AZIMUTH = 0.5;
const DEFAULT_POLAR = 1.5;
const AZIMUTH: Record<ViewPreset, number> = { front: 0, back: Math.PI, left: Math.PI / 2, right: -Math.PI / 2 };
const CLICK_SLOP = 6;
// The outline is the mesh pushed out along its normals (metres) and drawn from the back, in one flat colour.
const SELECT_OUTLINE = 0.015;
const HOVER_OUTLINE = 0.007;

const tau = Math.PI * 2;
/** The turn from a to b of at most half a circle. */
const shortest = (from: number, to: number): number => {
  const d = (((to - from) % tau) + tau + Math.PI) % tau - Math.PI;
  return d;
};

export async function createBodyScene(options: BodySceneOptions): Promise<BodyScene> {
  const { container } = options;
  const renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  const canvas: HTMLCanvasElement = renderer.domElement;
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.touchAction = 'none';
  container.appendChild(canvas);

  const scene = new Scene();
  const camera = new PerspectiveCamera(VERTICAL_FOV, 1, 0.05, 20);
  scene.add(camera);
  // The lights ride with the camera so the anatomy reads from every side: a soft sky/ground fill, a key light from
  // above and the front-left, a weaker one from the other side and a rim from behind.
  scene.add(new HemisphereLight(0xffffff, 0x8892a6, 1.15));
  const key = new DirectionalLight(0xffffff, 1.7);
  key.position.set(-1.6, 2.2, 2.4);
  const fill = new DirectionalLight(0xffffff, 0.55);
  fill.position.set(2.2, 0.4, 1.6);
  const rim = new DirectionalLight(0xffffff, 0.6);
  rim.position.set(0.4, 1.2, -2.4);
  for (const light of [key, fill, rim]) {
    camera.add(light);
    light.target.position.set(0, 0, -1);
    camera.add(light.target);
  }

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = false;
  controls.enablePan = true;
  controls.screenSpacePanning = true;
  controls.minPolarAngle = 0.3;
  controls.maxPolarAngle = Math.PI - 0.3;
  controls.target.set(0, BODY_CENTER_Y, 0);

  // ---- the model
  let gltf;
  try {
    gltf = await new GLTFLoader().loadAsync(MODEL_URL);
  } catch (error) {
    // Nothing is shown: free what was made before the model was asked for.
    controls.dispose();
    renderer.dispose();
    canvas.remove();
    throw error;
  }
  const model = gltf.scene;
  scene.add(model);

  const materials = new Map<string, Material>();
  const bodyMaterial = (key: string): Material => {
    const existing = materials.get(key);
    if (existing) return existing;
    const created: Material = new MeshStandardMaterial({ roughness: 0.58, metalness: 0.0, side: DoubleSide });
    materials.set(key, created);
    return created;
  };
  const meshes: SceneNode[] = [];
  const byId = new Map<string, SceneNode[]>();
  model.traverse((node: SceneNode) => {
    if (!node.isMesh) return;
    const id = muscleOfNode(node.name);
    if (id !== null) byId.set(id, [...(byId.get(id) ?? []), node]);
    node.material = bodyMaterial(id !== null ? `m:${id}` : isBoneNode(node.name) ? 'bone' : 'neutral');
    meshes.push(node);
  });

  const outlineMaterial = (thickness: number): OutlineMaterial =>
    new ShaderMaterial({
      uniforms: { c: { value: new Color() }, t: { value: thickness } },
      vertexShader: 'uniform float t; void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position + normalize(normal) * t, 1.0); }',
      fragmentShader: 'uniform vec3 c;\nvoid main() {\ngl_FragColor = vec4(c, 1.0);\n#include <colorspace_fragment>\n}',
      side: BackSide,
    });
  const selectOutline = outlineMaterial(SELECT_OUTLINE);
  const hoverOutline = outlineMaterial(HOVER_OUTLINE);
  const outlines: OutlineMesh[] = [];

  // ---- state
  let palette = options.palette;
  let levels: Readonly<Record<string, number>> = {};
  let mode: HeatMode = 'load';
  let selected: string | null = null;
  let listHover: string | null = null;
  let pointerHover: string | null = null;
  let visible = true;
  let disposed = false;
  let frame = 0;
  let size = new Vector2(1, 1);
  let baseDistance = 3;
  let tween: { readonly start: number; readonly from: [number, number, number]; readonly to: [number, number, number] } | null = null;

  const setRgb = (target: { setRGB(r: number, g: number, b: number, space: string): void }, rgb: Rgb): void => {
    target.setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, SRGBColorSpace);
  };

  const hoveredId = (): string | null => pointerHover ?? listHover;

  function syncOutlines(): void {
    for (const outline of outlines) outline.parent?.remove(outline);
    outlines.length = 0;
    const hover = hoveredId();
    const draw = (id: string | null, material: OutlineMaterial): void => {
      if (id === null) return;
      for (const mesh of byId.get(id) ?? []) {
        const outline: OutlineMesh = new Mesh(mesh.geometry, material);
        outline.renderOrder = 10;
        mesh.add(outline);
        outlines.push(outline);
      }
    };
    if (hover !== selected) draw(hover, hoverOutline);
    draw(selected, selectOutline);
  }

  function applyLooks(): void {
    setRgb(selectOutline.uniforms.c.value, palette.ink);
    setRgb(hoverOutline.uniforms.c.value, palette.ink);
    syncOutlines();
    for (const [key, material] of materials) {
      if (key === 'bone' || key === 'neutral') {
        setRgb(material.color, key === 'bone' ? palette.bone : palette.neutral);
        material.emissiveIntensity = 0;
        continue;
      }
      const id = key.slice(2);
      const look = muscleLook(palette, mode, levels[id] ?? 0, { selected: id === selected, hovered: id === hoveredId() });
      setRgb(material.color, look.color);
      setRgb(material.emissive, look.emissive);
      material.emissiveIntensity = look.glow;
    }
    requestRender();
  }

  // ---- camera
  const spherical = (): [number, number, number] => {
    const offset = new Vector3().subVectors(camera.position, controls.target);
    const radius = offset.length();
    return [Math.atan2(offset.x, offset.z), Math.acos(Math.min(1, Math.max(-1, offset.y / radius))), radius];
  };
  const place = (azimuth: number, polar: number, radius: number): void => {
    camera.position.set(
      controls.target.x + radius * Math.sin(polar) * Math.sin(azimuth),
      controls.target.y + radius * Math.cos(polar),
      controls.target.z + radius * Math.sin(polar) * Math.cos(azimuth),
    );
    camera.lookAt(controls.target);
    controls.update();
  };
  const fitDistance = (aspect: number): number => {
    const half = Math.tan((VERTICAL_FOV * Math.PI) / 360);
    return (Math.max(BODY_HEIGHT / 2 / half, BODY_WIDTH / 2 / (half * aspect)) * FIT_PADDING);
  };
  const retarget = (): void => {
    controls.target.set(0, BODY_CENTER_Y, 0);
  };

  function goTo(azimuth: number, polar: number, radius: number): void {
    if (options.reducedMotion) {
      tween = null;
      place(azimuth, polar, radius);
      requestRender();
      return;
    }
    const from = spherical();
    tween = {
      start: performance.now(),
      from,
      to: [from[0] + shortest(from[0], azimuth), polar, radius],
    };
    requestRender();
  }

  // ---- rendering on demand
  let queued = false;
  function requestRender(): void {
    if (disposed || !visible || queued) return;
    queued = true;
    frame = requestAnimationFrame(draw);
  }
  function draw(now: number): void {
    queued = false;
    if (disposed || !visible) return;
    if (tween) {
      const t = Math.min(1, (now - tween.start) / CAMERA_TWEEN_MS);
      const eased = 1 - Math.pow(1 - t, 3);
      const { from, to } = tween;
      place(from[0] + (to[0] - from[0]) * eased, from[1] + (to[1] - from[1]) * eased, from[2] + (to[2] - from[2]) * eased);
      if (t >= 1) tween = null;
      else requestRender();
    }
    renderer.render(scene, camera);
  }

  function resize(): void {
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    if (width === size.x && height === size.y) return;
    const before = baseDistance;
    size = new Vector2(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    baseDistance = fitDistance(camera.aspect);
    controls.minDistance = baseDistance * 0.3;
    controls.maxDistance = baseDistance * 1.6;
    // Keep the zoom the user chose, relative to the new fit.
    const [azimuth, polar, radius] = spherical();
    place(azimuth, polar, Math.min(controls.maxDistance, Math.max(controls.minDistance, before > 0 && radius > 0 ? (radius / before) * baseDistance : baseDistance)));
    requestRender();
  }

  // Panning is kept near the body so the figure cannot be lost.
  const limitPan = (): void => {
    const t = controls.target;
    const before = t.clone();
    t.x = Math.min(0.45, Math.max(-0.45, t.x));
    t.y = Math.min(1.6, Math.max(0.15, t.y));
    t.z = Math.min(0.3, Math.max(-0.3, t.z));
    camera.position.add(t.clone().sub(before));
  };
  const onControlsChange = (): void => {
    limitPan();
    requestRender();
  };
  controls.addEventListener('change', onControlsChange);

  // ---- picking
  const raycaster = new Raycaster();
  const pointer = new Vector2();
  function pick(clientX: number, clientY: number): string | null {
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    pointer.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    const hits: Hit[] = raycaster.intersectObjects(meshes, false);
    if (hits.length === 0) return null;
    const id = muscleOfNode(hits[0].object.name);
    return id !== null && Object.prototype.hasOwnProperty.call(levels, id) ? id : null;
  }

  let moveAt: { x: number; y: number } | null = null;
  let moveQueued = false;
  const onMove = (event: PointerEvent): void => {
    if (event.buttons !== 0) return; // dragging turns the figure, it does not hover
    moveAt = { x: event.clientX, y: event.clientY };
    if (moveQueued) return;
    moveQueued = true;
    requestAnimationFrame(() => {
      moveQueued = false;
      if (disposed || !moveAt) return;
      const { x, y } = moveAt;
      const id = pick(x, y);
      const rect = canvas.getBoundingClientRect();
      canvas.style.cursor = id ? 'pointer' : 'grab';
      if (id !== pointerHover) {
        pointerHover = id;
        applyLooks();
      }
      options.onHover(id, x - rect.left, y - rect.top);
    });
  };
  const onLeave = (): void => {
    moveAt = null;
    if (pointerHover !== null) {
      pointerHover = null;
      applyLooks();
    }
    options.onHover(null, 0, 0);
  };
  let down: { x: number; y: number } | null = null;
  const onDown = (event: PointerEvent): void => {
    down = { x: event.clientX, y: event.clientY };
    if (pointerHover !== null) {
      pointerHover = null;
      applyLooks();
    }
    options.onHover(null, 0, 0);
  };
  const onUp = (event: PointerEvent): void => {
    const start = down;
    down = null;
    if (!start || Math.hypot(event.clientX - start.x, event.clientY - start.y) > CLICK_SLOP) return;
    const id = pick(event.clientX, event.clientY);
    if (id) options.onPick(id);
  };
  canvas.style.cursor = 'grab';
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerleave', onLeave);
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointerup', onUp);

  // ---- visibility: nothing is drawn while the figure is off screen or the tab is hidden
  let onScreen = true;
  const syncVisible = (): void => {
    const next = onScreen && !document.hidden;
    const wasHidden = !visible;
    visible = next;
    if (next && wasHidden) requestRender();
  };
  const intersection = new IntersectionObserver((entries) => {
    onScreen = entries[entries.length - 1]?.isIntersecting ?? true;
    syncVisible();
  });
  intersection.observe(container);
  document.addEventListener('visibilitychange', syncVisible);
  const resizer = new ResizeObserver(resize);
  resizer.observe(container);

  // Context loss (a GPU reset, too many contexts): draw again when it is back.
  const onLost = (event: Event): void => event.preventDefault();
  const onRestored = (): void => applyLooks();
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);

  // ---- first frame
  // The model is authored in metres with the feet at y = 0 and the front on +Z; the constants above rely on it.
  retarget();
  resize();
  place(DEFAULT_AZIMUTH, DEFAULT_POLAR, baseDistance);
  applyLooks();

  return {
    setPalette(next) {
      palette = next;
      applyLooks();
    },
    setData(nextLevels, nextMode) {
      levels = nextLevels;
      mode = nextMode;
      applyLooks();
    },
    setSelected(id) {
      selected = id;
      applyLooks();
    },
    setHovered(id) {
      listHover = id;
      applyLooks();
    },
    setView(preset) {
      const [, polar, radius] = spherical();
      goTo(AZIMUTH[preset], polar, radius);
    },
    reset() {
      retarget();
      goTo(DEFAULT_AZIMUTH, DEFAULT_POLAR, baseDistance);
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      intersection.disconnect();
      resizer.disconnect();
      document.removeEventListener('visibilitychange', syncVisible);
      controls.removeEventListener('change', onControlsChange);
      controls.dispose();
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      for (const mesh of meshes) mesh.geometry.dispose();
      for (const material of materials.values()) material.dispose();
      for (const outline of outlines) outline.parent?.remove(outline);
      selectOutline.dispose();
      hoverOutline.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
