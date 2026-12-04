import {
  BackSide,
  Color,
  DirectionalLight,
  DoubleSide,
  HemisphereLight,
  Box3,
  Mesh,
  MeshBasicMaterial,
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
import { isBoneNode, isHeadNode, MODEL_URL, muscleOfNode, partOfNode } from './bodyNodes';
import { DIM_AMOUNT, fadeColor, muscleLook, type BodyPalette, type Rgb } from './bodyColors';
import { createHeadDome, createHeadPlaceholder, type HeadDome, type HeadImages, type HeadPlaceholder } from './headDome';
import { DEFAULT_SKULL, type SkullBox } from './headMapping';
import { fitDistance as fitFor, isClick, localOf, ndcOf, worldPerPixel } from './pointer';

// The imperative three.js side of the 3D body view. This file and headDome.ts are the only ones that touch three (it ships no types, see
// src/types/three.d.ts), so everything here is typed through the small interfaces below. The scene renders on demand
// (a change of data, a camera move, a resize), never in an idle loop, and not at all while hidden.

export type ViewPreset = 'front' | 'back' | 'left' | 'right';

export interface BodyScene {
  setPalette(palette: BodyPalette): void;
  /** Level 0..5 per muscle id; an id missing here is untrained. Only these ids can be hovered or picked. */
  setData(levels: Readonly<Record<string, number>>, mode: HeatMode): void;
  /** The muscle ids that stay in colour; every other muscle fades (the chosen group). Null: none fade. */
  /** Puts the owner's head pictures on the head, or takes them off (all null): the model is then as it was. The scene keeps the images only until the next call. */
  setHeadPictures(images: HeadImages): void;
  /** While the pictures are expected: hides the skull and face muscles (and any dome) so no bare bone shows before they arrive. */
  setHeadPending(pending: boolean): void;
  setFocus(ids: ReadonlySet<string> | null): void;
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
  /** The pointer moved over a muscle (or off it: id null). Coordinates are in the container's own box; `part` is the node's part without its side (`long_head_of_biceps_brachii`), for the tip. */
  onHover(id: string | null, x: number, y: number, part?: string | null): void;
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
  visible: boolean;
  add(child: OutlineMesh): void;
}

/** A back-face hull drawn around a lit muscle: its silhouette outline. */
interface OutlineMesh {
  renderOrder: number;
  parent: { remove(child: OutlineMesh): void } | null;
}

interface OverlayMaterial {
  color: { setRGB(r: number, g: number, b: number, space: string): void };
  dispose(): void;
}

interface OutlineMaterial {
  uniforms: { c: { value: { setRGB(r: number, g: number, b: number, space: string): void } }; t: { value: number } };
  dispose(): void;
}

interface Hit {
  object: SceneNode;
}

const FIT_PADDING = 1.12;
const BODY_CENTER_Y = 0.88;
const BODY_HEIGHT = 1.78;
const BODY_WIDTH = 0.86;
const VERTICAL_FOV = 30;
const CAMERA_TWEEN_MS = 380;
const DEFAULT_AZIMUTH = 0.5;
const DEFAULT_POLAR = 1.5;
const AZIMUTH: Record<ViewPreset, number> = { front: 0, back: Math.PI, left: Math.PI / 2, right: -Math.PI / 2 };
const CLICK_SLOP = 6;
// The outline is the mesh pushed out along its normals and drawn from the back in one flat colour; its width is
// given in screen pixels, so it reads the same at every zoom and panel size.
// The selected muscle is also tinted in the text colour through everything in front of it, so it is found even when it lies under another muscle.
const SELECTION_TINT = 0.3;
const SELECT_OUTLINE_PX = 4.5;
const HOVER_OUTLINE_PX = 2.8;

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
  const selectOutline = outlineMaterial(0.01);
  const hoverOutline = outlineMaterial(0.006);
  const selectTint: OverlayMaterial = new MeshBasicMaterial({ transparent: true, opacity: SELECTION_TINT, depthTest: false, depthWrite: false });
  const outlines: OutlineMesh[] = [];
  let head: HeadDome | null = null;
  let placeholder: HeadPlaceholder | null = null;
  const dropPlaceholder = (): void => {
    if (!placeholder) return;
    scene.remove(placeholder.mesh);
    placeholder.dispose();
    placeholder = null;
  };

  /** The skull's box in the scene, to build the head on; the committed numbers when the node is missing. */
  const skullBox = (): SkullBox => {
    const node = model.getObjectByName('body__skull');
    if (!node) return DEFAULT_SKULL;
    model.updateMatrixWorld(true);
    const box = new Box3().setFromObject(node);
    return { min: { x: box.min.x, y: box.min.y, z: box.min.z }, max: { x: box.max.x, y: box.max.y, z: box.max.z } };
  };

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
  let fit = 3;
  /** How far the user has zoomed, as a factor of the fitted distance (1 = the whole figure fits). */
  let zoomFactor = 1;
  let focus: ReadonlySet<string> | null = null;
  let tween: { readonly start: number; readonly from: [number, number, number]; readonly to: [number, number, number] } | null = null;

  const setRgb = (target: { setRGB(r: number, g: number, b: number, space: string): void }, rgb: Rgb): void => {
    target.setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, SRGBColorSpace);
  };

  const hoveredId = (): string | null => pointerHover ?? listHover;

  function syncOutlines(): void {
    for (const outline of outlines) outline.parent?.remove(outline);
    outlines.length = 0;
    const hover = hoveredId();
    const draw = (id: string | null, material: OutlineMaterial | OverlayMaterial, order = 10): void => {
      if (id === null) return;
      for (const mesh of byId.get(id) ?? []) {
        const outline: OutlineMesh = new Mesh(mesh.geometry, material);
        outline.renderOrder = order;
        mesh.add(outline);
        outlines.push(outline);
      }
    };
    if (hover !== selected) draw(hover, hoverOutline);
    draw(selected, selectOutline);
    draw(selected, selectTint, 11);
  }

  function applyLooks(): void {
    setRgb(selectOutline.uniforms.c.value, palette.ink);
    setRgb(hoverOutline.uniforms.c.value, palette.ink);
    placeholder?.setColour(palette.none);
    setRgb(selectTint.color, palette.ink);
    syncOutlines();
    for (const [key, material] of materials) {
      if (key === 'bone' || key === 'neutral') {
        setRgb(material.color, key === 'bone' ? palette.bone : palette.neutral);
        material.emissiveIntensity = 0;
        continue;
      }
      const id = key.slice(2);
      const look = muscleLook(palette, mode, levels[id] ?? 0, { selected: id === selected, hovered: id === hoveredId() });
      const faded = focus !== null && !focus.has(id) && id !== selected;
      setRgb(material.color, faded ? fadeColor(look.color, palette.neutral, DIM_AMOUNT) : look.color);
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
  const fitDistance = (aspect: number): number => fitFor(VERTICAL_FOV, aspect, BODY_HEIGHT, BODY_WIDTH, FIT_PADDING);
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
    head?.update(camera.position);
    const distance = camera.position.distanceTo(controls.target);
    selectOutline.uniforms.t.value = SELECT_OUTLINE_PX * worldPerPixel(VERTICAL_FOV, distance, size.y);
    hoverOutline.uniforms.t.value = HOVER_OUTLINE_PX * worldPerPixel(VERTICAL_FOV, distance, size.y);
    renderer.render(scene, camera);
  }

  function resize(): void {
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    if (width === size.x && height === size.y) return;
    size = new Vector2(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    // The whole figure fits the new box with a margin, at the zoom the user chose (relative to the fit).
    fit = fitDistance(camera.aspect);
    controls.minDistance = fit * 0.25;
    controls.maxDistance = fit * 1.5;
    const [azimuth, polar] = spherical();
    place(azimuth, polar, Math.min(controls.maxDistance, Math.max(controls.minDistance, fit * zoomFactor)));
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
    zoomFactor = camera.position.distanceTo(controls.target) / fit;
    requestRender();
  };
  controls.addEventListener('change', onControlsChange);

  // ---- picking
  const raycaster = new Raycaster();
  const pointer = new Vector2();
  /** The muscle id and the part (side dropped) of the node under a point, or null. */
  function pickNode(clientX: number, clientY: number): { id: string; part: string | null } | null {
    const ndc = ndcOf(clientX, clientY, canvas.getBoundingClientRect());
    if (ndc === null) return null;
    pointer.set(ndc.x, ndc.y);
    raycaster.setFromCamera(pointer, camera);
    const hits: Hit[] = raycaster.intersectObjects(meshes, false);
    if (hits.length === 0) return null;
    const name = hits[0].object.name;
    const id = muscleOfNode(name);
    return id !== null && Object.prototype.hasOwnProperty.call(levels, id) ? { id, part: partOfNode(name) } : null;
  }
  const pick = (clientX: number, clientY: number): string | null => pickNode(clientX, clientY)?.id ?? null;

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
      const hit = pickNode(x, y);
      const id = hit?.id ?? null;
      const local = localOf(x, y, canvas.getBoundingClientRect());
      canvas.style.cursor = id ? 'pointer' : 'grab';
      if (id !== pointerHover) {
        pointerHover = id;
        applyLooks();
      }
      options.onHover(id, local.x, local.y, hit?.part ?? null);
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
    if (!start || !isClick(start.x, start.y, event.clientX, event.clientY, CLICK_SLOP)) return;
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
  place(DEFAULT_AZIMUTH, DEFAULT_POLAR, 3);
  resize();
  zoomFactor = 1;
  place(DEFAULT_AZIMUTH, DEFAULT_POLAR, fit);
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
    setHeadPending(pending) {
      if (pending && head) {
        scene.remove(head.mesh);
        head.dispose();
        head = null;
      }
      for (const mesh of meshes) if (isHeadNode(mesh.name)) mesh.visible = !pending;
      // A neutral dome in the unworked-muscle colour stands in for the head meanwhile, so the neck never carries nothing.
      if (pending && !placeholder) {
        placeholder = createHeadPlaceholder(skullBox(), palette.none);
        scene.add(placeholder.mesh);
      }
      if (!pending) dropPlaceholder();
      requestRender();
    },
    setHeadPictures(images) {
      if (head) {
        scene.remove(head.mesh);
        head.dispose();
        head = null;
      }
      // With a picture the dome is the head: the skull and the face muscles under it would only poke through.
      dropPlaceholder();
      const pictured = Boolean(images.front || images.back || images.side);
      for (const mesh of meshes) if (isHeadNode(mesh.name)) mesh.visible = !pictured;
      if (images.front || images.back || images.side) {
        head = createHeadDome(skullBox(), images, renderer.capabilities.getMaxAnisotropy());
        scene.add(head.mesh);
      }
      requestRender();
    },
    setFocus(ids) {
      focus = ids;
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
      zoomFactor = 1;
      goTo(DEFAULT_AZIMUTH, DEFAULT_POLAR, fit);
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
      if (head) {
        scene.remove(head.mesh);
        head.dispose();
      }
      dropPlaceholder();
      selectTint.dispose();
      selectOutline.dispose();
      hoverOutline.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
