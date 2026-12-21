// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { FactoryRecipe } from '../factoryRecipes.ts';
import { refreshArtistRecipes } from './refreshArtists.ts';
import { refreshBassRecipes } from './refreshBass.ts';
import { refreshCleanRecipes } from './refreshClean.ts';
import { refreshCrunchRecipes } from './refreshCrunch.ts';
import { refreshLabRecipes, refreshShowBandRecipes } from './refreshLab.ts';
import { refreshMetalRecipes } from './refreshMetal.ts';
import { refreshMoreRecipes } from './refreshMore.ts';
import { refreshRockRecipes } from './refreshRock.ts';
import { refreshRootsRecipes } from './refreshRoots.ts';
import { refreshSimpleRecipes } from './refreshSimple.ts';
import { styleRecipes } from './refreshStyles.ts';

/**
 * The refreshed collection, by family. Each family has its own file so rigs
 * can be added, tuned and removed without touching the others.
 *
 * @see docs/factory-collection.md
 */
export const refreshRecipes: FactoryRecipe[] = [
  ...refreshCleanRecipes,
  ...refreshCrunchRecipes,
  ...refreshRockRecipes,
  ...refreshMetalRecipes,
  ...refreshShowBandRecipes,
  ...refreshLabRecipes,
  ...refreshBassRecipes,
  ...refreshMoreRecipes,
  ...refreshRootsRecipes,
  ...refreshArtistRecipes,
  ...refreshSimpleRecipes,
  ...styleRecipes,
];

/**
 * Rigs for tight, palm-muted high-gain rhythm: the "Will It Chug" filter.
 * The tag text is `chugTechnique` in factoryMetadata.ts, which cannot be
 * imported here without a loop.
 * Chosen by sound, one at a time, not by genre.
 */
const chugRigs = new Set([
  'MT-01',
  'MT-02',
  'MT-04',
  'MT-05',
  'MT-06',
  'MT-07',
  'MT-08',
  'MT-09',
  'MT-11',
  'MT-15',
  'MT-16',
  'MT-19',
  'MT-20',
  'MT-24',
  'SB-04',
  'LAB-03',
  'LAB-06',
  'LAB-08',
  'LAB-09',
  'AR-10',
]);
for (const recipe of refreshRecipes)
  if (chugRigs.has(recipe.id))
    recipe.techniques = [...(recipe.techniques ?? []), 'Chug'];
