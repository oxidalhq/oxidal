// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { beforeEach, expect, it, vi } from 'vitest';

import { type Lv2Plugin, rigDocument, voiceCaptures } from '../../api';
import { allFactoryRecipes } from '../../factoryCatalog';
import { buildFactoryRecipe, factoryRoles } from '../../factoryRecipes';
import { factoryVoices } from '../../factoryVoices';
import catalog from '../../fixtures/factory-lv2.json';
import type {
  RigDocument,
  RigEntry,
  VoiceCapture,
} from '../../generated/contract';
import { stageBank } from './stageBank';

vi.mock('../../api', () => ({ rigDocument: vi.fn(), voiceCaptures: vi.fn() }));

const captures: VoiceCapture[] = [];
const documents = new Map<string, RigDocument>();

function fixture(id: string, revision = id): RigEntry {
  const recipe = allFactoryRecipes.find((r) => r.id === id)!;
  const sources = Object.fromEntries(
    factoryRoles(recipe).map((role) => {
      const c = factoryVoices[role].captures[0]!;
      const sha256 = (captures.length + 1).toString(16).padStart(64, '0');
      const capture: VoiceCapture = {
        tone_id: c.tone,
        model_id: c.model ?? 1,
        source: {
          preset: {
            sha256,
            name: role,
            size_bytes: 100,
            framing: 'current',
            block_count: 1,
            embedded_bytes: 20,
            parameter_count: 1,
            playback_available: true,
          },
          source: { kind: 'original', preset: sha256 },
        },
      };
      captures.push(capture);
      return [role, capture.source];
    }),
  );
  const { manifest_json } = buildFactoryRecipe(
    recipe,
    catalog as Lv2Plugin[],
    sources,
    'arm64',
  );
  const manifest: RigDocument['manifest'] = JSON.parse(manifest_json);
  documents.set(revision, { manifest, revision });
  return {
    id,
    name: manifest.name,
    revision,
    origin: 'oxidal_example',
    topology: 'scenes',
    native_instances: manifest.tone3000.instances.length,
    lv2_instances: manifest.oxidal!.lv2.length,
  };
}

beforeEach(() => {
  captures.length = 0;
  documents.clear();
  vi.mocked(voiceCaptures).mockResolvedValue({ captures });
  vi.mocked(rigDocument).mockImplementation(async (id) => documents.get(id)!);
});

it('fills eight pages of four distinct four-scene recipes with the blues stack first', async () => {
  const pages = await stageBank([], []);
  const rigs = pages.flatMap((p) =>
    p.slots.map((slot) =>
      fixture(allFactoryRecipes.find((r) => r.name === slot.name)!.id),
    ),
  );
  const verified = await stageBank([...rigs].reverse(), []);
  expect(verified).toHaveLength(8);
  expect(verified.every((p) => p.slots.length === 4)).toBe(true);
  const slots = verified.flatMap((p) => p.slots);
  expect(slots.map((s) => s.revision)).toEqual(rigs.map((r) => r.revision));
  expect(new Set(slots.map((s) => s.revision)).size).toBe(32);
  expect(slots[0]).toMatchObject({
    revision: 'CR-02',
    opening: 'Glass Clean',
    down: true,
  });
  expect(slots[8]).toMatchObject({
    revision: 'ST-07',
    opening: 'Thick',
    down: true,
  });
  for (const rig of rigs) {
    const recipe = allFactoryRecipes.find((r) => r.id === rig.id)!;
    const pedals = documents.get(rig.id)!.manifest.oxidal!.lv2;
    expect(pedals.length).toBeGreaterThan(0);
    expect(
      pedals.every((p) => p.pluginUri.startsWith('urn:oxidal:plugin:')),
    ).toBe(true);
    expect(
      factoryRoles(recipe).some((role) => factoryVoices[role].gain === 'drive'),
    ).toBe(false);
  }
});

