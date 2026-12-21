// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import Ajv from 'ajv/dist/2020';
import { expect, it } from 'vitest';

import schema from '../../../docs/presets/manifest.schema.json';
import type { Lv2Plugin, Preset, RigDocument } from './api';
import { chainRoute } from './rigChain';
import { lv2Effect, type NativeDraft, sceneRig } from './rigDraft';
import { buildRoute } from './rigRoute';
import {
  addSceneEffect,
  branchEffects,
  copySceneTo,
  deleteScene,
  duplicateScene,
  keepScenes,
  LAST_SCENE,
  moveScene,
  removeSceneEffect,
  renameScene,
  retainActiveScene,
  sceneCopyPlan,
  scenePaths,
  setStompGroups,
  startScenes,
  updateScene,
  updateScenes,
} from './sceneEdit';
import { readScenes, scenesKey, STOMP_GROUPS } from './sceneFormat';

const validator = new Ajv({ strict: false }).compile(schema);
const port = (index: number, symbol: string, input: boolean, audio: boolean) =>
  ({
    index,
    symbol,
    input,
    output: !input,
    audio,
    control: !audio,
    integer: false,
    toggled: false,
    logarithmic: false,
    latency: false,
    ...(audio ? {} : { default: 0, minimum: -90, maximum: 24 }),
  }) as Lv2Plugin['ports'][number];
const mono: Lv2Plugin = {
  name: 'Mono gain',
  uri: 'urn:example:mono',
  unsupported: null,
  ports: [
    port(0, 'in', true, true),
    port(1, 'out', false, true),
    port(2, 'gain', true, false),
  ],
};
const stereo: Lv2Plugin = {
  name: 'Stereo hold',
  uri: 'urn:example:stereo',
  unsupported: null,
  ports: [
    port(0, 'in_l', true, true),
    port(1, 'in_r', true, true),
    port(2, 'out_l', false, true),
    port(3, 'out_r', false, true),
    port(4, 'level', true, false),
  ],
};
const preset: Preset = {
  sha256: 'a'.repeat(64),
  name: 'Tone',
  size_bytes: 100,
  framing: 'current',
  block_count: 0,
  embedded_bytes: 0,
  parameter_count: 0,
  playback_available: false,
};
const tone = (id: string, name: string): NativeDraft => ({
  id,
  kind: 'native',
  name,
  preset,
  source: { kind: 'original', preset: preset.sha256 },
});
const revision = 'r'.repeat(64);
function scenes(): RigDocument {
  const published = sceneRig(
    '68448a6d-0168-4fc8-b337-c12959165271',
    'Scenes',
    [tone('crunch', 'Crunch'), tone('fuzz', 'Fuzz')],
    'tone3000-plugin:' + 'a'.repeat(40),
    'preserve',
  );
  return {
    revision,
    manifest: JSON.parse(published.manifest_json),
  } as RigDocument;
}
const into = (manifest: RigDocument['manifest'], sum: string, port: number) =>
  manifest.oxidal!.graph.edges.find(
    (e) => e.to.node === sum && e.to.port === port,
  )!;

it('puts an effect after one scene only, keeping the scenes and the TONE3000 resources', () => {
  const document = scenes();
  const request = addSceneEffect(document, 'fuzz', lv2Effect(stereo));
  const manifest = JSON.parse(request.manifest_json) as RigDocument['manifest'];
  expect(validator(manifest), JSON.stringify(validator.errors)).toBe(true);
  const [effect] = manifest.oxidal!.lv2;
  expect(branchEffects(manifest.oxidal!.graph, 'fuzz')).toEqual([effect!.id]);
  expect(branchEffects(manifest.oxidal!.graph, 'crunch')).toEqual([]);
  // The fuzz branch now reaches the scene sums through the effect; crunch is as it was.
  expect(into(manifest, 'scene-left', 1).from.node).toBe(effect!.id);
  expect(into(manifest, 'scene-right', 1).from.node).toBe(effect!.id);
  expect(into(manifest, 'scene-left', 0).from.node).toBe('crunch');
  expect(manifest.extensions[scenesKey(manifest)!]).toEqual(
    document.manifest.extensions[scenesKey(document.manifest)!],
  );
  expect(request.resources).toEqual({
    'preset-0': { kind: 'bundle', revision, resource: 'preset-0' },
  });
  // The original is untouched.
  expect(document.manifest.oxidal!.lv2).toHaveLength(0);
});

it('keeps live knob values and puts several effects in order', () => {
  const first = lv2Effect(stereo);
  const one = addSceneEffect(scenes(), 'crunch', first);
  const document = {
    revision,
    manifest: JSON.parse(one.manifest_json),
  } as RigDocument;
  const id = document.manifest.oxidal!.lv2[0]!.id;
  const two = addSceneEffect(document, 'crunch', lv2Effect(mono), {
    [id]: { level: 3 },
  });
  const manifest = JSON.parse(two.manifest_json) as RigDocument['manifest'];
  expect(validator(manifest), JSON.stringify(validator.errors)).toBe(true);
  expect(manifest.oxidal!.lv2[0]!.controls.level).toBe(3);
  const order = branchEffects(manifest.oxidal!.graph, 'crunch');
  expect(order).toHaveLength(2);
  expect(order[0]).toBe(id);
});

