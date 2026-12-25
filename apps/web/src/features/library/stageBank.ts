// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { rigDocument, type RigPage, voiceCaptures } from '../../api';
import { allFactoryRecipes } from '../../factoryCatalog';
import {
  type FactoryRecipe,
  factoryRoles,
  recipeEffects,
} from '../../factoryRecipes';
import { factoryVoices } from '../../factoryVoices';
import type { RigDocument, VoiceCapture } from '../../generated/contract';
import type { BankEntry } from '../../presetChoices';
import { readScenes } from '../../sceneFormat';
import { builtName } from './oxidal/oxidalSounds.model';

/** Four switches per page. These are recipe IDs, never device revisions.
 * @see docs/midi.md#chocolate-1 */
const pages = [
  ['Blues to metal', ['CR-02', 'CL-06', 'RK-04', 'MT-24']],
  ['Rhythm guitar', ['CL-21', 'CL-11', 'CR-09', 'RK-05']],
  ['Blues and leads', ['ST-07', 'AR-13', 'AR-02', 'RK-02']],
  ['Clean and bright', ['CL-20', 'CL-13', 'CL-15', 'CL-08']],
  ['Blues and fuzz', ['AR-18', 'AR-21', 'CR-10', 'AR-42']],
  ['Arena rock', ['CL-05', 'CR-12', 'RK-12', 'RK-08']],
  ['Progressive and heavy', ['MT-02', 'AR-34', 'AR-06', 'MT-03']],
  ['Space and swells', ['CL-10', 'WS-01', 'ST-02', 'SG-01']],
] as const;

const recipes = new Map(allFactoryRecipes.map((r) => [r.id, r]));

/** Only accept saved examples built with the player's registered captures.
 * A matching title alone could select a personal copy or a different rig. */
function matches(
  recipe: FactoryRecipe,
  { manifest }: RigDocument,
  captures: VoiceCapture[],
) {
  const author = manifest.extensions['urn:oxidal:authoring'];
  if (
    author?.origin !== 'oxidal_example' ||
    author.draft ||
    author.factory_recipe !== recipe.id ||
    author.factory_version !== 1
  )
    return false;
  const scenes = readScenes<{ scenes: { name: string }[] }>(manifest)?.scenes;
  if (
    scenes?.length !== 4 ||
    !scenes.every((s, i) => s.name === recipe.scenes[i]?.name)
  )
    return false;
  // A saved example can predate a change of pedals in the catalogue.
  const pedals = manifest.oxidal?.lv2 ?? [];
  if (
    !pedals.length ||
    pedals.some((p) => !p.pluginUri.startsWith('urn:oxidal:plugin:'))
  )
    return false;
  const pitch = downOne(recipe);
  if (
    pitch &&
    !manifest.oxidal?.lv2.some(
      (f) =>
        f.pluginUri === 'urn:oxidal:plugin:pitch#stereo' &&
        f.controls.semitones === -1 &&
        f.controls.mix === 1,
    )
  )
    return false;
  if (
    recipeEffects(recipe).some(
      (e) => 'plugin' in e && e.plugin === 'Oxidal Wah (Stereo)',
    ) &&
    !manifest.oxidal?.lv2.some(
      (f) => f.pluginUri === 'urn:oxidal:plugin:wah#stereo',
    )
  )
    return false;
  const hashes = new Set<string>();
  for (const role of factoryRoles(recipe)) {
    const allowed = captures.filter(
      (c) =>
        !c.source.preset.factory &&
        factoryVoices[role].captures.some(
          (v) =>
            v.tone === c.tone_id && (v.model == null || v.model === c.model_id),
        ),
    );
    if (
      !allowed.some((c) =>
        manifest.resources.some((r) => r.sha256 === c.source.preset.sha256),
      )
    )
      return false;
    for (const c of allowed) hashes.add(c.source.preset.sha256);
  }
  return manifest.resources.every(
    (r) =>
      (r.kind !== 'tone3000-preset' && r.kind !== 'tone3000-source') ||
      hashes.has(r.sha256),
  );
}

function downOne(recipe: FactoryRecipe) {
  return recipe.before.some(
    (e) =>
      'plugin' in e &&
      e.plugin === 'Oxidal Pitch (Stereo)' &&
      e.controls?.semitones === -1 &&
      e.controls.mix === 1,
  );
}

// Report only uniform saved choices. Running settings come from the worker.
function savedQuality({ manifest }: RigDocument) {
  if (manifest.extensions['urn:oxidal:processing:1']?.enabled) return;
  const settings =
    manifest.extensions['urn:oxidal:native-settings:1']?.instances;
  const choices = new Set<string>();
  for (const { id, partition } of manifest.tone3000.instances) {
    if (partition) return;
    const row = settings?.[id];
    const size = row?.nam_size;
    const factor = row?.parameters?.osFactor;
    if (
      (size !== 0 && size !== 1) ||
      row?.parameters?.osEnabled !== 1 ||
      (factor !== 0 && factor !== 0.5 && factor !== 1)
    )
      return;
    choices.add(
      `${size === 1 ? 'Full' : 'Lite'} · ${factor === 0 ? 2 : factor === 0.5 ? 4 : 8}×`,
    );
  }
  if (choices.size === 1) return [...choices][0];
}

export async function stageBank(rigs: RigPage['presets'], bank: BankEntry[]) {
  const { captures } = await voiceCaptures();
  const result = [];
  const membersByRevision = new Set(bank.map((e) => e.revision));
  for (const [title, ids] of pages) {
    const slots = [];
    for (const id of ids) {
      const recipe = recipes.get(id)!;
      // A Live copy is an explicit bank choice. Adding a page must never
      // substitute it for the original by title alone.
      const titles = [builtName(recipe), recipe.name];
      const candidates = rigs.filter(
        (r) =>
          r.origin === 'oxidal_example' &&
          (titles.includes(r.name) ||
            (membersByRevision.has(r.revision) &&
              titles.some((name) => r.name === name + ' · Live'))),
      );
      const verified: string[] = [];
      const qualities = new Map<string, string | undefined>();
      for (const candidate of candidates) {
        const document = await rigDocument(candidate.revision);
        if (matches(recipe, document, captures)) {
          verified.push(candidate.revision);
          qualities.set(candidate.revision, savedQuality(document));
        }
      }
      const members = bank.filter((entry) => verified.includes(entry.revision));
      const revision =
        members.length === 1
          ? members[0]!.revision
          : verified.length === 1
            ? verified[0]
            : undefined;
      slots.push({
        name: recipe.name,
        opening: recipe.openingScene ?? recipe.scenes[0]!.name,
        down: downOne(recipe),
        quality: revision ? qualities.get(revision) : undefined,
        revision,
        entry: members.length === 1 ? members[0]!.id : undefined,
        ambiguous: members.length > 1 || (!revision && verified.length > 1),
      });
    }
    result.push({ title, slots });
  }
  return result;
}
