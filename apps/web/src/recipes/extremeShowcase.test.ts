// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import Ajv from 'ajv/dist/2020';
import { describe, expect, it } from 'vitest';

import schema from '../../../../docs/presets/manifest.schema.json';
import type { Lv2Plugin } from '../api.ts';
import { allFactoryRecipes } from '../factoryCatalog.ts';
import {
  factoryPluginNames,
  validateFactoryMetadata,
} from '../factoryMetadata.ts';
import {
  buildFactoryRecipe,
  factoryRoles,
  recipeEffects,
} from '../factoryRecipes.ts';
import { factoryVoices, isFactoryVoice } from '../factoryVoices.ts';
import { captureLimit } from '../features/library/oxidal/oxidalSounds.model.ts';
import catalog from '../fixtures/factory-lv2.json';
import type { RigNativeSource } from '../generated/contract.ts';
import { scenesKey } from '../sceneFormat.ts';
import {
  extremeShowcaseIds,
  extremeShowcaseRecipes,
} from './extremeShowcase.ts';

const plugins = catalog as Lv2Plugin[];
const source: RigNativeSource = {
  preset: {
    sha256: 'a'.repeat(64),
    name: 'Test capture',
    size_bytes: 100,
    framing: 'current',
    block_count: 1,
    embedded_bytes: 20,
    parameter_count: 1,
    playback_available: true,
  },
  source: { kind: 'original', preset: 'a'.repeat(64) },
};
const bindingsFor = (recipe: (typeof extremeShowcaseRecipes)[number]) =>
  Object.fromEntries(factoryRoles(recipe).map((role) => [role, source]));
const namInstances = (recipe: (typeof extremeShowcaseRecipes)[number]) =>
  recipeEffects(recipe).filter(
    (effect) =>
      'native' in effect &&
      (!isFactoryVoice(effect.native) ||
        factoryVoices[effect.native].kind !== 'ir'),
  ).length;
const tier = (engine: string) =>
  engine === 'hybrid-a2-full' ? 'a2-full' : 'a2-lite';
const validate = new Ajv({ strict: false }).compile(schema);

describe('Extreme showcase recipes', () => {
  it('ships ten distinct, catalogued performance rigs', () => {
    expect(extremeShowcaseRecipes).toHaveLength(10);
    expect(new Set(extremeShowcaseIds).size).toBe(10);
    expect(
      new Set(extremeShowcaseRecipes.map((recipe) => recipe.name)).size,
    ).toBe(10);
    for (const recipe of extremeShowcaseRecipes)
      expect(allFactoryRecipes).toContain(recipe);
    expect(
      extremeShowcaseRecipes.filter(
        (recipe) => recipe.engine === 'hybrid-a2-lite',
      ),
    ).toHaveLength(5);
    expect(
      extremeShowcaseRecipes.filter(
        (recipe) => recipe.engine === 'hybrid-a2-full',
      ),
    ).toHaveLength(5);
  });

  it('makes every rig a large parallel graph with Pi load guidance', () => {
    for (const recipe of extremeShowcaseRecipes) {
      const count = namInstances(recipe);
      expect(validateFactoryMetadata(recipe), recipe.name).toEqual([]);
      expect(recipe.complexity, recipe.name).toBe('extreme');
      expect(recipe.topology, recipe.name).toBe('routed');
      expect(recipe.scenes, recipe.name).toHaveLength(8);
      expect(count, recipe.name).toBeGreaterThanOrEqual(5);
      expect(count, recipe.name).toBeGreaterThan(
        captureLimit(recipe.engine, 128),
      );
      expect(
        factoryPluginNames(recipe).length,
        recipe.name,
      ).toBeGreaterThanOrEqual(5);

      const split = recipe.route!.find((step) => 'paths' in step) as {
        paths: unknown[];
      };
      for (const item of recipe.scenes) {
        expect(item.mix, `${recipe.name}: ${item.name}`).toHaveLength(
          split.paths.length,
        );
        expect(item.mix.some((value) => value > 0)).toBe(true);
        expect(Math.max(...item.mix)).toBeLessThanOrEqual(1);
      }
    }
  });

  it('uses tier-compatible named voices and builds valid manifests', () => {
    for (const recipe of extremeShowcaseRecipes) {
      for (const role of factoryRoles(recipe)) {
        expect(isFactoryVoice(role), `${recipe.name}: ${role}`).toBe(true);
        if (factoryVoices[role as keyof typeof factoryVoices].kind === 'ir')
          continue;
        expect(
          factoryVoices[role as keyof typeof factoryVoices].tiers,
          `${recipe.name}: ${role}`,
        ).toContain(tier(recipe.engine));
      }
      const request = buildFactoryRecipe(
        recipe,
        plugins,
        bindingsFor(recipe),
        'profile',
        crypto.randomUUID(),
      );
      const manifest = JSON.parse(request.manifest_json);
      expect(validate(manifest), JSON.stringify(validate.errors)).toBe(true);
      expect(manifest.extensions[scenesKey(manifest)!].scenes).toHaveLength(8);
    }
  });

  it('gives the flagship ten NAM instances and eight showband jobs', () => {
    const atlas = extremeShowcaseRecipes.find(
      (recipe) => recipe.id === 'EXT-01',
    )!;
    expect(namInstances(atlas)).toBe(10);
    expect(atlas.scenes.map((item) => item.name)).toEqual([
      'Studio Clean',
      'Funk',
      'Chime',
      'Edge',
      'Classic Rock',
      'Modern Rock',
      'Lead',
      'Big Finish',
    ]);
  });

  it('uses Oxidal Pitch only where it has an arrangement job', () => {
    const withPitch = extremeShowcaseRecipes.filter((recipe) =>
      factoryPluginNames(recipe).includes('Oxidal Pitch (Stereo)'),
    );
    expect(withPitch.map((recipe) => recipe.id)).toEqual([
      'EXT-05',
      'EXT-07',
      'EXT-08',
      'EXT-09',
      'EXT-10',
    ]);
  });

  it('keeps public text free of artist and product names', () => {
    const marks =
      /fender|marshall|vox|mesa|boogie|roland|jazz chorus|plexi|ampeg|darkglass|boss|ibanez|soldano|peavey|friedman|diezel|tube screamer|jcm|ac30|dumble|two-rock|polytone|fortin|centaur|sansamp|5150/i;
    for (const recipe of extremeShowcaseRecipes)
      expect(
        [
          recipe.name,
          recipe.description,
          recipe.inspiration,
          recipe.performance,
        ].join(' '),
        recipe.name,
      ).not.toMatch(marks);
  });
});