it('removes an effect and its mono adapters, joining the branch back up', () => {
  const effect = lv2Effect(mono);
  const added = addSceneEffect(scenes(), 'fuzz', effect);
  const document = {
    revision,
    manifest: JSON.parse(added.manifest_json),
  } as RigDocument;
  expect(
    document.manifest.oxidal!.graph.nodes.some(
      (n) => n.id === `${effect.id}-mono`,
    ),
  ).toBe(true);
  const removed = removeSceneEffect(document, effect.id);
  const manifest = JSON.parse(removed.manifest_json) as RigDocument['manifest'];
  expect(validator(manifest), JSON.stringify(validator.errors)).toBe(true);
  expect(manifest.oxidal!.lv2).toHaveLength(0);
  expect(
    manifest.oxidal!.graph.nodes.some((n) => n.id.startsWith(effect.id)),
  ).toBe(false);
  expect(into(manifest, 'scene-left', 1)).toEqual(
    into(scenes().manifest as RigDocument['manifest'], 'scene-left', 1),
  );
  expect(into(manifest, 'scene-right', 1).from).toEqual({
    node: 'fuzz',
    port: 1,
  });
  expect(
    manifest.extensions['urn:oxidal:authoring']!.labels,
  ).not.toHaveProperty(effect.id);
});

it('refuses a node that is not a scene', () => {
  expect(() => addSceneEffect(scenes(), 'missing', lv2Effect(stereo))).toThrow(
    'cannot take an effect',
  );
});

it('retains the live cue after moving or editing a legacy scene with the same mix', () => {
  const document = scenes();
  const id = readScenes<{ scenes: { id: string }[] }>(document.manifest)!
    .scenes[1]!.id;
  for (const request of [
    moveScene(document, id, -1),
    updateScene(document, id, []),
  ]) {
    const manifest = JSON.parse(
      request.manifest_json,
    ) as RigDocument['manifest'];
    retainActiveScene(manifest, id);
    expect(validator(manifest), JSON.stringify(validator.errors)).toBe(true);
    expect(
      readScenes<{ initial_scene?: string }>(manifest)?.initial_scene,
    ).toBe(id);
    retainActiveScene(manifest, 'deleted');
    expect(
      readScenes<{ initial_scene?: string }>(manifest)?.initial_scene,
    ).toBe(id);
  }
});

it('updates one scene from the live mix and reopens on that routing', () => {
  const document = scenes();
  const extension = document.manifest.extensions[
    scenesKey(document.manifest)!
  ] as {
    scenes: {
      id: string;
      gains: { node: string; port: number; value: number }[];
    }[];
  };
  const scene = extension.scenes[1]!;
  const changed = scene.gains.map((gain) => ({
    ...gain,
    value: gain.value ? 0.25 : 0.75,
  }));
  const request = updateScene(document, scene.id, changed);
  const manifest = JSON.parse(request.manifest_json) as RigDocument['manifest'];
  expect(validator(manifest), JSON.stringify(validator.errors)).toBe(true);
  const next = manifest.extensions[scenesKey(manifest)!] as typeof extension;
  expect(next.scenes[1]!.gains).toEqual(changed);
  expect(next.scenes[0]).toEqual(extension.scenes[0]);
  for (const gain of changed)
    expect(
      manifest.oxidal!.graph.nodes.find((node) => node.id === gain.node)!
        .inputGains![gain.port],
    ).toBe(gain.value);
  expect(document.manifest.extensions[scenesKey(document.manifest)!]).toEqual(
    extension,
  );
});

it('saves several drafted scenes and starts only on the named one', () => {
  const document = scenes();
  type Extension = {
    scenes: {
      id: string;
      gains: { node: string; port: number; value: number }[];
    }[];
  };
  const extension = document.manifest.extensions[
    scenesKey(document.manifest)!
  ] as Extension;
  const [a, b] = extension.scenes;
  const draft = (scene: typeof a) =>
    scene!.gains.map((gain) => ({ ...gain, value: 0.5 }));
  const before = new Map(
    document.manifest.oxidal!.graph.nodes.map((n) => [
      n.id,
      [...(n.inputGains ?? [])],
    ]),
  );
  const request = updateScenes(
    document,
    { [a!.id]: draft(a), [b!.id]: draft(b) },
    undefined,
  );
  const manifest = JSON.parse(request.manifest_json) as RigDocument['manifest'];
  expect(validator(manifest), JSON.stringify(validator.errors)).toBe(true);
  const next = manifest.extensions[scenesKey(manifest)!] as Extension;
  expect(next.scenes[0]!.gains).toEqual(draft(a));
  expect(next.scenes[1]!.gains).toEqual(draft(b));
  for (const node of manifest.oxidal!.graph.nodes)
    expect(node.inputGains ?? []).toEqual(before.get(node.id));
  expect(() => updateScenes(document, {}, undefined)).toThrow(
    'no scene updates',
  );
});

