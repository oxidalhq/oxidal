// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

/**
 * The refreshed collection: metadata, builds against the plugin fixture,
 * capture budget, capture variety and the rules for plain, split and show-band
 * rigs.
 *
 * @see docs/factory-collection.md
 */
import Ajv from 'ajv/dist/2020';
import { describe, expect, it } from 'vitest';

import schema from '../../../../docs/presets/manifest.schema.json';
import type { Lv2Plugin } from '../api';
import { allFactoryRecipes } from '../factoryCatalog';
import {
  factoryBuild,
  factoryEras,
  factoryGenres,
  factoryLayout,
  isShowBand,
  validateFactoryMetadata,
} from '../factoryMetadata';
import {
  buildFactoryRecipe,
  factoryMissingPlugins,
  type FactoryRecipe,
  factoryRoles,
  recipeEffects,
  sceneControlProblems,
} from '../factoryRecipes';
import { factoryVoices, isFactoryVoice } from '../factoryVoices';
import catalog from '../fixtures/factory-lv2.json';
import type { RigNativeSource } from '../generated/contract';
import { readScenes } from '../sceneFormat';
import { refreshRecipes } from './refreshCatalogue';

const plugins = catalog as Lv2Plugin[];
const source: RigNativeSource = {
  preset: {
    sha256: 'a'.repeat(64),
    name: 'User tone',
    size_bytes: 100,
    framing: 'current',
    block_count: 1,
    embedded_bytes: 20,
    parameter_count: 1,
    playback_available: true,
  },
  source: { kind: 'original', preset: 'a'.repeat(64) },
};
const validate = new Ajv({ strict: false }).compile(schema);

const captures = (recipe: FactoryRecipe) =>
  recipeEffects(recipe).flatMap((effect) =>
    'native' in effect &&
    isFactoryVoice(effect.native) &&
    factoryVoices[effect.native].kind !== 'ir'
      ? [effect.native]
      : [],
  );
const impulses = (recipe: FactoryRecipe) =>
  recipeEffects(recipe).flatMap((effect) =>
    'native' in effect &&
    isFactoryVoice(effect.native) &&
    factoryVoices[effect.native].kind === 'ir'
      ? [effect.native]
      : [],
  );

