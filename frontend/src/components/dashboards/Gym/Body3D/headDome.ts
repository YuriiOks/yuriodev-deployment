import { CanvasTexture, Color, Mesh, SRGBColorSpace, ShaderMaterial, SphereGeometry, Vector3, Vector4 } from 'three';
import type { Rgb } from './bodyColors';
import type { HeadImage } from './headImage';
import { domeFor, HEAD_MAPPING, pictureFrame, type SkullBox } from './headMapping';

// The head picture on the model: a dome (an ellipsoid) round the skull that shows the front picture on its front half and the
// back picture on its rear half, by planar projection along the view axis, so it is still a solid head from any angle. Where
// the surface turns away from the front or back (the sides) it is the picture's hair colour, opaque, and where a picture is
// transparent on a surface that faces its axis the dome is cut away (the picture's own outline). The mapping numbers are in
// headMapping.ts. This file, with scene.ts, is the only code that touches three.

export interface HeadDome {
  readonly mesh: unknown;
  dispose(): void;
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
uniform vec4 rFront;
uniform vec4 rBack;
uniform vec3 hairFront;
uniform vec3 hairBack;
uniform float hasFront;
uniform float hasBack;
uniform vec2 seam;
uniform vec2 shade;
uniform vec2 cutoutView;
varying vec3 vWorld;
varying vec3 vShape;
varying vec3 vView;
void main() {
  bool front = vShape.z >= 0.0;
  float has = front ? hasFront : hasBack;
  vec4 frame = front ? rFront : rBack;
  vec3 hair = front ? hairFront : hairBack;
  float u = (vWorld.x - frame.x) / frame.z + 0.5;
  if (!front) u = 1.0 - u;
  float v = (vWorld.y - frame.y) / frame.w + 0.5;
  vec4 t = vec4(0.0);
  if (has > 0.5 && u >= 0.0 && u <= 1.0 && v >= 0.0 && v <= 1.0) {
    t = front ? texture2D(tFront, vec2(u, v)) : texture2D(tBack, vec2(u, v));
  }
  float side = 1.0 - smoothstep(seam.x, seam.y, abs(vShape.z));
  // The picture's outline cuts the dome only while the camera looks along its axis.
  float along = abs(normalize(cameraPosition - vWorld).z);
  float cut = smoothstep(cutoutView.x, cutoutView.y, along);
  float alpha = has > 0.5 ? mix(1.0, mix(t.a, 1.0, side), cut) : 1.0;
  if (alpha < 0.5) discard;
  vec3 colour = mix(hair, t.rgb, t.a * (1.0 - side));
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

/** Builds the dome for the pictures present (at least one) on the skull `skull`. */
export function createHeadDome(skull: SkullBox, front: HeadImage | null, back: HeadImage | null, maxAnisotropy: number): HeadDome {
  const frames = [front, back].flatMap((image) => (image ? [pictureFrame(skull, image.placement, image)] : []));
  const dome = domeFor(skull, frames);
  const frontFrame = front ? pictureFrame(skull, front.placement, front) : null;
  const backFrame = back ? pictureFrame(skull, back.placement, back) : null;
  const textures: Disposable[] = [];
  const textureOf = (image: HeadImage): unknown => {
    const texture = new CanvasTexture(image.canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = Math.min(4, maxAnisotropy);
    texture.needsUpdate = true;
    textures.push(texture);
    return texture;
  };
  const frontTexture = front ? textureOf(front) : null;
  const backTexture = back ? textureOf(back) : null;
  // A hemisphere with no picture is solid in the other one's hair colour.
  const hairFront = front?.hair ?? back?.hair ?? NEUTRAL_HAIR;
  const hairBack = back?.hair ?? front?.hair ?? NEUTRAL_HAIR;
  const rect = (frame: typeof frontFrame): unknown => new Vector4(frame?.cx ?? 0, frame?.cy ?? 0, frame?.width ?? 1, frame?.height ?? 1);
  const material = new ShaderMaterial({
    uniforms: {
      tFront: { value: frontTexture ?? backTexture },
      tBack: { value: backTexture ?? frontTexture },
      rFront: { value: rect(frontFrame) },
      rBack: { value: rect(backFrame) },
      hairFront: { value: linear(hairFront) },
      hairBack: { value: linear(hairBack) },
      hasFront: { value: front ? 1 : 0 },
      hasBack: { value: back ? 1 : 0 },
      seam: { value: [HEAD_MAPPING.seam.from, HEAD_MAPPING.seam.to] },
      shade: { value: [HEAD_MAPPING.shade.min, HEAD_MAPPING.shade.max] },
      cutoutView: { value: [HEAD_MAPPING.cutoutView.from, HEAD_MAPPING.cutoutView.to] },
      uRadii: { value: new Vector3(dome.radii.x, dome.radii.y, dome.radii.z) },
      uPower: { value: HEAD_MAPPING.squareness },
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
  });
  const geometry = new SphereGeometry(1, 56, 40);
  // Pull the unit sphere's points out to the unit superellipsoid |x|^p + |y|^p + |z|^p = 1.
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const norm = Math.pow(Math.abs(x) ** HEAD_MAPPING.squareness + Math.abs(y) ** HEAD_MAPPING.squareness + Math.abs(z) ** HEAD_MAPPING.squareness, 1 / HEAD_MAPPING.squareness);
    position.setXYZ(i, x / norm, y / norm, z / norm);
  }
  position.needsUpdate = true;
  const mesh = new Mesh(geometry, material);
  mesh.position.set(dome.centre.x, dome.centre.y, dome.centre.z);
  mesh.scale.set(dome.radii.x, dome.radii.y, dome.radii.z);
  return {
    mesh,
    dispose() {
      geometry.dispose();
      material.dispose();
      for (const texture of textures) texture.dispose();
    },
  };
}