it('saves a new scene from the live mix with its own id, beside the others', () => {
  const document = scenes();
  const extension = document.manifest.extensions[
    scenesKey(document.manifest)!
  ] as {
    scenes: {
      id: string;
      name: string;
      gains: { node: string; port: number; value: number }[];
    }[];
  };
  const gains = extension.scenes[0]!.gains.map((g) => ({ ...g, value: 0.5 }));
  const request = updateScenes(document, {}, undefined, {}, undefined, [
    { id: 'scene-new', name: '  Lead + clean ', gains },
  ]);
  const manifest = JSON.parse(request.manifest_json) as RigDocument['manifest'];
  expect(validator(manifest), JSON.stringify(validator.errors)).toBe(true);
  const next = manifest.extensions[scenesKey(manifest)!] as typeof extension;
  expect(next.scenes.map((s) => s.id)).toEqual([
    ...extension.scenes.map((s) => s.id),
    'scene-new',
  ]);
  expect(next.scenes.at(-1)).toEqual({
    id: 'scene-new',
    name: 'Lead + clean',
    gains,
  });
  expect(() =>
    updateScenes(document, {}, undefined, {}, undefined, [
      { id: extension.scenes[0]!.id, name: 'x', gains },
    ]),
  ).toThrow('already exists');
  expect(() =>
    updateScenes(document, {}, undefined, {}, undefined, [
      { id: 'scene-x', name: ' ', gains },
    ]),
  ).toThrow('name');
});

type Ext = {
  fade_ms: number;
  scenes: {
    id: string;
    name: string;
    gains: { node: string; port: number; value: number }[];
    controls?: { node: string; symbol: string; value: number }[];
  }[];
};
/** A preset with one effect and a gain the scenes switch. */
function lv2Scenes(
  name = 'Lead',
  effects = ['echo'],
  controls?: Record<string, number>,
): RigDocument {
  const chain = ['in', ...effects, 'scene-gain', 'out'];
  return {
    revision: `${name.toLowerCase()}`.padEnd(64, '0'),
    manifest: {
      format: 'oxidal.preset',
      formatVersion: 1,
      id: '4b6c6a52-0d4e-4c55-9d5a-7f0e3f1a2b3c',
      name,
      tone3000: { instances: [] },
      oxidal: {
        graph: {
          nodes: [
            { id: 'in', kind: 'input', audioInputs: 0, audioOutputs: 1 },
            ...effects.map((id) => ({
              id,
              kind: 'lv2' as const,
              instance: id,
              audioInputs: 1,
              audioOutputs: 1,
            })),
            {
              id: 'scene-gain',
              kind: 'gain',
              audioInputs: 1,
              audioOutputs: 1,
              inputGains: [1],
            },
            { id: 'out', kind: 'output', audioInputs: 1, audioOutputs: 0 },
          ],
          edges: chain.slice(1).map((to, i) => ({
            from: { node: chain[i]!, port: 0 },
            to: { node: to, port: 0 },
          })),
        },
        lv2: effects.map((id) => ({
          id,
          pluginUri: 'urn:example:mono',
          controls: { gain: 0, ...controls },
          assets: [],
          requiredFeatures: [],
        })),
        recall: { tails: 'cut' },
      },
      resources: [],
      extensions: {
        'urn:oxidal:gain:1': {},
        'urn:oxidal:authoring': { labels: { echo: 'Echo' } },
        'urn:oxidal:scenes:1': {
          fade_ms: 10,
          scenes: [
            {
              id: 'clean',
              name: 'Clean',
              gains: [{ node: 'scene-gain', port: 0, value: 1 }],
            },
            {
              id: 'lead',
              name: 'Lead',
              gains: [{ node: 'scene-gain', port: 0, value: 0.5 }],
            },
          ],
        },
      },
      requiredExtensions: ['urn:oxidal:gain:1', 'urn:oxidal:scenes:1'],
    },
  } as unknown as RigDocument;
}
const extOf = (request: { manifest_json: string }) =>
  readScenes(JSON.parse(request.manifest_json)) as Ext;

it('saves version-3 bypass without leaking the active scene and preserves copy, duplicate and deletion', () => {
  const document = lv2Scenes('Lead', ['echo'], { gain: -3 });
  const saved = JSON.parse(
    updateScenes(
      document,
      {},
      'lead',
      {},
      undefined,
      [],
      {},
      {
        lead: [{ node: 'echo', value: true }],
      },
    ).manifest_json,
  ) as RigDocument['manifest'];
  expect(saved.requiredExtensions).toContain('urn:oxidal:scenes:3');
  const definition = readScenes<{
    scenes: { id: string; bypass: { node: string; value: boolean }[] }[];
  }>(saved)!;
  expect(definition.scenes.map((s) => s.bypass)).toEqual([
    [{ node: 'echo', value: false }],
    [{ node: 'echo', value: true }],
  ]);
  expect(saved.oxidal!.graph.nodes.find((n) => n.id === 'echo')!.bypassed).toBe(
    true,
  );
  const source = { revision: document.revision, manifest: saved };
  const duplicate = JSON.parse(
    duplicateScene(source, 'lead').publish.manifest_json,
  );
  expect(
    readScenes<typeof definition>(duplicate)!.scenes.filter(
      (s) => s.bypass[0]!.value,
    ),
  ).toHaveLength(2);
  const deleted = JSON.parse(
    deleteScene(source, 'clean', 'clean').manifest_json,
  );
  expect(
    deleted.oxidal.graph.nodes.find((n: { id: string }) => n.id === 'echo')
      .bypassed,
  ).toBe(true);
  const target = lv2Scenes('Twin', ['echo']);
  const copied = JSON.parse(copySceneTo(source, 'lead', target).manifest_json);
  const copiedScenes = readScenes<typeof definition>(copied)!.scenes;
  expect(copiedScenes.map((s) => s.bypass)).toEqual([
    [{ node: 'echo', value: false }],
    [{ node: 'echo', value: false }],
    [{ node: 'echo', value: true }],
  ]);
  expect(target.manifest.extensions['urn:oxidal:scenes:3']).toBeUndefined();
});

