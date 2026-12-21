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

it('drops Beefy Blues Stack one semitone before its clean and dual-amp paths', () => {
  const rig = allFactoryRecipes.find((r) => r.id === 'CR-02')!;
  expect(rig.before[0]).toMatchObject({
    plugin: 'Oxidal Pitch (Stereo)',
    controls: { semitones: -1, mix: 1 },
  });
  expect(rig.voices.map((v) => v.effects)).toEqual([
    [{ native: 'match-brave' }],
    [{ native: 'mzero-high' }],
    [{ native: 'jp-2c' }, { native: 'ir-mesa-os' }],
  ]);
  expect(rig.scenes.map((s) => s.name)).toEqual([
    'Clean',
    'Push',
    'Beef',
    'Lead',
  ]);
  expect(rig.scenes[0]?.mix).toEqual([1, 0, 0]);
  expect(rig.before[2]).toMatchObject({
    key: 'attack',
    controls: { boost1: 0, boost2: 0, f2: 2450 },
  });
  expect(rig.scenes[0]?.controls?.attack).toBeUndefined();
  expect(rig.before[3]).toMatchObject({
    plugin: 'Oxidal Wah (Stereo)',
    key: 'wah',
    controls: { mix: 0 },
  });
  for (const scene of rig.scenes.slice(0, 3))
    expect(scene.controls?.wah).toBeUndefined();
  expect(rig.scenes[3]?.controls?.wah).toEqual({ position: 68, mix: 78 });
  for (const scene of rig.scenes.slice(1)) {
    expect(scene.controls?.attack?.boost2).toBeGreaterThan(0);
  }
  for (const scene of rig.scenes.slice(2)) {
    expect(scene.mix[0]).toBe(0);
    expect(scene.mix[1]).toBeGreaterThan(0);
    expect(scene.mix[2]).toBeGreaterThan(0);
  }
});
