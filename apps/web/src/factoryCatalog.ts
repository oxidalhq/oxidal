// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import openings from '../../../crates/oxidal-presets/factory-openings.json' with { type: 'json' };
import type { FactoryEra, FactoryGenre } from './factoryMetadata.ts';
import { type FactoryRecipe, factoryRecipes } from './factoryRecipes.ts';
import { giveAmpAndCab } from './recipes/ampAndCab.ts';
import { bassShowcaseRecipes } from './recipes/bassShowcase.ts';
import { extremeShowcaseRecipes } from './recipes/extremeShowcase.ts';
import { lv2ShowcaseRecipes } from './recipes/lv2Showcase.ts';
import { oxidalEffectsShowcaseRecipes } from './recipes/oxidalEffectsShowcase.ts';
import { refreshRecipes } from './recipes/refreshCatalogue.ts';
import { songbookRecipes } from './songbookRecipes.ts';
import { toolRecipes } from './toolRecipes.ts';

/** Earlier recipes left out of the collection: each was replaced by a showcase
 * preset of the same name, or is an unfinished serial stack with no scenes
 * (X07, H06). Their source stays in `factoryRecipes.ts`. */
const retiredRecipeIds = new Set([
  'A02',
  'A04',
  'A05',
  'S01',
  'S04',
  'X02',
  'P04',
  'C05',
  'C03',
  'R02',
  'R04',
  'X07',
  'H06',
]);

/** The period an older rig draws on, by its first genre. Older rigs were
 * written before eras applied to every sound; this puts them in the Era filter
 * until each is reviewed. A rig that sets its own era keeps it. */
const defaultEra: Record<FactoryGenre, FactoryEra> = {
  Clean: '80s',
  Folk: '70s',
  'Edge of breakup': '90s',
  'Soul and R&B': '60s',
  Funk: '70s',
  Blues: '70s',
  Country: '70s',
  Jazz: '60s',
  Surf: '60s',
  Pop: '80s',
  Indie: '90s',
  'Reggae and dub': '70s',
  'Classic rock': '70s',
  Punk: '70s',
  Grunge: '90s',
  'Hard rock': '80s',
  'Heavy metal': '80s',
  Thrash: '80s',
  'Modern metal': '2000s',
  'Death metal': '90s',
  'Black metal': '90s',
  'Doom and sludge': '70s',
  Progressive: '70s',
  Shoegaze: '90s',
  Ambient: 'Modern',
  'Post-rock': '2000s',
  Worship: 'Modern',
  Synth: '80s',
  'Lo-fi': '90s',
  Experimental: 'Modern',
  Bass: '70s',
};
/** Every recipe the collection browser, the builders and the tests know about.
 * @see docs/factory-collection.md */
export const allFactoryRecipes: FactoryRecipe[] = [
  ...lv2ShowcaseRecipes,
  ...bassShowcaseRecipes,
  ...extremeShowcaseRecipes,
  ...oxidalEffectsShowcaseRecipes,
  ...refreshRecipes,
  ...factoryRecipes.filter((recipe) => !retiredRecipeIds.has(recipe.id)),
  ...songbookRecipes,
  ...toolRecipes,
];
giveAmpAndCab(allFactoryRecipes);
// Older rigs get the era of their first genre. Set in place, so each recipe
// stays the same object everywhere it is imported.
for (const recipe of allFactoryRecipes) {
  if (Object.hasOwn(openings, recipe.id))
    recipe.openingScene ??=
      openings[recipe.id as keyof typeof openings].opening;
  recipe.era ??= defaultEra[recipe.genres[0]!];
}
