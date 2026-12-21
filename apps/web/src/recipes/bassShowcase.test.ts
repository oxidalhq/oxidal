// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import Ajv from 'ajv/dist/2020';
import { describe, expect, it } from 'vitest';

import schema from '../../../../docs/presets/manifest.schema.json';
import type { Lv2Plugin } from '../api';
import {
  factoryPluginNames,
  validateFactoryMetadata,
} from '../factoryMetadata';
import {
  buildFactoryRecipe,
  factoryMissingPlugins,
  factoryRoles,
  recipeEffects,
} from '../factoryRecipes';
import {
  factoryVoiceIds,
  factoryVoices,
  isFactoryVoice,
} from '../factoryVoices';
import catalog from '../fixtures/factory-lv2.json';
import type { RigNativeSource } from '../generated/contract';
import { bassShowcaseRecipes } from './bassShowcase';

const plugins = catalog as Lv2Plugin[];
const source: RigNativeSource = {
  preset: {
    sha256: 'a'.repeat(64),
    name: 'User amp',
    size_bytes: 100,
    framing: 'current',
    block_count: 1,
    embedded_bytes: 20,
    parameter_count: 1,
    playback_available: true,
  },
  source: { kind: 'original', preset: 'a'.repeat(64) },
};
const bindings = Object.fromEntries(
  [...factoryVoiceIds, 'clean', 'crunch', 'heavy', 'bass'].map((role) => [
    role,
    source,
  ]),
);
const defaults = {
  nam_size: 1,
  multi_core: true,
  parameters: {
    osEnabled: 1,
    osFactor: 1,
    pitchEnabled: 0,
    pitchWindow: 0.33333334,
    inputCalibrationLevel: 0.5968333,
    calibrateInput: 1,
    targetLoudness: 0.7,
  },
};
const validate = new Ajv({ strict: false }).compile(schema);

describe('bass showcase', () => {
  it('ships exactly ten regular, distinct multi-genre bass rigs', () => {
    expect(bassShowcaseRecipes).toHaveLength(10);
    expect(new Set(bassShowcaseRecipes.map((recipe) => recipe.id)).size).toBe(
      10,
    );
    expect(new Set(bassShowcaseRecipes.map((recipe) => recipe.name)).size).toBe(
      10,
    );

    for (const recipe of bassShowcaseRecipes) {
      expect(recipe.id).toMatch(/^BS\d{2}$/);
      expect(recipe.genres).toContain('Bass');
      expect(recipe.categories).not.toContain('Extreme');
      expect(recipe.complexity).not.toBe('extreme');
      expect(recipe.scenes.length).toBeGreaterThanOrEqual(4);
      expect(recipe.scenes.length).toBeLessThanOrEqual(6);
    }

    const signatures = bassShowcaseRecipes.map((recipe) =>
      recipeEffects(recipe)
        .map((effect) =>
          'plugin' in effect ? `lv2:${effect.plugin}` : `nam:${effect.native}`,
        )
        .join('|'),
    );
    expect(new Set(signatures).size).toBe(10);
  });

  it('keeps whole-rig detuning in Downshift Stage only', () => {
    const pitchRigs = bassShowcaseRecipes.filter((recipe) =>
      factoryPluginNames(recipe).includes('Oxidal Pitch (Stereo)'),
    );
    expect(pitchRigs.map((recipe) => recipe.name)).toEqual(['Downshift Stage']);
    expect(
      recipeEffects(pitchRigs[0]!).flatMap((effect) =>
        'plugin' in effect && effect.plugin === 'Oxidal Pitch (Stereo)'
          ? [effect.controls?.semitones]
          : [],
      ),
    ).toEqual([-2, -3, -4, -4]);
  });

  for (const recipe of bassShowcaseRecipes) {
    it(`${recipe.name}: validates and builds from the installed catalogue`, () => {
      expect(validateFactoryMetadata(recipe)).toEqual([]);
      expect(recipe.engine).toBe('hybrid');
      expect(factoryMissingPlugins(recipe, plugins)).toEqual([]);

      const roles = factoryRoles(recipe);
      expect(roles.every((role) => isFactoryVoice(role))).toBe(true);
      const captures = roles.filter(
        (role) =>
          factoryVoices[role as keyof typeof factoryVoices].kind !== 'ir',
      );
      expect(captures.length).toBeGreaterThanOrEqual(1);
      expect(captures.length).toBeLessThanOrEqual(2);

      for (const scene of recipe.scenes) {
        expect(Math.max(...scene.mix)).toBeLessThanOrEqual(1);
        expect(scene.mix.every((value) => value >= 0)).toBe(true);
      }

      const request = buildFactoryRecipe(
        recipe,
        plugins,
        bindings,
        'profile',
        crypto.randomUUID(),
        defaults,
      );
      const manifest = JSON.parse(request.manifest_json);
      expect(validate(manifest), JSON.stringify(validate.errors)).toBe(true);
    });
  }
});
