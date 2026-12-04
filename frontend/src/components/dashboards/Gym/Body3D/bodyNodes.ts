// How the 3D model's nodes map to muscles. The model (public/models/gym-body.glb, built by
// frontend/scripts/gym-body-model) names every mesh node `<group>__<part>`: the group is a muscle id of the Gym page
// (left and right sides and every head are separate nodes of the same id) or `body` for the neutral rest (the
// skeleton, the face, the muscles that carry no id). The ids the page knows come from the API at runtime, so a node
// whose id the page does not know simply shows as untrained.

/** Same-origin static asset; the CSP's `connect-src 'self'` covers the fetch. */
export const MODEL_URL = '/models/gym-body.glb';

export const NEUTRAL_GROUP = 'body';
const SEPARATOR = '__';

/** The skeleton nodes of the model's neutral group, drawn paler than the neutral muscles. */
const BONE_PARTS: ReadonlySet<string> = new Set(['skull', 'spine', 'ribcage', 'pelvis', 'arm_bones', 'leg_bones']);

/** The group of a node name: a muscle id, `body`, or null when the name does not follow `<group>__<part>`. */
export function groupOfNode(name: string): string | null {
  const at = name.indexOf(SEPARATOR);
  if (at <= 0 || at + SEPARATOR.length >= name.length) return null;
  return name.slice(0, at);
}

/** The muscle id of a node, or null for neutral and malformed nodes. */
export function muscleOfNode(name: string): string | null {
  const group = groupOfNode(name);
  return group !== null && group !== NEUTRAL_GROUP ? group : null;
}

/** The part of a muscle node without its side (`biceps__long_head_of_biceps_brachii_l` -> `long_head_of_biceps_brachii`), null for neutral and malformed nodes. */
export function partOfNode(name: string): string | null {
  if (muscleOfNode(name) === null) return null;
  return name.slice(name.indexOf(SEPARATOR) + SEPARATOR.length).replace(/_[lr]$/, '');
}

/** The parts that make up the head of the model (the skull and the face muscles): hidden while the owner's head pictures are on, the pictured dome being the head then. */
const HEAD_PARTS: readonly RegExp[] = [/^skull$/, /^frontalis(_[lr])?$/, /^temporalis(_[lr])?$/, /^superficial_part_of_masseter(_[lr])?$/, /orbicularis/, /^zygomaticus_/];

export function isHeadNode(name: string): boolean {
  if (groupOfNode(name) !== NEUTRAL_GROUP) return false;
  const part = name.slice(NEUTRAL_GROUP.length + SEPARATOR.length);
  return HEAD_PARTS.some((pattern) => pattern.test(part));
}

/** True for a skeleton node (`body__spine`, `body__arm_bones_l`, ...). */
export function isBoneNode(name: string): boolean {
  if (groupOfNode(name) !== NEUTRAL_GROUP) return false;
  const part = name.slice(NEUTRAL_GROUP.length + SEPARATOR.length).replace(/_[lr]$/, '');
  return BONE_PARTS.has(part);
}