it('renames, moves, duplicates and deletes scenes by id', () => {
  const document = lv2Scenes();
  const renamed = extOf(renameScene(document, 'lead', '  Solo '));
  expect(renamed.scenes.map((s) => [s.id, s.name])).toEqual([
    ['clean', 'Clean'],
    ['lead', 'Solo'],
  ]);
  // Moving keeps each scene's id, so MIDI bindings follow the scene.
  const moved = extOf(moveScene(document, 'lead', -1));
  expect(moved.scenes.map((s) => s.id)).toEqual(['lead', 'clean']);
  expect(() => moveScene(document, 'lead', 1)).toThrow('already the last');
  const { publish, id } = duplicateScene(document, 'clean');
  const duplicated = extOf(publish);
  expect(duplicated.scenes.map((s) => s.name)).toEqual([
    'Clean',
    'Clean copy',
    'Lead',
  ]);
  expect(duplicated.scenes[1]!.id).toBe(id);
  expect(duplicated.scenes[1]!.gains).toEqual(duplicated.scenes[0]!.gains);
  // Deleting the playing scene reopens on its neighbour's mix.
  const deleted = JSON.parse(
    deleteScene(document, 'clean', 'clean').manifest_json,
  );
  expect(
    deleted.extensions[scenesKey(deleted)!].scenes.map(
      (s: { id: string }) => s.id,
    ),
  ).toEqual(['lead']);
  expect(
    deleted.oxidal.graph.nodes.find(
      (n: { id: string }) => n.id === 'scene-gain',
    ).inputGains,
  ).toEqual([0.5]);
  const single = JSON.parse(
    deleteScene(document, 'clean', undefined).manifest_json,
  );
  expect(() =>
    deleteScene(
      { revision: document.revision, manifest: single },
      'lead',
      undefined,
    ),
  ).toThrow(LAST_SCENE);
});

it('Copy to preset copies exactly with the same blocks and lists what is skipped otherwise', () => {
  const lead = lv2Scenes('Lead');
  const twin = lv2Scenes('Twin');
  expect(sceneCopyPlan(lead, 'lead', twin)).toEqual({
    exact: true,
    skipped: [],
    kept: [],
  });
  const request = copySceneTo(lead, 'lead', twin);
  expect(request.source).toEqual({ kind: 'rig', id: twin.revision });
  const copied = extOf(request);
  expect(copied.scenes.at(-1)!.name).toBe('Lead');
  expect(copied.scenes.at(-1)!.gains).toEqual([
    { node: 'scene-gain', port: 0, value: 0.5 },
  ]);
  expect(copied.scenes.at(-1)!.id).not.toBe('lead');
  // The source scene sets the echo's level; Crunch has no echo.
  const withControls = JSON.parse(
    updateScenes(lead, {}, 'lead', {}, undefined, [], {
      lead: [{ node: 'echo', symbol: 'gain', value: -6 }],
    }).manifest_json,
  );
  const source = { revision: lead.revision, manifest: withControls };
  const crunch = lv2Scenes('Crunch', []);
  const plan = sceneCopyPlan(source, 'lead', crunch);
  expect(plan.exact).toBe(false);
  expect(plan.skipped).toEqual([
    "Crunch has no 'Echo' block: its Gain setting is skipped.",
  ]);
  // The saved scenes set an effect setting, so they are version 2.
  expect(withControls.extensions['urn:oxidal:scenes:2']).toBeDefined();
  expect(withControls.requiredExtensions).toContain('urn:oxidal:scenes:2');
  const into = extOf(copySceneTo(source, 'lead', crunch));
  expect(into.scenes.at(-1)!.controls).toBeUndefined();
  expect(into.scenes.at(-1)!.gains[0]!.value).toBe(0.5);
});

