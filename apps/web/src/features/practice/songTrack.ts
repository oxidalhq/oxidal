// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { type SetOrder, songView } from '../../api';

type Settings = SetOrder['entries'][number]['entry']['settings'];

/** The recording a set list song plays: its chosen mix, or the track itself.
 * Nothing when the mix has been deleted. */
export async function songTrack({ track, mix }: Settings) {
  if (!track || !mix) return track;
  return (await songView(track)).mixes.find((m) => m.id === mix)?.asset;
}
