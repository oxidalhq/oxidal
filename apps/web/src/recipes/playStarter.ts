// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  graphAudioState,
  installedLv2,
  playbackState,
  rigAudioCommand,
  rigAudioState,
  rigDocument,
  rigLibrary,
} from '../api';
import type { FactoryRecipe } from '../factoryRecipes';
import { saveRecipe } from '../features/library/oxidal/finish';
import type { RigPage, StreamConfig } from '../generated/contract';

/** A personal copy or an older starter can have the exact same title. */
async function savedStarter(recipe: FactoryRecipe, page: RigPage) {
  const name = `Oxidal · ${recipe.name}`;
  const seen = new Set<string>();
  for (;;) {
    for (const preset of page.presets) {
      if (preset.origin !== 'oxidal_example' || preset.name !== name) continue;
      const { manifest } = await rigDocument(preset.revision);
      const author = manifest.extensions['urn:oxidal:authoring'];
      if (
        author?.origin === 'oxidal_example' &&
        !author.draft &&
        author.factory_recipe === recipe.id &&
        author.factory_version === 1
      )
        return preset.revision;
    }
    if (!page.next) return;
    if (seen.has(page.next))
      throw new Error('Could not finish reading the preset library.');
    seen.add(page.next);
    page = await rigLibrary(page.next);
  }
}

/** Saves a starter preset once, then plays it. */
export async function playStarter(
  recipe: FactoryRecipe,
  chosen: StreamConfig | null,
): Promise<void> {
  const library = await rigLibrary();
  const saved = await savedStarter(recipe, library);
  const [rig, native, graph] = await Promise.all([
    rigAudioState(),
    playbackState(),
    graphAudioState(),
  ]);
  if (saved && rig.phase === 'running' && rig.configured?.revision === saved)
    return;
  // Setup can be open on a second screen. Never release another player's interface.
  if (
    rig.device_owned ||
    native.device_owned ||
    graph.device_owned ||
    rig.phase === 'running'
  )
    throw new Error('Audio is in use. Return to Rig to keep playing.');
  if (rig.configured?.prepared?.length || rig.control?.modified)
    throw new Error(
      'Your rig has prepared sounds or edits. Open Rig to review them first.',
    );
  const stream =
    chosen ??
    rig.configured?.stream ??
    native.configured?.stream ??
    graph.configured?.stream;
  if (!stream)
    throw new Error('Go back and choose your audio interface first.');
  const revision =
    saved ??
    (await saveRecipe(recipe, {
      plugins: await installedLv2(48000),
      profile: library.native_profile,
      source: () => undefined,
    }));
  // Use the observed revision so a concurrent start cannot be overwritten.
  await rigAudioCommand(rig, {
    kind: 'start',
    settings: { revision, stream, recall: null, prepared: [] },
  });
}