it('scene controls: every scene carries the same set, added scenes too, and the start scene sets the effect', () => {
  const document = lv2Scenes('Lead', ['echo'], { gain: -3 });
  const request = updateScenes(
    document,
    {},
    'lead',
    { echo: { gain: 2 } },
    undefined,
    [
      {
        id: 'scene-new',
        name: 'Wash',
        gains: [{ node: 'scene-gain', port: 0, value: 0.25 }],
      },
    ],
    { lead: [{ node: 'echo', symbol: 'gain', value: 4 }] },
  );
  const manifest = JSON.parse(request.manifest_json);
  const scenes = (manifest.extensions[scenesKey(manifest)!] as Ext).scenes;
  expect(scenes.map((s) => s.controls)).toEqual([
    [{ node: 'echo', symbol: 'gain', value: -3 }],
    [{ node: 'echo', symbol: 'gain', value: 4 }],
    [{ node: 'echo', symbol: 'gain', value: -3 }],
  ]);
  expect(manifest.oxidal.lv2[0].controls.gain).toBe(4);
  // A chain rebuild without the echo drops its scene settings.
  const rebuilt = keepScenes(
    { revision: document.revision, manifest },
    {
      manifest_json: JSON.stringify(lv2Scenes('Lead', []).manifest),
      resources: {},
    },
  );
  const kept = extOf(rebuilt);
  expect(kept.scenes.every((s) => s.controls === undefined)).toBe(true);
});

/* Presets with scene lanes: one TONE3000 path per scene. */
const other: Preset = { ...preset, sha256: 'b'.repeat(64), name: 'Other' };
function lanes(
  tails: 'cut' | 'preserve',
  tones: NativeDraft[] = [
    tone('crunch', 'Crunch'),
    {
      ...tone('fuzz', 'Fuzz'),
      preset: other,
      source: { kind: 'original', preset: other.sha256 },
    },
    tone('lead', 'Lead'),
  ],
  name = 'Scenes',
): RigDocument {
  const published = sceneRig(
    '68448a6d-0168-4fc8-b337-c12959165271',
    name,
    tones,
    'tone3000-plugin:' + 'a'.repeat(40),
    tails,
  );
  return {
    revision: name.toLowerCase().padEnd(64, '0'),
    manifest: JSON.parse(published.manifest_json),
  } as RigDocument;
}
const after = (document: RigDocument, request: { manifest_json: string }) =>
  ({
    revision: document.revision,
    manifest: JSON.parse(request.manifest_json),
  }) as RigDocument;

for (const tails of ['cut', 'preserve'] as const)
  it(`deleting a scene removes its own path, and keeps a path another scene uses (${tails})`, () => {
    // Fuzz has an effect of its own and a scene setting on it.
    const base = after(
      lanes(tails),
      addSceneEffect(lanes(tails), 'fuzz', {
        ...lv2Effect(stereo),
        id: 'echo',
        name: 'Echo',
      }),
    );
    const symbol = Object.keys(base.manifest.oxidal!.lv2[0]!.controls)[0]!;
    const document = after(
      base,
      updateScenes(base, {}, 'crunch', {}, undefined, [], {
        fuzz: [{ node: 'echo', symbol, value: 1 }],
      }),
    );
    const request = deleteScene(document, 'fuzz', 'crunch');
    const manifest = JSON.parse(
      request.manifest_json,
    ) as RigDocument['manifest'];
    expect(validator(manifest), JSON.stringify(validator.errors)).toBe(true);
    const ext = manifest.extensions[scenesKey(manifest)!] as Ext & {
      branches: {
        id: string;
        gains: { node: string; port: number; value: number }[];
      }[];
    };
    expect(ext.scenes.map((s) => s.id)).toEqual(['crunch', 'lead']);
    expect(ext.branches.map((b) => b.id)).toEqual(['crunch', 'lead']);
    // Nothing of the path stays loaded: tone, effect, gates, resource, labels.
    const ids = manifest.oxidal!.graph.nodes.map((n) => n.id);
    expect(ids).not.toContain('fuzz');
    expect(ids).not.toContain('echo');
    expect(ids.filter((id) => id.startsWith('scene-feed-'))).toHaveLength(
      tails === 'preserve' ? 4 : 0,
    );
    expect(manifest.tone3000.instances.map((i) => i.id)).toEqual([
      'crunch',
      'lead',
    ]);
    expect(manifest.oxidal!.lv2).toEqual([]);
    expect(manifest.resources.map((r) => r.sha256)).toEqual([preset.sha256]);
    expect(Object.keys(request.resources)).toEqual(
      manifest.resources.map((r) => r.id),
    );
    expect(JSON.stringify(manifest.extensions)).not.toContain('fuzz');
    expect(ext.scenes.every((s) => s.controls === undefined)).toBe(true);
    // The two scenes left are a two-path split again, each opening its own path.
    expect(chainRoute(manifest.oxidal!.graph)).toMatchObject([
      { branches: [['crunch'], ['lead']] },
    ]);
    expect(ext.scenes.map((s) => scenePaths(s, ext.branches))).toEqual([
      [0],
      [1],
    ]);
    for (const sum of ['scene-left', 'scene-right']) {
      expect(into(manifest, sum, 0).from.node).toBe('crunch');
      expect(into(manifest, sum, 1).from.node).toBe('lead');
      expect(
        manifest.oxidal!.graph.nodes.find((n) => n.id === sum)!.audioInputs,
      ).toBe(2);
    }
    // A duplicate opens the path of the scene it came from, so the path stays
    // when either of them is deleted, and goes with the last one.
    const { publish: copied, id } = duplicateScene(document, 'fuzz');
    const twice = after(document, copied);
    const twiceExt = twice.manifest.extensions[
      scenesKey(twice.manifest)!
    ] as typeof ext;
    expect(
      scenePaths(
        twiceExt.scenes.find((s) => s.id === id)!,
        twiceExt.branches,
      ),
    ).toEqual([1]);
    const kept = after(twice, deleteScene(twice, 'fuzz', undefined));
    expect(validator(kept.manifest), JSON.stringify(validator.errors)).toBe(
      true,
    );
    expect(kept.manifest.oxidal!.graph.nodes.map((n) => n.id)).toContain(
      'fuzz',
    );
    const gone = JSON.parse(deleteScene(kept, id, id).manifest_json);
    expect(
      gone.oxidal.graph.nodes.map((n: { id: string }) => n.id),
    ).not.toContain('fuzz');
    // Deleting the playing scene starts the preset on its neighbour's path.
    const open = (m: RigDocument['manifest'], branch: number) =>
      (m.extensions[scenesKey(m)!] as typeof ext).branches[branch]!.gains.map(
        (g) =>
          m.oxidal!.graph.nodes.find((n) => n.id === g.node)!.inputGains![
            g.port
          ],
      );
    expect(open(gone, 1)).toEqual([1, 1]);
    expect(open(gone, 0)).toEqual([0, 0]);
  });

