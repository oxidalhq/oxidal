// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { publishRig } from '../../api';
import type { RigNativeSource } from '../../generated/contract';
import { readKeepReady, writeKeepReady } from '../../presetChoices';
import { missingModelAdvice, needsModelFiles } from './importFile';
import { presetFromTone } from './newPreset';

/** Both Library entry points save the same independent, one-block rig.
 * @see docs/library.md#gapless-preset-switching */
export function saveBankTone(
  name: string,
  tone: RigNativeSource,
  profile: string,
) {
  if (needsModelFiles(tone.preset)) throw new Error(missingModelAdvice);
  return publishRig(
    presetFromTone(Array.from(name).slice(0, 80).join(''), tone, profile),
  );
}

/** Keep device order and the existing entries' settings, including pinned rigs. */
export async function addToBank(revision: string) {
  const saved = await readKeepReady();
  if (saved.includes(revision)) return saved;
  const next = await writeKeepReady([...saved, revision]);
  if (!next.includes(revision))
    throw new Error('The device did not add this rig to Gapless Bank.');
  return next;
}
