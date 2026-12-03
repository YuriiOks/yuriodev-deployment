import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { groupOfNode, isBoneNode, muscleOfNode, NEUTRAL_GROUP } from './bodyNodes';

// The 25 muscle ids the model is built for (shared with the 2D map and the backend taxonomy). A model node maps to one of
// them or is neutral body; this list is only the test's reference for coverage, the page itself takes the ids it
// knows from the API at runtime.
const MODEL_IDS = [
  'chest', 'upper_chest', 'front_delts', 'side_delts', 'rear_delts', 'rotator_cuff', 'triceps', 'biceps', 'forearms',
  'lats', 'upper_back', 'traps', 'lower_back', 'neck', 'abs', 'obliques', 'serratus', 'glutes', 'abductors',
  'hip_flexors', 'quads', 'hamstrings', 'calves', 'adductors', 'shins',
];
/** Ids that have no mesh on purpose (none: every id is modelled). */
const INTENTIONALLY_ABSENT: readonly string[] = [];

// vitest runs from frontend/ (the package root).
const GLB = resolve(process.cwd(), 'public/models/gym-body.glb');

/** The node names of the committed GLB (its JSON chunk), and its size. */
function readModel(): { names: string[]; bytes: number; required: string[] } {
  const buffer = readFileSync(GLB);
  expect(buffer.toString('utf8', 0, 4)).toBe('glTF');
  const jsonLength = buffer.readUInt32LE(12);
  const json = JSON.parse(buffer.toString('utf8', 20, 20 + jsonLength)) as { nodes: { name?: string; mesh?: number }[]; extensionsRequired?: string[] };
  return { names: json.nodes.filter((node) => node.mesh !== undefined).map((node) => node.name ?? ''), bytes: buffer.length, required: json.extensionsRequired ?? [] };
}

describe('node names', () => {
  it('reads the group of a node, a muscle id or body', () => {
    expect(groupOfNode('chest__sternocostal_head_l')).toBe('chest');
    expect(groupOfNode('body__skull')).toBe(NEUTRAL_GROUP);
    expect(groupOfNode('no_separator')).toBeNull();
    expect(groupOfNode('__leading')).toBeNull();
    expect(groupOfNode('trailing__')).toBeNull();
  });

  it('gives a muscle id for a muscle node and none for neutral or malformed ones', () => {
    expect(muscleOfNode('quads__rectus_femoris_r')).toBe('quads');
    expect(muscleOfNode('body__temporalis_l')).toBeNull();
    expect(muscleOfNode('plain')).toBeNull();
  });

  it('tells a skeleton node from a neutral muscle', () => {
    expect(isBoneNode('body__ribcage')).toBe(true);
    expect(isBoneNode('body__arm_bones_l')).toBe(true);
    expect(isBoneNode('body__pelvis_r')).toBe(true);
    expect(isBoneNode('body__temporalis_l')).toBe(false);
    expect(isBoneNode('quads__rectus_femoris_r')).toBe(false);
  });
});

