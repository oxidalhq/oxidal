// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  type LibraryCatalog,
  libraryCatalog,
  type LibraryUpdate,
  setOrder,
} from '../../api';
import { allFactoryRecipes } from '../../factoryCatalog';
import type { FactoryRecipe } from '../../factoryRecipes';
import type { WaitingRequest } from '../../generated/contract';
import {
  oxidalEffectsSetList,
  oxidalWorshipSetList,
} from '../../recipes/oxidalEffectsShowcase';
import { matchLevels } from './oxidal/finish';
import { builtName } from './oxidal/oxidalSounds.model';
import { saveReadySound, unsavedReadySounds } from './oxidal/readySounds';

/**
 * Set list membership, the starter set list and Duplicate: the explicit
 * membership the daemon keeps in its library catalog. Presets in Mine are in
 * the set list unless taken out; Oxidal sounds join by reference.
 * @see docs/presets/format.md
 */
export type CatalogItem = LibraryCatalog['items'][number];
type Entry = Pick<CatalogItem, 'kind' | 'id'>;

/**
 * The starter set list: sixteen Oxidal sounds, one per core genre, in a playable
 * order. Referenced, never copied. Each needs its TONE3000 tones first and
 * some need effect packs. Adding the starter adds all sixteen: the ones that
 * have what they need are saved and play at once, the rest wait in their
 * place with what they need named, and play when it arrives. The choice is a
 * first pass to refine by ear.
 */
const STARTER_RECIPES = [
  'CL-13', // Glass House: clean
  'CR-02', // Beefy Blues Stack Dual · Wah: blues
  'CL-15', // Wide Open: country
  'L20', // Warm Hour: jazz
  'CL-12', // Sixteenth Chop: funk
  'CR-12', // Desert Highway: classic rock
  'RK-01', // Sunset Riff: hard rock
  'CR-13', // Twin Gallop: heavy metal
  'MT-04', // Deep Water: modern metal
  'L01', // Slow Weather: ambient
  'PL-01', // Studio Two Chime: pop
  'CL-06', // Velvet Hollow: soul and R&B
  'RK-09', // Basement Show: punk
  'BX-12', // Stage Bass: bass
  'L03', // Reed Circuit: synth
  'L07', // Broken Radio: lo-fi
] as const;

/** The starter sounds as shipped, in starter order. */
export const starterRecipes = () =>
  STARTER_RECIPES.flatMap((id) => {
    const recipe = allFactoryRecipes.find((r) => r.id === id);
    return recipe ? [recipe] : [];
  });

/** One library edit against the latest catalog; a stale revision is read
 * again once, because these edits do not depend on what changed. */
async function edit(
  entry: Entry | null,
  action: LibraryUpdate['action'],
): Promise<LibraryCatalog> {
  for (let attempt = 0; ; attempt++) {
    const catalog = await libraryCatalog();
    try {
      return await libraryCatalog({
        expected_revision: catalog.revision,
        ...(entry ? { entry_kind: entry.kind, id: entry.id } : {}),
        action,
      });
    } catch (cause) {
      if (attempt > 0 || !/changed; refresh/i.test(String(cause))) throw cause;
    }
  }
}

export const setListMember = (entry: Entry, member: boolean) =>
  edit(entry, { kind: 'set_list', member });

/** The saved, visible catalog entry of an Oxidal sound, if it is on this unit. */
function savedEntry(
  catalog: LibraryCatalog,
  recipe: FactoryRecipe,
): CatalogItem | undefined {
  const name = builtName(recipe);
  return catalog.items.find(
    (i) =>
      i.kind === 'rig' &&
      i.origin === 'oxidal_example' &&
      !i.superseded &&
      !i.archived &&
      (i.source_name === name || i.source_name === recipe.name),
  );
}

/**
 * Sort a list of Oxidal sounds into the ones saved on this unit and the ones
 * that are not yet. A sound that is not saved is sent to the unit as waiting,
 * with the saved sound it follows, so it keeps its place in the list.
 */
function plan(catalog: LibraryCatalog, recipes: FactoryRecipe[]) {
  const entries: Entry[] = [];
  const waiting: WaitingRequest[] = [];
  let after: Entry | null = null;
  for (const recipe of recipes) {
    const item = savedEntry(catalog, recipe);
    if (item) {
      after = { kind: item.kind, id: item.id };
      entries.push(after);
    } else
      waiting.push({
        sound: recipe.id,
        name: recipe.name,
        saved_names: [...new Set([builtName(recipe), recipe.name])],
        after,
      });
  }
  return { entries, waiting };
}

