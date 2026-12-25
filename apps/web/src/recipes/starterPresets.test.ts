// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import type { Lv2Plugin } from '../api';
import { allFactoryRecipes } from '../factoryCatalog';
import {
  buildFactoryRecipe,
  factoryRoles,
  leadLift,
  sceneControlProblems,
} from '../factoryRecipes';
import catalog from '../fixtures/factory-lv2.json';
import { readScenes } from '../sceneFormat';
import { starterCaptions, starterPresets } from './starterPresets';

const plugins = catalog as Lv2Plugin[];

it('keeps starter IDs and captions separate from established factory sounds', () => {
  const ids = [...allFactoryRecipes, ...starterPresets].map((r) => r.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(Object.keys(starterCaptions).sort()).toEqual(
    starterPresets.map((r) => r.id).sort(),
  );
  expect(
    allFactoryRecipes
      .filter((r) => /^ST-0[1-4]$/.test(r.id))
      .map((r) => [r.id, r.name]),
  ).toEqual([
    ['ST-01', 'Amazon Groove'],
    ['ST-02', 'Parade Echo'],
    ['ST-03', 'Porch Run'],
    ['ST-04', 'Low Pocket'],
  ]);
});

it('fades to a direct clean intro without raising the live fuzz level', () => {
  const heavy = starterPresets.find((r) => r.id === 'START-04')!;
  const { manifest_json } = buildFactoryRecipe(heavy, plugins, {}, 'arm64');
  const manifest = JSON.parse(manifest_json);
  const fuzz = manifest.oxidal.lv2.find(
    (p: { pluginUri: string }) =>
      p.pluginUri === 'urn:oxidal:plugin:fuzz#stereo',
  );
  const { scenes } = readScenes<{
    scenes: {
      gains: { node: string; value: number }[];
      controls: { node: string; symbol: string; value: number }[];
    }[];
  }>(manifest)!;
  expect(
    scenes.map((s) =>
      s.gains
        .filter((g) => g.node.startsWith('scene-feed-'))
        .map((g) => g.value),
    ),
  ).toEqual([
    [1, 1, 0, 0],
    [0, 0, 10 ** 0.1, 10 ** 0.1],
    [1, 1, 0, 0],
    [1, 1, 0, 0],
  ]);
  expect(
    scenes.map(
      (s) =>
        s.controls.find((c) => c.node === fuzz.id && c.symbol === 'level')
          ?.value,
    ),
  ).toEqual([-24, -24, -24, -22]);
});

it.each(starterPresets)(
  '$name uses its own Lead gain on both channels',
  (recipe) => {
    const { manifest_json } = buildFactoryRecipe(recipe, plugins, {}, 'arm64');
    const manifest = JSON.parse(manifest_json);
    const { scenes } = readScenes<{
      scenes: { name: string; gains: { node: string; value: number }[] }[];
    }>(manifest)!;
    const lead = scenes.find((s) => s.name === 'Lead')!;
    expect(
      lead.gains
        .filter((g) => g.node.startsWith('scene-level-'))
        .map((g) => g.value),
    ).toEqual([leadLift, leadLift]);
    const author = manifest.extensions['urn:oxidal:authoring'];
    expect(author.factory_recipe).toBe(recipe.id);
    expect(author.factory_loudness).toBeUndefined();
  },
);

it.each(starterPresets)(
  '$name plays on a new device with nothing installed',
  (recipe) => {
    expect(factoryRoles(recipe)).toEqual([]);
    expect(sceneControlProblems(recipe, plugins)).toEqual([]);
    const { manifest_json } = buildFactoryRecipe(recipe, plugins, {}, 'arm64');
    const manifest = JSON.parse(manifest_json);
    const uris = [...new Set(manifest_json.match(/urn:oxidal:plugin:\w+/g))];
    expect(uris).toHaveLength(5);
    expect(manifest_json).not.toMatch(/lv2.*(guitarix|calf|invada)/i);
    const scenes = Object.entries(manifest.extensions).find(([key]) =>
      key.startsWith('urn:oxidal:scenes:'),
    )?.[1] as { scenes: unknown[] };
    expect(scenes.scenes).toHaveLength(4);
  },
);
