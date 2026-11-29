import {
  type LibraryCatalog,
  libraryCatalog,
  type LibraryUpdate,
} from '../../api';
import { allFactoryRecipes } from '../../factoryCatalog';
import type { FactoryRecipe } from '../../factoryRecipes';
import {
  oxidalEffectsSetList,
  oxidalWorshipSetList,
} from '../../recipes/oxidalEffectsShowcase';
import { finishEffectsOnly, finishStarter } from './oxidal/finish';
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
 * order. Referenced, never copied. Each needs its TONE3000 tones first (Get
 * tones in Oxidal sounds) and some need effect packs, which are installed when
 * the player asks for the starter. Sounds that are ready are added; the rest
 * are named, and the same action adds them once their tones are on the unit.
 * The choice is a first pass to refine by ear.
 */
const STARTER_RECIPES = [
  'CL-13', // Glass House: clean
  'CR-02', // Beefy Blues Stack: blues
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

/** The starter presets saved on this unit, in starter order. */
function starterEntries(catalog: LibraryCatalog): CatalogItem[] {
  return STARTER_RECIPES.flatMap((id) => {
    const recipe = allFactoryRecipes.find((r) => r.id === id);
    if (!recipe) return [];
    const name = builtName(recipe);
    const item = catalog.items.find(
      (i) =>
        i.kind === 'rig' &&
        i.origin === 'oxidal_example' &&
        !i.superseded &&
        (i.source_name === name || i.source_name === recipe.name),
    );
    return item ? [item] : [];
  });
}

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

/** Append the installed starter presets after the existing entries. */
async function addStarter(): Promise<{
  catalog: LibraryCatalog;
  added: number;
  before: number;
  missing: number;
}> {
  const current = await libraryCatalog();
  const entries = starterEntries(current);
  const members = (c: LibraryCatalog) =>
    c.items.filter((i) => i.in_set_list).length;
  const catalog = await edit(null, {
    kind: 'starter',
    entries: entries.map(({ kind, id }) => ({ kind, id })),
  });
  return {
    catalog,
    added: members(catalog) - members(current),
    before: members(current),
    missing: STARTER_RECIPES.length - entries.length,
  };
}

/**
 * The whole starter in one step: install the effect packs its sounds need,
 * save the sounds whose tones are already on this unit, then append the ones
 * that are saved to the set list. A sound still waiting for a tone is named in
 * the result; Oxidal never downloads a tone without being asked.
 */
export async function setUpStarter(progress: (label: string) => void) {
  const { waiting } = await finishStarter(starterRecipes(), progress);
  progress('Adding to the set list…');
  const result = await addStarter();
  return { ...result, waiting: waiting.map((recipe) => recipe.name) };
}

/** "Not now": the starter is not offered again on this unit. */
export const declineStarter = () =>
  edit(null, { kind: 'starter', entries: [] });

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

/** Plain-language result of Add starter set list. */
export function starterMessage(result: {
  added: number;
  before: number;
  missing: number;
  waiting?: string[];
}): string {
  const waiting = result.waiting?.length
    ? ` Waiting for tones: ${result.waiting.join(', ')}. Use Get tones in Oxidal sounds, then add the starter again.`
    : '';
  const missing = waiting
    ? waiting
    : result.missing
      ? ` ${result.missing} starter preset${result.missing === 1 ? ' is' : 's are'} not on this unit yet.`
      : '';
  if (!result.added)
    return `The starter set list is already in your set list.${missing}`;
  return result.before
    ? `Added ${result.added} after your ${result.before} existing entries. Nothing was replaced.${missing}`
    : `Starter set list added: ${result.added} presets.${missing}`;
}

/** Suggested set lists built from the Oxidal effects sounds. */
export const suggestedSets = {
  effects: { name: 'Oxidal effects tour', ids: oxidalEffectsSetList },
  worship: { name: 'Worship service', ids: oxidalWorshipSetList },
} as const;
export type SuggestedSet = keyof typeof suggestedSets;

/** The saved catalog entry of an Oxidal sound, if it is on this unit. */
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
      (i.source_name === name || i.source_name === recipe.name),
  );
}

/**
 * Add a suggested set in one step: install the effect packs its effects-only
 * sounds need, save every sound that has what it needs, then append them to
 * the set list in order. Sounds that still need tones are reported by name.
 */
export async function addSuggestedSet(
  key: SuggestedSet,
  progress: (label: string) => void,
): Promise<{ catalog: LibraryCatalog; added: number; waiting: string[] }> {
  const recipes = suggestedSets[key].ids.flatMap((id) => {
    const recipe = allFactoryRecipes.find((r) => r.id === id);
    return recipe ? [recipe] : [];
  });
  const effectsOnly = recipes.filter((r) => r.engine === 'lv2');
  if (effectsOnly.length) await finishEffectsOnly(effectsOnly, progress);
  const ready = new Set((await unsavedReadySounds()).map((r) => r.id));
  for (const recipe of recipes)
    if (ready.has(recipe.id)) {
      progress(`Saving ${recipe.name}…`);
      await saveReadySound(recipe);
    }
  progress('Adding to the set list…');
  let catalog = await libraryCatalog();
  let added = 0;
  const waiting: string[] = [];
  for (const recipe of recipes) {
    const entry = savedEntry(catalog, recipe);
    if (!entry) waiting.push(recipe.name);
    else if (!entry.in_set_list) {
      catalog = await setListMember(entry, true);
      added++;
    }
  }
  return { catalog, added, waiting };
}

/** Plain-language result of adding a suggested set. */
export function suggestedSetMessage(
  key: SuggestedSet,
  result: { added: number; waiting: string[] },
): string {
  const name = suggestedSets[key].name;
  const waiting = result.waiting.length
    ? ` Not added yet, they need tones or packs first: ${result.waiting.join(', ')}. Get them in Oxidal sounds.`
    : '';
  return result.added
    ? `${name}: added ${result.added} to the end of your set list.${waiting}`
    : `${name} is already in your set list.${waiting}`;
}