it('keeps the path when a split would be left with one', () => {
  const document = lanes('cut', [
    tone('crunch', 'Crunch'),
    tone('fuzz', 'Fuzz'),
  ]);
  const manifest = JSON.parse(
    deleteScene(document, 'fuzz', 'fuzz').manifest_json,
  ) as RigDocument['manifest'];
  expect(validator(manifest), JSON.stringify(validator.errors)).toBe(true);
  expect(manifest.oxidal!.graph.nodes.map((n) => n.id)).toContain('fuzz');
});

it('Copy to preset compares what the paths are, names them, and refuses when nothing is shared', () => {
  const fuzzy = (id: string, label: string, p: Preset): NativeDraft => ({
    ...tone(id, label),
    preset: p,
    source: { kind: 'original', preset: p.sha256 },
  });
  const source = lanes('cut', [tone('a', 'Crunch'), tone('b', 'Solo')], 'Mine');
  // Same node names (scene-left, scene-right), entirely different tones.
  const strangers = lanes(
    'cut',
    [fuzzy('a', 'Glass', other), fuzzy('b', 'Wall', other)],
    'Other',
  );
  const plan = sceneCopyPlan(source, 'b', strangers);
  expect(plan.exact).toBe(false);
  expect(plan.refused).toBe(
    "'Solo' cannot be copied to Other: the two presets have no paths or effects in common.",
  );
  expect(plan.skipped).toEqual([
    "The 'Crunch' path is a different sound in Other: its level is skipped.",
    "The 'Solo' path is a different sound in Other: its level is skipped.",
  ]);
  expect(() => copySceneTo(source, 'b', strangers)).toThrow(plan.refused);
  // The same tones under the same names copy exactly.
  const twin = lanes('cut', [tone('a', 'Crunch'), tone('b', 'Solo')], 'Twin');
  expect(sceneCopyPlan(source, 'b', twin)).toEqual({
    exact: true,
    skipped: [],
    kept: [],
  });
  // One shared tone: its level copies, the other path keeps the target's own.
  const half = lanes(
    'cut',
    [tone('a', 'Crunch'), fuzzy('b', 'Wall', other)],
    'Half',
  );
  const partly = sceneCopyPlan(source, 'b', half);
  expect(partly.refused).toBeUndefined();
  expect(partly.skipped).toEqual([
    "The 'Solo' path is a different sound in Half: its level is skipped.",
  ]);
  expect(partly.kept).toEqual(["The 'Wall' path keeps Half's own level."]);
  const copied = extOf(copySceneTo(source, 'b', half)).scenes.at(-1)!;
  // Crunch off as in the source scene; Wall as Half's graph has it (off).
  expect(copied.gains.map((g) => g.value)).toEqual([0, 0, 0, 0]);
  // No message shows a node id.
  expect(JSON.stringify([plan, partly])).not.toMatch(/scene-(left|right)/);
  // A third path the target lacks is named, not numbered by a raw id.
  const three = lanes('cut');
  expect(sceneCopyPlan(three, 'lead', twin).skipped).toContain(
    "Twin has no 'Lead' path: its level is skipped.",
  );
});

