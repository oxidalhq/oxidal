// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  recallOccurrence,
  type SetOrder,
  setOrder,
  type SheetLinks,
  songLinks,
} from '../../api';
import type { LibraryReference } from '../../generated/contract';
import { playScenes, playTone3000 } from '../../presetChoices';
import { confirmLeavingEdits } from '../rig/unsavedGuard';
import { songTrack } from './songTrack';
import type { PractiseSong } from './usePractise';

type Row = SetOrder['entries'][number];

/** The parts a set list song uses. Its track or mix is read when it is cued. */
export function songOfEntry(row: Row, revision: string): PractiseSong {
  const { track, sheet, tempo } = row.entry.settings;
  return {
    name: row.name,
    load: (discard) => recallOccurrence(row.entry.id, revision, discard),
    track: track ? () => songTrack(row.entry.settings) : undefined,
    sheet,
    ownTempo: !!tempo,
  };
}

async function playPreset(preset: LibraryReference) {
  if (preset.kind === 'rig') await playScenes(preset.id);
  else await playTone3000(preset.id, preset.kind === 'owned');
}

export type SheetSong = {
  song: PractiseSong;
  /** Only a track is linked, so the playing preset stays as it is. */
  trackOnly?: string;
};

/**
 * The parts linked to a Songbook sheet. A set list song that uses the sheet
 * comes first, because it also knows the scene, mix and tempo.
 */
export async function songOfSheet(
  sheet: { id: string; title: string },
  links: SheetLinks['links'],
): Promise<SheetSong | 'stay'> {
  const order = await setOrder();
  const row = order.entries.find((r) => r.entry.settings.sheet === sheet.id);
  if (row) return { song: songOfEntry(row, order.revision) };
  const own = links.filter((link) => link.sheet === sheet.id && link.available);
  const target = own.flatMap(({ target }) =>
    target.kind === 'preset' ? [target.preset] : [],
  )[0];
  let track = own.flatMap(({ target }) =>
    target.kind === 'track' ? [target.asset] : [],
  )[0];
  if (!target && !track)
    throw new Error(
      `Link ${sheet.title} to a preset or a backing track first, then practise it.`,
    );
  if (!target)
    return {
      song: { name: sheet.title, track: async () => track, sheet: sheet.id },
      trackOnly: track,
    };
  track ??=
    (await songLinks()).links.find(
      ({ target: linked }) =>
        linked.preset.kind === target.kind && linked.preset.id === target.id,
    )?.asset ?? undefined;
  if (!(await confirmLeavingEdits(sheet.title))) return 'stay';
  return {
    song: {
      name: sheet.title,
      load: () => playPreset(target),
      track: track ? async () => track : undefined,
      sheet: sheet.id,
    },
  };
}
