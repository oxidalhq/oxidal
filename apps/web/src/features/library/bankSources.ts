// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { rigNativeSources, voiceCaptures } from '../../api';
import type { RigNativeSource } from '../../generated/contract';
import { choiceKey } from '../../presetChoices';
import { needsModelFiles } from './importFile';

type Chain = {
  id: string;
  name: string;
  source: 'mine' | 'tone3000';
  detail: string;
  disabledReason?: string;
  tone: RigNativeSource;
};

/** Use the local files and labels, never a remote search or the playing draft.
 * @see docs/library.md#gapless-preset-switching */
export async function bankChains(signal: AbortSignal) {
  const [tones, voices] = await Promise.all([
    rigNativeSources(signal),
    voiceCaptures(signal).catch(() => null),
  ]);
  // Downloads for individual amp slots aren't standalone presets.
  const captures = new Set(
    (voices?.captures ?? []).flatMap(({ source }) =>
      source.source.kind === 'owned' ? [source.source.preset] : [],
    ),
  );
  const chains = new Map<string, Chain>();
  for (const tone of tones) {
    const { source, preset } = tone;
    if (source.kind !== 'original' && source.kind !== 'owned') continue;
    const owned = source.kind === 'owned';
    if (owned && captures.has(source.preset)) continue;
    const id = choiceKey({ kind: 'tone3000', owned, id: source.preset });
    chains.set(id, {
      id,
      name: preset.name,
      source: owned ? 'mine' : 'tone3000',
      detail: `TONE3000 · ${preset.block_count} ${preset.block_count === 1 ? 'block' : 'blocks'} · ${source.preset.slice(0, 8)}`,
      disabledReason: needsModelFiles(preset)
        ? 'Missing models. Open this preset in TONE3000 to get its captures.'
        : undefined,
      tone,
    });
  }
  return chains;
}