it('Copy to preset names settings by their label and named values, never their symbol', () => {
  const lead = lv2Scenes('Lead', ['echo'], { delay_mode: 0, sync_on: 0 });
  const source = {
    revision: lead.revision,
    manifest: JSON.parse(
      updateScenes(lead, {}, 'lead', {}, undefined, [], {
        clean: [
          { node: 'echo', symbol: 'delay_mode', value: 0 },
          { node: 'echo', symbol: 'sync_on', value: 0 },
        ],
        lead: [
          { node: 'echo', symbol: 'delay_mode', value: 2 },
          { node: 'echo', symbol: 'sync_on', value: 1 },
        ],
      }).manifest_json,
    ),
  };
  const plugins = [
    {
      uri: 'urn:example:mono',
      name: 'Echo',
      ports: [
        {
          index: 0,
          symbol: 'delay_mode',
          audio: false,
          control: true,
          input: true,
          output: false,
          integer: true,
          toggled: false,
          logarithmic: false,
          latency: false,
          minimum: 0,
          maximum: 2,
          scale_points: [
            { value: 0, label: 'Mono' },
            { value: 2, label: 'Ping-pong' },
          ],
        },
        {
          index: 1,
          symbol: 'sync_on',
          audio: false,
          control: true,
          input: true,
          output: false,
          integer: true,
          toggled: true,
          logarithmic: false,
          latency: false,
          minimum: 0,
          maximum: 1,
        },
      ],
    },
  ] as Lv2Plugin[];
  const crunch = lv2Scenes('Crunch', []);
  expect(sceneCopyPlan(source, 'lead', crunch, plugins).skipped).toEqual([
    "Crunch has no 'Echo' block: its Delay mode (Ping-pong) setting is skipped.",
    "Crunch has no 'Echo' block: its Sync on (On) setting is skipped.",
  ]);
  // Without the effects catalog the label alone is shown.
  expect(sceneCopyPlan(source, 'lead', crunch).skipped).toEqual([
    "Crunch has no 'Echo' block: its Delay mode setting is skipped.",
    "Crunch has no 'Echo' block: its Sync on setting is skipped.",
  ]);
  // A twin whose scenes set no effect settings keeps its own, by label.
  const twin = lv2Scenes('Twin', ['echo'], { delay_mode: 0, sync_on: 0 });
  const plan = sceneCopyPlan(source, 'lead', twin, plugins);
  expect(plan.skipped).toEqual([
    "Twin's scenes do not change 'Echo' Delay mode (Ping-pong): it is skipped.",
    "Twin's scenes do not change 'Echo' Sync on (On): it is skipped.",
  ]);
  expect(plan.skipped.join(' ')).not.toMatch(/delay_mode|sync_on/);
  const back = sceneCopyPlan(twin, 'lead', source, plugins);
  expect(back.kept).toEqual([
    "'Echo' keeps Lead's own Delay mode setting.",
    "'Echo' keeps Lead's own Sync on setting.",
  ]);
});

it('saves native block scene states from immutable defaults and preserves them through rename, duplicate, move and copy', () => {
  const document = scenes();
  const before = JSON.stringify(document);
  const baseline = { node: 'crunch', block: 'pedal:1', value: true };
  const request = updateScenes(
    document,
    {},
    'fuzz',
    {},
    undefined,
    [],
    {},
    {},
    {},
    [],
    { fuzz: [{ ...baseline, value: false }] },
    [baseline],
  );
  const saved: RigDocument = {
    revision,
    manifest: JSON.parse(request.manifest_json),
  };
  expect(scenesKey(saved.manifest)).toBe('urn:oxidal:scenes:5');
  const definition = readScenes<{
    initial_scene: string;
    scenes: { id: string; native_bypass: (typeof baseline)[] }[];
  }>(saved.manifest)!;
  expect(definition.initial_scene).toBe('fuzz');
  expect(definition.scenes.map((scene) => scene.native_bypass)).toEqual([
    [baseline],
    [{ ...baseline, value: false }],
  ]);
  expect(JSON.stringify(document)).toBe(before);
  const renamed: RigDocument = {
    revision,
    manifest: JSON.parse(renameScene(saved, 'fuzz', 'Solo').manifest_json),
  };
  const duplicated = duplicateScene(renamed, 'fuzz');
  const moved: RigDocument = {
    revision,
    manifest: JSON.parse(
      moveScene(
        { revision, manifest: JSON.parse(duplicated.publish.manifest_json) },
        duplicated.id,
        -1,
      ).manifest_json,
    ),
  };
  const movedRows = readScenes<typeof definition>(moved.manifest)!;
  expect(
    movedRows.scenes.find((scene) => scene.id === duplicated.id)?.native_bypass,
  ).toEqual([{ ...baseline, value: false }]);
  const copied = copySceneTo(saved, 'fuzz', renamed);
  expect(
    readScenes<typeof definition>(JSON.parse(copied.manifest_json))!.scenes.at(
      -1,
    )!.native_bypass,
  ).toEqual([{ ...baseline, value: false }]);
  expect(
    validator(JSON.parse(copied.manifest_json)),
    JSON.stringify(validator.errors),
  ).toBe(true);
});

