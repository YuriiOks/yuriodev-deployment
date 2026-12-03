import { Color, DataTexture, CanvasTexture, LinearFilter, Mesh, MeshStandardMaterial, SRGBColorSpace, ShaderMaterial, SphereGeometry, Vector3, Vector4 } from 'three';
import type { Rgb } from './bodyColors';
import type { HeadImage } from './headImage';
import { HEAD_MAPPING, layoutHead, pictureWeights, type Frame, type SkullBox, type Vec3 } from './headMapping';

// The head pictures on the model: a dome round the skull (a superellipsoid) that shows the front picture on its front, the back
// picture on its rear and the side picture (a profile facing right) on both sides, each by planar projection along its axis. Exactly
// one picture shows at a time, chosen by the camera's azimuth (pictureWeights: a short dissolve across each boundary), never blended
// by position on the dome, so no second face appears beside the first. The dome is sized from the silhouette of
// the front picture (see headMapping.ts), so the head has one height and width from every angle. Without a side picture the
// sides take the colour of the head's outer edge in the same row of the front or back picture (hair high, beard lower). The
// picture's own outline cuts the dome away only while the camera looks along that picture's axis, so it is a solid head from
// the side and exactly the picture from the front. There is no outline or edge geometry. This file, with scene.ts, is the only
// code that touches three.

export interface HeadDome {
  readonly mesh: unknown;
  /** Chooses the picture for a camera at `camera` (world position): call it before every render. Only the azimuth round the head matters. */
  update(camera: Vec3): void;
  dispose(): void;
}

export interface HeadImages {
  readonly front: HeadImage | null;
  readonly back: HeadImage | null;
  readonly side: HeadImage | null;
}

interface Disposable {
  dispose(): void;
}

const VERTEX = `
uniform vec3 uRadii;
uniform float uPower;
varying vec3 vWorld;
varying vec3 vShape;
varying vec3 vView;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  // The gradient of |x|^p + |y|^p + |z|^p: the surface normal of the (super)ellipsoid.
  vShape = normalize(sign(position) * pow(abs(position), vec3(uPower - 1.0)) / uRadii);
  vView = normalize((viewMatrix * vec4(vShape, 0.0)).xyz);
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const FRAGMENT = `
uniform sampler2D tFront;
uniform sampler2D tBack;
uniform sampler2D tSide;
uniform sampler2D rowFront;
uniform sampler2D rowBack;
uniform vec4 rFront;
uniform vec4 rBack;
uniform vec4 rSide;
uniform vec3 hairFront;
uniform vec3 hairBack;
uniform float hasFront;
uniform float hasBack;
uniform float hasSide;
uniform vec3 uWeights;
uniform vec4 uEdge;
uniform vec2 uBoundsFront;
uniform vec2 uBoundsBack;
uniform vec2 uBoundsSide;
uniform vec2 shade;
uniform vec2 cutoutView;
varying vec3 vWorld;
varying vec3 vShape;
varying vec3 vView;

vec4 pick(sampler2D tex, float u, float v) {
  if (u < 0.0 || u > 1.0 || v < 0.0 || v > 1.0) return vec4(0.0);
  return texture2D(tex, vec2(u, v));
}