it('leaves gaps for an unverified capture, flagged factory preset, personal copy or old graph', async () => {
  const rig = fixture('CR-02');
  const old = fixture('ST-07');
  const example = fixture('RK-04');
  const mine = fixture('CL-06');
  captures[0]!.source.preset.factory = true;
  documents.get('ST-07')!.manifest.oxidal!.lv2 = [];
  documents.get('RK-04')!.manifest.resources[0]!.sha256 = 'f'.repeat(64);
  const pages = await stageBank(
    [rig, old, example, { ...mine, origin: 'mine' }, fixture('MT-24')],
    [{ id: 'slot', revision: 'MT-24', pinned: true }],
  );
  expect(pages[0]!.slots.map((s) => s.entry)).toEqual([
    undefined,
    undefined,
    undefined,
    'slot',
  ]);
  expect(pages.flatMap((p) => p.slots).filter((s) => s.revision)).toHaveLength(
    1,
  );
});

it('excludes unregistered source files even when all the expected captures are present', async () => {
  const rig = fixture('CR-02');
  documents.get('CR-02')!.manifest.resources.push({
    id: 'other',
    kind: 'tone3000-source',
    path: 'other.t3kpreset',
    bytes: 100,
    sha256: 'f'.repeat(64),
  });
  expect((await stageBank([rig], []))[0]!.slots[0]!.revision).toBeUndefined();
});

it('never guesses between versions and respects a specific saved bank entry', async () => {
  const rigs = [fixture('CR-02', 'first'), fixture('CR-02', 'second')];
  expect((await stageBank(rigs, []))[0]!.slots[0]).toMatchObject({
    ambiguous: true,
    revision: undefined,
  });
  const bank = [{ id: 'chosen', revision: 'second', pinned: false }];
  expect((await stageBank(rigs, bank))[0]!.slots[0]).toMatchObject({
    entry: 'chosen',
    revision: 'second',
  });
});

it('rejects saved examples with third-party pedals even if names and captures match', async () => {
  const rig = fixture('CR-02');
  documents.get('CR-02')!.manifest.oxidal!.lv2[1]!.pluginUri =
    'urn:zamaudio:ZamEQ2';
  expect((await stageBank([rig], []))[0]!.slots[0]!.revision).toBeUndefined();
});

it('leaves the old saved blues stack out of the new slot', async () => {
  const old = fixture('CR-02', 'legacy');
  old.name = 'Oxidal · Beefy Blues Stack Dual · Wah';
  const [first] = await stageBank(
    [old],
    [{ id: 'old', revision: 'legacy', pinned: true }],
  );
  expect(first!.slots[0]!.revision).toBeUndefined();
});

it('recognises the chosen Live version for the controller without substituting it on another bank', async () => {
  const base = fixture('CL-06', 'base');
  const live = fixture('CL-06', 'live');
  live.name += ' · Live';
  const { manifest } = documents.get('live')!;
  manifest.name = live.name;
  for (const [key, size, factor] of [
    ['base', 1, 0.5],
    ['live', 0, 0],
  ] as const) {
    const m = documents.get(key)!.manifest;
    m.extensions['urn:oxidal:native-settings:1'] = {
      instances: {
        [m.tone3000.instances[0]!.id]: {
          nam_size: size,
          parameters: { osEnabled: 1, osFactor: factor },
        },
      },
    };
  }
  const bank = [{ id: 'one-b', revision: 'live', pinned: false }];
  const slot = async (rigs: RigEntry[], entries: typeof bank) =>
    (await stageBank(rigs, entries))[0]!.slots[1]!;
  expect(await slot([base, live], [])).toMatchObject({
    revision: 'base',
    quality: 'Full · 4×',
  });
  expect(await slot([base, live], bank)).toMatchObject({
    entry: 'one-b',
    revision: 'live',
    quality: 'Lite · 2×',
  });
  expect((await slot([live], bank)).entry).toBe('one-b');
  manifest.extensions['urn:oxidal:processing:1'] = { enabled: true };
  expect((await slot([live], bank)).quality).toBeUndefined();
  manifest.oxidal!.lv2[0]!.pluginUri = 'urn:third-party';
  expect((await slot([live], bank)).entry).toBeUndefined();
});
