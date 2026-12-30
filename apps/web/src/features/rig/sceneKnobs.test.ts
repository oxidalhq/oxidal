// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import type { RigAudioAction, RigDocument } from '../../api';
import { readScenes, writeScenes } from '../../sceneFormat';
import { forEveryScene, sharedNote, withSceneKnobs } from './sceneKnobs';

const target = { kind: 'lv2', node: 'dirt', symbol: 'gain' } as const;
const scene = (id: string, controls: unknown[] = []) => ({
  id,
  name: id,
  gains: [],
  controls,
});
type Scenes = Parameters<typeof sharedNote>[0]['scenes'];
const control = (rows: unknown[]) => ({
  scenes: { scenes: rows } as unknown as Scenes,
  scene_knobs: [],
});

it('marks a change for every scene, and leaves an explicit scope alone', () => {
  const action = {
    kind: 'control',
    command: { session: 's', expected_revision: 1, target, value: 2 },
  } as RigAudioAction;
  expect(forEveryScene(action)).toMatchObject({
    command: { scope: 'all_scenes', value: 2 },
  });
  const shared = {
    kind: 'control',
    command: { scope: 'shared', value: 2 },
  } as RigAudioAction;
  expect(forEveryScene(shared)).toMatchObject({ command: { scope: 'shared' } });
  const scene = { kind: 'scene', command: {} } as RigAudioAction;
  expect(forEveryScene(scene)).toBe(scene);
});

it('writes each scene its own unsaved value before the chain is edited', () => {
  const manifest = {
    extensions: {},
    requiredExtensions: [],
  } as unknown as RigDocument['manifest'];
  writeScenes(manifest, {
    fade_ms: 15,
    branches: [],
    scenes: [
      scene('a', [{ node: 'dirt', symbol: 'gain', value: 0 }]),
      scene('b', [{ node: 'dirt', symbol: 'gain', value: 0 }]),
    ],
  } as never);
  const document = { manifest } as RigDocument;
  expect(withSceneKnobs(document, [])).toBe(document);
  const next = withSceneKnobs(document, [
    {
      target,
      values: [
        { scene: 'a', value: 3 },
        { scene: 'b', value: 0 },
      ],
    },
    {
      target: { kind: 'bypass', node: 'dirt' },
      values: [
        { scene: 'a', value: 0 },
        { scene: 'b', value: 1 },
      ],
    },
  ]);
  const saved = readScenes<{
    scenes: { controls: { value: number }[]; bypass: unknown[] }[];
  }>(next.manifest)!;
  expect(saved.scenes.map((s) => s.controls[0]!.value)).toEqual([3, 0]);
  expect(saved.scenes.map((s) => s.bypass)).toEqual([
    [{ node: 'dirt', value: false }],
    [{ node: 'dirt', value: true }],
  ]);
  // The opened preset itself is untouched.
  expect(
    readScenes<{ scenes: { controls: { value: number }[] }[] }>(manifest)!
      .scenes[0]!.controls[0]!.value,
  ).toBe(0);
});

it('says which knobs change every scene, and why', () => {
  const gain = { label: 'Gain', own: true };
  const bass = { label: 'Bass', own: false };
  const mid = { label: 'Mid', own: false };
  const some = control([scene('a')]);
  expect(sharedNote(some, [gain])).toBeNull();
  expect(sharedNote(some, [bass, mid])).toBe('These knobs change every scene.');
  expect(sharedNote(some, [gain, bass])).toBe('Bass changes every scene.');
  expect(sharedNote(some, [gain, bass, mid])).toBe(
    'Only Gain can differ between scenes.',
  );
  const full = control([
    scene(
      'a',
      Array.from({ length: 32 }, (_, i) => ({ node: 'n' + i, symbol: 'x' })),
    ),
  ]);
  expect(sharedNote(full, [bass, mid])).toBe(
    'Scenes already hold 32 knobs, the most a preset can save. Bass and Mid change every scene.',
  );
});