it('prepares a shared stomp group in every scene while retaining existing bypass choices', () => {
  const source = lv2Scenes('Combo', ['echo', 'bloom', 'drive']);
  const warm = updateScenes(
    source,
    {},
    undefined,
    {},
    undefined,
    [],
    {},
    {
      lead: [
        { node: 'drive', value: true },
        { node: 'echo', value: true },
      ],
    },
  );
  const original = JSON.parse(warm.manifest_json) as RigDocument['manifest'];
  const group = { id: 'wet', name: 'Wet', nodes: ['echo', 'bloom'] };
  const saved = JSON.parse(
    setStompGroups({ ...source, manifest: original }, [group], {}, 'Combo')
      .manifest_json,
  ) as RigDocument['manifest'];
  expect(saved.extensions[STOMP_GROUPS]).toEqual({ groups: [group] });
  expect(saved.requiredExtensions).toContain(STOMP_GROUPS);
  const values = (manifest: RigDocument['manifest']) =>
    readScenes<{
      scenes: { id: string; bypass: { node: string; value: boolean }[] }[];
    }>(manifest)!.scenes.map((s) =>
      Object.fromEntries(s.bypass.map((b) => [b.node, b.value])),
    );
  expect(values(saved)).toEqual(
    values(original).map((v) => ({ ...v, bloom: false })),
  );
  for (const remaining of [['bloom', 'echo'], ['bloom'], []]) {
    const rebuilt = JSON.parse(
      keepScenes(
        { ...source, manifest: saved },
        {
          manifest_json: JSON.stringify(
            lv2Scenes('Combo', [...remaining, 'drive']).manifest,
          ),
          resources: {},
        },
      ).manifest_json,
    ) as RigDocument['manifest'];
    expect(rebuilt.extensions[STOMP_GROUPS]?.groups ?? []).toEqual(
      remaining.length
        ? [
            {
              ...group,
              nodes: group.nodes.filter((n) => remaining.includes(n)),
            },
          ]
        : [],
    );
  }
  const removed = JSON.parse(
    setStompGroups({ ...source, manifest: saved }, [], {}, 'Combo')
      .manifest_json,
  ) as RigDocument['manifest'];
  expect(removed.requiredExtensions).not.toContain(STOMP_GROUPS);
  expect(values(removed)).toEqual(values(saved));
});

it('starts independent scenes on the current sound and preserves the source', () => {
  const effect = (id: string) => ({ ...lv2Effect(stereo), id });
  const route = buildRoute(
    '68448a6d-0168-4fc8-b337-c12959165271',
    'Stage',
    [
      effect('echo'),
      {
        kind: 'split',
        split: 'split',
        merge: 'join',
        gains: [0.5, 1],
        branches: [[effect('bloom')], [effect('motion')]],
      },
    ],
    'default',
  );
  const doc: RigDocument = {
    revision,
    manifest: JSON.parse(route.manifest_json),
  };
  const result = startScenes(
    doc,
    [' Clean ', 'Solo'],
    { echo: { level: 0.35 } },
    'Stage',
  );
  const next = JSON.parse(result.manifest_json) as RigDocument['manifest'];
  expect(validator(next), JSON.stringify(validator.errors)).toBe(true);
  expect(next.oxidal!.graph).toEqual(doc.manifest.oxidal!.graph);
  expect(next.oxidal!.lv2[0]!.controls.level).toBe(0.35);
  expect(readScenes(doc.manifest)).toBeUndefined();
  const definition = readScenes<{
    scenes: { id: string; name: string; bypass: unknown[] }[];
    initial_scene: string;
  }>(next)!;
  expect(definition.scenes.map((s) => s.name)).toEqual(['Clean', 'Solo']);
  expect(definition.initial_scene).toBe(definition.scenes[0]!.id);
  expect(definition.scenes[0]!.id).not.toBe(definition.scenes[1]!.id);
  for (const scene of definition.scenes)
    expect(scene.bypass).toContainEqual({ node: 'bloom', value: false });
  expect(() => startScenes(doc, ['Solo', ' solo '], {}, 'Stage')).toThrow(
    'different name',
  );
  expect(() =>
    startScenes({ ...doc, manifest: next }, ['Other'], {}, 'Stage'),
  ).toThrow('already');
});

it('keeps Solo active after saving a block toggle on a new two-scene rig', () => {
  const base = buildRoute(
    crypto.randomUUID(),
    'Stage',
    [{ ...lv2Effect(stereo), id: 'bloom' }],
    'default',
  );
  const started = startScenes(
    { revision, manifest: JSON.parse(base.manifest_json) },
    ['Clean', 'Solo'],
    {},
    'Stage',
  );
  const document: RigDocument = {
    revision,
    manifest: JSON.parse(started.manifest_json),
  };
  type Definition = {
    initial_scene: string;
    scenes: { id: string; bypass: { node: string; value: boolean }[] }[];
  };
  const definition = readScenes<Definition>(document.manifest)!;
  const solo = definition.scenes[1]!.id;
  const saved = updateScenes(
    document,
    {},
    solo,
    {},
    undefined,
    [],
    {},
    {
      [solo]: [{ node: 'bloom', value: true }],
    },
  );
  const manifest = JSON.parse(saved.manifest_json) as RigDocument['manifest'];
  const next = readScenes<Definition>(manifest)!;
  expect(next.initial_scene).toBe(solo);
  expect(
    next.scenes.map((s) => s.bypass.find((b) => b.node === 'bloom')?.value),
  ).toEqual([false, true]);
  expect(
    manifest.oxidal!.graph.nodes.find((n) => n.id === 'bloom')!.bypassed,
  ).toBe(true);
  expect(definition.initial_scene).toBe(definition.scenes[0]!.id);
  expect(validator(manifest)).toBe(true);
});
