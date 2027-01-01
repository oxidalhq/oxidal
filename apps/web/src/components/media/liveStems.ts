// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { SongView } from '../../api';
import { blankRecipe } from './stemMix';

/** The command that plays a song's stems in place of the finished song. */
export function stemsOf(
  song: Pick<SongView, 'source' | 'splits' | 'mixes'> | null,
) {
  // Six stems keep the guitar apart, so prefer them.
  const split =
    song?.splits.find((s) => s.mode === 'six') ?? song?.splits.at(-1);
  if (!song || !split) return null;
  return {
    kind: 'cue_stems' as const,
    source: song.source,
    split: split.id,
    recipe:
      song.mixes.find((mix) => mix.split === split.id)?.recipe ??
      blankRecipe(split.mode),
  };
}