void main() {
  vec3 n = normalize(vShape);
  float uF = (vWorld.x - rFront.x) / rFront.z + 0.5;
  float vF = (vWorld.y - rFront.y) / rFront.w + 0.5;
  float uB = 1.0 - ((vWorld.x - rBack.x) / rBack.z + 0.5);
  float vB = (vWorld.y - rBack.y) / rBack.w + 0.5;
  // Along Z the nose is at +Z on both sides of the head, so the same picture serves both: seen from the person's right it reads
  // as it is (nose to the right), seen from the left the viewer sees it mirrored, as a real profile is.
  float uS = (vWorld.z - rSide.x) / rSide.z + 0.5;
  float vS = (vWorld.y - rSide.y) / rSide.w + 0.5;
  vec4 tF = hasFront > 0.5 ? pick(tFront, uF, vF) : vec4(0.0);
  vec4 tB = hasBack > 0.5 ? pick(tBack, uB, vB) : vec4(0.0);
  vec4 tS = hasSide > 0.5 ? pick(tSide, uS, vS) : vec4(0.0);

  // The edge colour of the head in this row, from the front and the back picture.
  vec3 fillF = hasFront > 0.5 ? texture2D(rowFront, vec2(0.5, clamp(vF, 0.0, 1.0))).rgb : hairFront;
  vec3 fillB = hasBack > 0.5 ? texture2D(rowBack, vec2(0.5, clamp(vB, 0.0, 1.0))).rgb : hairBack;
  vec3 fillZ = n.z >= 0.0 ? fillF : fillB;
  // The chosen picture keeps its full size over its own sector. Only the last few percent at each side of its silhouette give way to the
  // fill (the stretched edge pixels would streak), and not at all while the camera looks along its axis.
  vec3 toCam = normalize(cameraPosition - vWorld);
  float onZ = smoothstep(uEdge.z, uEdge.w, abs(toCam.z));
  float onX = smoothstep(uEdge.z, uEdge.w, abs(toCam.x));
  float gF = mix(smoothstep(0.0, uEdge.x, min(uF - uBoundsFront.x, uBoundsFront.y - uF) / max(uBoundsFront.y - uBoundsFront.x, 0.001)), 1.0, onZ);
  float gB = mix(smoothstep(0.0, uEdge.x, min(uB - uBoundsBack.x, uBoundsBack.y - uB) / max(uBoundsBack.y - uBoundsBack.x, 0.001)), 1.0, onZ);
  float gS = mix(smoothstep(0.0, uEdge.x, min(uS - uBoundsSide.x, uBoundsSide.y - uS) / max(uBoundsSide.y - uBoundsSide.x, 0.001)), 1.0, onX);
  vec3 cF = hasFront > 0.5 ? mix(fillF, tF.rgb, tF.a * gF) : fillB;
  vec3 cB = hasBack > 0.5 ? mix(fillB, tB.rgb, tB.a * gB) : fillF;
  vec3 cS = hasSide > 0.5 ? mix(fillZ, tS.rgb, tS.a * gS) : fillZ;
  // One picture at a time, chosen by the camera's azimuth (uWeights), each projected over the whole visible dome along its own axis.
  vec3 colour = uWeights.x * cF + uWeights.y * cS + uWeights.z * cB;

  // The picture's outline cuts the dome away only while the camera looks along its axis.
  float aZ = n.z >= 0.0 ? (hasFront > 0.5 ? tF.a : 1.0) : (hasBack > 0.5 ? tB.a : 1.0);
  float aX = hasSide > 0.5 ? tS.a : 1.0;
  float cutZ = smoothstep(cutoutView.x, cutoutView.y, abs(toCam.z)) * step(0.5, max(hasFront, hasBack));
  float cutX = smoothstep(cutoutView.x, cutoutView.y, abs(toCam.x)) * hasSide;
  float alpha = min(mix(1.0, aZ, cutZ), mix(1.0, aX, cutX));
  if (alpha < 0.5) discard;

  float light = mix(shade.x, shade.y, clamp(vView.z, 0.0, 1.0));
  gl_FragColor = vec4(colour * light, 1.0);
  #include <colorspace_fragment>
}`;

const NEUTRAL_HAIR: Rgb = [70, 52, 40];

function linear(rgb: Rgb): { setRGB(r: number, g: number, b: number, space: string): void } {
  const colour = new Color();
  colour.setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, SRGBColorSpace);
  return colour;
}

/** The unit superellipsoid |x|^p + |y|^p + |z|^p = 1 (the unit sphere's points pulled out to it): the dome's shape before it is scaled. */
function superellipsoid(): { dispose(): void } {
  const geometry = new SphereGeometry(1, 56, 40);
  const position = geometry.attributes.position;
  const p = HEAD_MAPPING.squareness;
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const norm = Math.pow(Math.abs(x) ** p + Math.abs(y) ** p + Math.abs(z) ** p, 1 / p);
    position.setXYZ(i, x / norm, y / norm, z / norm);
  }
  position.needsUpdate = true;
  return geometry;
}

export interface HeadPlaceholder {
  readonly mesh: unknown;
  setColour(rgb: Rgb): void;
  dispose(): void;
}

/**
 * A neutral dome the size of the skull, in the colour of an unworked muscle, lit like the model: what stands in the head's place while the
 * pictures are on their way, so the neck never carries nothing.
 */
export function createHeadPlaceholder(skull: SkullBox, colour: Rgb): HeadPlaceholder {
  const { dome } = layoutHead(skull, { front: null, back: null, side: null });
  const geometry = superellipsoid();
  const material = new MeshStandardMaterial({ roughness: 0.58, metalness: 0 });
  const set = (rgb: Rgb): void => {
    material.color.setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, SRGBColorSpace);
  };
  set(colour);
  const mesh = new Mesh(geometry, material);
  mesh.position.set(dome.centre.x, dome.centre.y, dome.centre.z);
  mesh.scale.set(dome.radii.x, dome.radii.y, dome.radii.z);
  return {
    mesh,
    setColour: set,
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

/** Builds the dome for the pictures present (at least one) on the skull `skull`. */
export function createHeadDome(skull: SkullBox, images: HeadImages, maxAnisotropy: number): HeadDome {
  const layout = layoutHead(skull, { front: images.front, back: images.back, side: images.side });
  const { dome } = layout;
  const owned: Disposable[] = [];
  const own = <T extends Disposable>(thing: T): T => {
    owned.push(thing);
    return thing;
  };
  const pictureTexture = (image: HeadImage): unknown => {
    const texture = own(new CanvasTexture(image.canvas));
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = Math.min(4, maxAnisotropy);
    texture.needsUpdate = true;
    return texture;
  };
  const rowTexture = (image: HeadImage): unknown => {
    const texture = own(new DataTexture(image.rows, 1, image.height));
    texture.colorSpace = SRGBColorSpace;
    texture.magFilter = LinearFilter;
    texture.minFilter = LinearFilter;
    texture.needsUpdate = true;
    return texture;
  };
  const blank = own(new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1));
  blank.needsUpdate = true;
  const pic = (image: HeadImage | null): unknown => (image ? pictureTexture(image) : blank);
  const rows = (image: HeadImage | null): unknown => (image ? rowTexture(image) : blank);
  /** The silhouette's left and right edge in the picture's own u (0 to 1), the whole picture when it has none. */
  const across = (image: HeadImage | null): number[] => (image?.bounds ? [image.bounds.x0, image.bounds.x1] : [0, 1]);
  const rect = (frame: Frame | null): unknown => new Vector4(frame?.cx ?? 0, frame?.cy ?? 0, frame?.width ?? 1, frame?.height ?? 1);
  const hairFront = images.front?.hair ?? images.back?.hair ?? images.side?.hair ?? NEUTRAL_HAIR;
  const hairBack = images.back?.hair ?? images.front?.hair ?? images.side?.hair ?? NEUTRAL_HAIR;
  const material = own(
    new ShaderMaterial({
      uniforms: {
        tFront: { value: pic(images.front) },
        tBack: { value: pic(images.back) },
        tSide: { value: pic(images.side) },
        rowFront: { value: rows(images.front) },
        rowBack: { value: rows(images.back) },
        rFront: { value: rect(layout.front) },
        rBack: { value: rect(layout.back) },
        rSide: { value: rect(layout.side) },
        hairFront: { value: linear(hairFront) },
        hairBack: { value: linear(hairBack) },
        hasFront: { value: images.front ? 1 : 0 },
        hasBack: { value: images.back ? 1 : 0 },
        hasSide: { value: images.side ? 1 : 0 },
        uWeights: { value: new Vector3(1, 0, 0) },
        uEdge: { value: [HEAD_MAPPING.edgeFeather, 0, HEAD_MAPPING.edgeView.from, HEAD_MAPPING.edgeView.to] },
        uBoundsFront: { value: across(images.front) },
        uBoundsBack: { value: across(images.back) },
        uBoundsSide: { value: across(images.side) },
        shade: { value: [HEAD_MAPPING.shade.min, HEAD_MAPPING.shade.max] },
        cutoutView: { value: [HEAD_MAPPING.cutoutView.from, HEAD_MAPPING.cutoutView.to] },
        uRadii: { value: new Vector3(dome.radii.x, dome.radii.y, dome.radii.z) },
        uPower: { value: HEAD_MAPPING.squareness },
      },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
    }),
  );
  const geometry = own(superellipsoid());
  const mesh = new Mesh(geometry, material);
  mesh.position.set(dome.centre.x, dome.centre.y, dome.centre.z);
  mesh.scale.set(dome.radii.x, dome.radii.y, dome.radii.z);
  const weights = material.uniforms.uWeights.value;
  const hasSide = images.side !== null;
  return {
    mesh,
    update(camera) {
      const azimuth = (Math.atan2(camera.x - dome.centre.x, camera.z - dome.centre.z) * 180) / Math.PI;
      const w = pictureWeights(azimuth, hasSide);
      weights.set(w.front, w.side, w.back);
    },
    dispose() {
      for (const thing of owned) thing.dispose();
    },
  };
}