/**
 * Add Oxidal sounds to the end of the set list in one step. Sounds that have
 * everything they need on this unit are saved first. The rest are added too,
 * as waiting entries the unit keeps: they cannot be played, each says what it
 * needs, and each joins the play order in its place once it is saved.
 */
async function addSounds(
  recipes: FactoryRecipe[],
  kind: 'starter' | 'append_set',
  progress: (label: string) => void,
): Promise<{
  catalog: LibraryCatalog;
  /** Sounds that joined the play order now. */
  added: number;
  /** Sounds added as waiting. */
  waiting: number;
  /** Entries the set list had before. */
  before: number;
}> {
  const ready = new Set((await unsavedReadySounds()).map((r) => r.id));
  let saved = 0;
  for (const recipe of recipes)
    if (ready.has(recipe.id)) {
      progress(`Saving ${recipe.name}…`);
      await saveReadySound(recipe);
      saved++;
    }
  if (saved) {
    progress('Matching levels…');
    await matchLevels();
  }
  progress('Adding to the set list…');
  const before = await setOrder();
  const { entries, waiting } = plan(await libraryCatalog(), recipes);
  const catalog = await edit(null, { kind, entries, waiting });
  const after = await setOrder();
  return {
    catalog,
    added: after.entries.length - before.entries.length,
    waiting: (after.waiting?.length ?? 0) - (before.waiting?.length ?? 0),
    before: before.entries.length + (before.waiting?.length ?? 0),
  };
}

/** The whole starter set list: all sixteen sounds, ready or waiting. */
export const setUpStarter = (progress: (label: string) => void) =>
  addSounds(starterRecipes(), 'starter', progress);

/** Take a waiting sound out of the set list. */
export const dropWaiting = (sound: string) =>
  edit(null, { kind: 'drop_waiting', sound });

/** "Name copy" in Mine, not in the set list. Resolves to the copy. */
export async function duplicatePreset(
  entry: Entry,
): Promise<{ catalog: LibraryCatalog; copy: CatalogItem }> {
  const catalog = await edit(entry, { kind: 'duplicate' });
  const copy = catalog.items.find(
    (i) => i.kind === catalog.created?.kind && i.id === catalog.created?.id,
  );
  if (!copy) throw new Error('The copy was saved but could not be found.');
  return { catalog, copy };
}

type Added = { added: number; waiting: number; before: number };

const waitingNote = (waiting: number) =>
  waiting
    ? ` ${waiting} ${waiting === 1 ? 'is' : 'are'} waiting for tones or an effect pack. Each row says what it needs and joins the play order when it is ready.`
    : '';

/** Plain-language result of Add starter set list. */
export function starterMessage(result: Added): string {
  const total = result.added + result.waiting;
  if (!total) return 'The starter set list is already in your set list.';
  const where = result.before
    ? ` after your ${result.before} existing entries. Nothing was replaced`
    : '';
  return `Starter set list added: ${total} sounds${where}.${waitingNote(result.waiting)}`;
}

/** Suggested set lists built from the Oxidal effects sounds. */
export const suggestedSets = {
  effects: { name: 'Oxidal effects tour', ids: oxidalEffectsSetList },
  worship: { name: 'Worship service', ids: oxidalWorshipSetList },
} as const;
export type SuggestedSet = keyof typeof suggestedSets;

/** Add a suggested set the same way as the starter: whole, in order. */
export function addSuggestedSet(
  key: SuggestedSet,
  progress: (label: string) => void,
) {
  const recipes = suggestedSets[key].ids.flatMap((id) => {
    const recipe = allFactoryRecipes.find((r) => r.id === id);
    return recipe ? [recipe] : [];
  });
  return addSounds(recipes, 'append_set', progress);
}

/** Plain-language result of adding a suggested set. */
export function suggestedSetMessage(key: SuggestedSet, result: Added): string {
  const name = suggestedSets[key].name;
  return result.added + result.waiting
    ? `${name}: added ${result.added + result.waiting} to the end of your set list.${waitingNote(result.waiting)}`
    : `${name} is already in your set list.`;
}