describe('refreshed collection', () => {
  it('has unique ids and names, and is part of the collection', () => {
    expect(new Set(refreshRecipes.map((r) => r.id)).size).toBe(
      refreshRecipes.length,
    );
    expect(new Set(refreshRecipes.map((r) => r.name)).size).toBe(
      refreshRecipes.length,
    );
    const ids = allFactoryRecipes.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    const names = allFactoryRecipes.map((r) => r.name);
    expect(new Set(names).size).toBe(names.length);
    for (const recipe of refreshRecipes)
      expect(allFactoryRecipes, recipe.id).toContain(recipe);
  });

  it('has valid metadata, an era and plain-language text for every rig', () => {
    for (const recipe of refreshRecipes) {
      expect(validateFactoryMetadata(recipe), recipe.id).toEqual([]);
      expect(factoryEras, recipe.id).toContain(recipe.era);
      expect(recipe.description.length, recipe.id).toBeGreaterThan(60);
      expect(recipe.name.length, recipe.id).toBeLessThanOrEqual(28);
    }
  });

  it('keeps to the capture budget at 96 frames', () => {
    for (const recipe of refreshRecipes) {
      const count = captures(recipe).length;
      // A2 Lite runs four; Full and Hybrid keep to the tighter three.
      const limit = recipe.engine === 'tone3000-a2-lite' ? 4 : 3;
      expect(count, `${recipe.id} ${recipe.name}`).toBeLessThanOrEqual(limit);
    }
  });

  it('builds every rig against the installed plugins and checks its scenes', () => {
    for (const recipe of refreshRecipes) {
      expect(factoryMissingPlugins(recipe, plugins), recipe.id).toEqual([]);
      expect(sceneControlProblems(recipe, plugins), recipe.id).toEqual([]);
      const bindings = Object.fromEntries(
        factoryRoles(recipe).map((role) => [role, source]),
      );
      const request = buildFactoryRecipe(
        recipe,
        plugins,
        bindings,
        'profile',
        crypto.randomUUID(),
      );
      const manifest = JSON.parse(request.manifest_json);
      expect(validate(manifest), JSON.stringify(validate.errors)).toBe(true);
    }
  });

  it('uses each capture in at most four rigs and each impulse in at most six', () => {
    const uses = new Map<string, Set<string>>();
    for (const recipe of refreshRecipes)
      for (const voice of [...captures(recipe), ...impulses(recipe)]) {
        uses.set(voice, (uses.get(voice) ?? new Set()).add(recipe.id));
      }
    for (const [voice, ids] of uses)
      expect(ids.size, `${voice}: ${[...ids].join(', ')}`).toBeLessThanOrEqual(
        factoryVoices[voice as keyof typeof factoryVoices].kind === 'ir'
          ? 6
          : 4,
      );
  });

  it('gives every plain rig one chain and no scenes, and every other rig scenes', () => {
    for (const recipe of refreshRecipes) {
      if (factoryLayout(recipe) === 'plain') {
        expect(recipe.topology, recipe.id).toBe('serial');
        expect(recipe.voices, recipe.id).toHaveLength(1);
      } else {
        expect(recipe.scenes.length, recipe.id).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('puts a cabinet impulse after every amp head and labels the build', () => {
    for (const recipe of refreshRecipes) {
      const heads = captures(recipe).filter(
        (voice) => (factoryVoices[voice] as { form?: string }).form === 'head',
      );
      if (heads.length) {
        expect(impulses(recipe).length, recipe.id).toBeGreaterThan(0);
        expect(factoryBuild(recipe), recipe.id).toBe('amp-and-cabinet');
      }
    }
  });

  it('marks a show-band rig with a versatile set of scenes', () => {
    for (const recipe of refreshRecipes.filter((r) =>
      isShowBand(r.techniques ?? []),
    ))
      expect(recipe.scenes.length, recipe.id).toBeGreaterThanOrEqual(4);
  });

  it('keeps product text free of artist and product names', () => {
    const names =
      /guns|petrucci|vai\b|satriani|plini|gojira|meshuggah|sepultura|bread|eagles|america\b|lukather|europe\b|scorpions|steckel|bruno|iron maiden|englund|beatles|van halen|metallica|nirvana|pantera|slash\b|fender|marshall|vox\b|mesa|gibson|ampeg|orange\b|peavey|bogner|diezel|engl\b|soldano|friedman|roland|boss\b|ibanez|jhs|mxr/i;
    for (const recipe of refreshRecipes)
      for (const text of [
        recipe.name,
        recipe.description,
        recipe.inspiration,
        recipe.performance,
        ...recipe.scenes.map((s) => s.name),
        ...recipe.voices.map((v) => v.name),
      ])
        expect(text, recipe.id).not.toMatch(names);
  });

  it('covers genres and eras with a spread of captures', () => {
    for (const genre of factoryGenres)
      expect(
        allFactoryRecipes.filter((r) => r.genres.includes(genre)).length,
        genre,
      ).toBeGreaterThanOrEqual(3);
    for (const era of factoryEras)
      expect(
        allFactoryRecipes.filter((r) => r.era === era).length,
        era,
      ).toBeGreaterThanOrEqual(4);
  });
});

it('layers the clean pick attack separately and drives both amps on every other Beefy Blues scene', () => {
  const rig = allFactoryRecipes.find((r) => r.id === 'CR-02')!;
  expect(rig.before[1]).toMatchObject({
    plugin: 'Oxidal Pitch (Stereo)',
    controls: { semitones: -1, mix: 1 },
  });
  expect(rig.voices.map((v) => v.effects)).toMatchObject([
    [
      { native: 'match-brave' },
      { plugin: 'Oxidal Motion (Stereo)', controls: { mode: 0, mix: 36 } },
    ],
    [{ plugin: 'Oxidal Filter (Stereo)', controls: { low_cut: 320 } }],
    [{ native: 'mzero-high' }, { key: 'stack' }],
    [{ native: 'jp-2c' }, { native: 'ir-mesa-os' }, { key: 'tight' }],
  ]);
  const bindings = Object.fromEntries(
    factoryRoles(rig).map((role) => [role, source]),
  );
  const { manifest_json } = buildFactoryRecipe(
    rig,
    plugins.filter((p) => p.uri.startsWith('urn:oxidal:plugin:')),
    bindings,
    'profile',
  );
  const manifest = JSON.parse(manifest_json);
  expect(manifest.extensions['urn:oxidal:authoring'].factory_loudness).toEqual({
    'scene-1': [-25.15, -25.74],
    'scene-2': [-24.91, -24.92],
    'scene-3': [-24.75, -24.75],
    'scene-4': [-25.02, -25.18],
  });
  expect(manifest.tone3000.instances).toHaveLength(4);
  const { initial_scene, scenes } = readScenes<{
    initial_scene?: string;
    scenes: {
      name: string;
      gains: { node: string; value: number }[];
      controls: { node: string; symbol: string; value: number }[];
    }[];
  }>(manifest)!;
  expect(initial_scene).toBeUndefined();
  const pitch = manifest.oxidal.lv2.filter(
    (p: { pluginUri: string }) =>
      p.pluginUri === 'urn:oxidal:plugin:pitch#stereo',
  );
  expect(pitch).toMatchObject([
    { controls: { enabled: 1, semitones: -1, mix: 1 } },
  ]);
  for (const scene of scenes)
    expect(scene.controls.some((c) => c.node === pitch[0].id)).toBe(false);
  expect(scenes.map((s) => s.name)).toEqual([
    'Glass Clean',
    'Push',
    'Brutal',
    'Wah Lead',
  ]);
  for (const side of [0, 1]) {
    const sends = scenes.map((s) =>
      rig.voices.map(
        (_, i) =>
          s.gains.find((g) => g.node === `scene-feed-${i}-${side}`)!.value,
      ),
    );
    expect(sends[0]).toEqual([1, 0.28, 0, 0]);
    for (const send of sends.slice(1)) {
      expect(send.slice(0, 2)).toEqual([0, 0]);
      expect(send[2]).toBeGreaterThan(0);
      expect(send[3]).toBeGreaterThan(0);
    }
    expect(sends[2]).toEqual([0, 0, 1, 1]);
  }
  const values = (effect: string, symbol = 'mix') => {
    const id = manifest.oxidal.lv2.find(
      (p: { pluginUri: string }) =>
        p.pluginUri === `urn:oxidal:plugin:${effect}#stereo`,
    ).id;
    return scenes.map(
      (s) =>
        s.controls.find((c) => c.node === id && c.symbol === symbol)?.value,
    );
  };
  // Half the wah, so the lows of the lead sound stay.
  expect(values('wah')).toEqual([0, 0, 0, 50]);
  expect(values('gate', 'depth')).toEqual([0, 60, 60, 40]);
  expect(values('echo')).toEqual([14, 0, 0, 18]);
  expect(values('sustain', 'on')).toEqual([0, 0, 0, 1]);
  expect(rig.before.map((e) => 'key' in e && e.key)).toEqual([
    'gate',
    false,
    'wah',
    'sustain',
    'input',
  ]);
  expect(rig.before[3]).toMatchObject({
    key: 'sustain',
    controls: { sensitivity: 80, drive: 42, on: 0 },
  });
  expect(manifest.oxidal.lv2).not.toContainEqual(
    expect.objectContaining({ pluginUri: 'urn:oxidal:plugin:hold#stereo' }),
  );
  const [push, brutal] = rig.scenes.slice(1);
  expect(brutal!.controls!.input!.level).toBeGreaterThan(0);
  expect(brutal!.controls!.tight!.level).toBeGreaterThan(
    push!.controls!.tight!.level!,
  );
});