describe('the committed model', () => {
  const model = readModel();

  it('names every mesh node <group>__<part>, with a known id or body as the group', () => {
    expect(model.names.length).toBeGreaterThan(100);
    const bad = model.names.filter((name) => !/^[a-z0-9_]+$/.test(name) || groupOfNode(name) === null || (groupOfNode(name) !== NEUTRAL_GROUP && !MODEL_IDS.includes(groupOfNode(name) as string)));
    expect(bad).toEqual([]);
    expect(new Set(model.names).size).toBe(model.names.length);
  });

  it('has at least one node for each of the 25 ids, or lists the id as absent', () => {
    const present = new Set(model.names.map(muscleOfNode));
    const missing = MODEL_IDS.filter((id) => !present.has(id) && !INTENTIONALLY_ABSENT.includes(id));
    expect(missing).toEqual([]);
  });

  it('keeps left and right apart and carries the skeleton as neutral body', () => {
    expect(model.names.some((name) => /^quads__.*_l$/.test(name))).toBe(true);
    expect(model.names.some((name) => /^quads__.*_r$/.test(name))).toBe(true);
    expect(model.names.filter(isBoneNode).length).toBeGreaterThanOrEqual(6);
  });

  it('cuts each rectus abdominis into separate segment nodes per side, so the abs read as segments', () => {
    for (const side of ['l', 'r']) {
      const segments = model.names.filter((name) => new RegExp(`^abs__rectus_\\d+_${side}import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { groupOfNode, isBoneNode, muscleOfNode, NEUTRAL_GROUP } from './bodyNodes';

// The 25 muscle ids the model is built for (shared with the 2D map and the backend taxonomy). A model node maps to one of
// them or is neutral body; this list is only the test's reference for coverage, the page itself takes the ids it
// knows from the API at runtime.
const MODEL_IDS = [
  'chest', 'upper_chest', 'front_delts', 'side_delts', 'rear_delts', 'rotator_cuff', 'triceps', 'biceps', 'forearms',
  'lats', 'upper_back', 'traps', 'lower_back', 'neck', 'abs', 'obliques', 'serratus', 'glutes', 'abductors',
  'hip_flexors', 'quads', 'hamstrings', 'calves', 'adductors', 'shins',
];
/** Ids that have no mesh on purpose (none: every id is modelled). */
const INTENTIONALLY_ABSENT: readonly string[] = [];

// vitest runs from frontend/ (the package root).
const GLB = resolve(process.cwd(), 'public/models/gym-body.glb');

/** The node names of the committed GLB (its JSON chunk), and its size. */
function readModel(): { names: string[]; bytes: number; required: string[] } {
  const buffer = readFileSync(GLB);
  expect(buffer.toString('utf8', 0, 4)).toBe('glTF');
  const jsonLength = buffer.readUInt32LE(12);
  const json = JSON.parse(buffer.toString('utf8', 20, 20 + jsonLength)) as { nodes: { name?: string; mesh?: number }[]; extensionsRequired?: string[] };
  return { names: json.nodes.filter((node) => node.mesh !== undefined).map((node) => node.name ?? ''), bytes: buffer.length, required: json.extensionsRequired ?? [] };
}

describe('node names', () => {
  it('reads the group of a node, a muscle id or body', () => {
    expect(groupOfNode('chest__sternocostal_head_l')).toBe('chest');
    expect(groupOfNode('body__skull')).toBe(NEUTRAL_GROUP);
    expect(groupOfNode('no_separator')).toBeNull();
    expect(groupOfNode('__leading')).toBeNull();
    expect(groupOfNode('trailing__')).toBeNull();
  });

  it('gives a muscle id for a muscle node and none for neutral or malformed ones', () => {
    expect(muscleOfNode('quads__rectus_femoris_r')).toBe('quads');
    expect(muscleOfNode('body__temporalis_l')).toBeNull();
    expect(muscleOfNode('plain')).toBeNull();
  });

  it('tells a skeleton node from a neutral muscle', () => {
    expect(isBoneNode('body__ribcage')).toBe(true);
    expect(isBoneNode('body__arm_bones_l')).toBe(true);
    expect(isBoneNode('body__pelvis_r')).toBe(true);
    expect(isBoneNode('body__temporalis_l')).toBe(false);
    expect(isBoneNode('quads__rectus_femoris_r')).toBe(false);
  });
});

describe('the committed model', () => {
  const model = readModel();

  it('names every mesh node <group>__<part>, with a known id or body as the group', () => {
    expect(model.names.length).toBeGreaterThan(100);
    const bad = model.names.filter((name) => !/^[a-z0-9_]+$/.test(name) || groupOfNode(name) === null || (groupOfNode(name) !== NEUTRAL_GROUP && !MODEL_IDS.includes(groupOfNode(name) as string)));
    expect(bad).toEqual([]);
    expect(new Set(model.names).size).toBe(model.names.length);
  });

  it('has at least one node for each of the 25 ids, or lists the id as absent', () => {
    const present = new Set(model.names.map(muscleOfNode));
    const missing = MODEL_IDS.filter((id) => !present.has(id) && !INTENTIONALLY_ABSENT.includes(id));
    expect(missing).toEqual([]);
  });

  it('keeps left and right apart and carries the skeleton as neutral body', () => {
    expect(model.names.some((name) => /^quads__.*_l$/.test(name))).toBe(true);
    expect(model.names.some((name) => /^quads__.*_r$/.test(name))).toBe(true);
    expect(model.names.filter(isBoneNode).length).toBeGreaterThanOrEqual(6);
  });

).test(name));
      expect(segments.length).toBeGreaterThanOrEqual(5);
    }
  });

  it('stays within the size budget and needs only the quantisation extension (no wasm decoder, so the CSP needs nothing extra)', () => {
    expect(model.bytes).toBeLessThan(4 * 1024 * 1024);
    expect(model.required).toEqual(['KHR_mesh_quantization']);
  });
});
