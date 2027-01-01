// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useRef, useState } from 'react';

import { useConfirm } from '@oxidal/design-system/components/confirm';
import { parseSong } from '@oxidal/design-system/lib/song';

import {
  chordSheet,
  monitoring,
  practiceTiming,
  sendMetronome,
  sendTempo,
} from '../../api';
import { useSessionMedia } from '../../components/media/sessionMedia';
import { errorDetails, friendlyError } from '../../lib/friendlyError';
import { refreshMonitorFeed } from '../../monitorFeed';
import { setPerform } from '../../performState';
import { type DockToolId, requestTools } from '../dock/toolNavigation';

/** What one song needs for practice. A part it does not have is left out. */
export type PractiseSong = {
  name: string;
  /** Loads the preset. `discard` means the player agreed to lose its edits. */
  load?: (discard: boolean) => Promise<void>;
  /** The backing track or saved mix, read again when it is needed. */
  track?: () => Promise<string | null | undefined>;
  sheet?: string | null;
  /** The song stores its own tempo, which the device sets with the preset. */
  ownTempo?: boolean;
};

/** The track's analysed tempo, or the one written in the chord sheet. */
async function setSongTempo(track?: string | null, sheet?: string | null) {
  const timing = track ? await practiceTiming(track).catch(() => null) : null;
  if (timing?.bpm) {
    const tempo = (await monitoring()).tempo;
    if (tempo && tempo.source !== 'song')
      await sendTempo({
        kind: 'select',
        source: 'song',
        expected_revision: tempo.revision,
      });
    return;
  }
  if (!sheet) return;
  const written = await chordSheet(sheet);
  const bpm = parseSong(written.source, written.format, written.title).tempo;
  if (bpm && bpm >= 40 && bpm <= 240) await sendTempo({ kind: 'set', bpm });
}

/**
 * Gets a song ready to practise with one press: its preset, backing track,
 * tempo and chord sheet. The track is cued, not started, and the metronome is
 * switched off so only one click can be on.
 * @see docs/media.md#practise-a-song
 */
export function usePractise(onReady: () => void) {
  const { player, send, ready } = useSessionMedia();
  const { ask, dialog } = useConfirm();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const running = useRef(false);

  async function load(song: PractiseSong) {
    if (!song.load) return true;
    try {
      await song.load(false);
    } catch (cause) {
      if (!/unsaved changes/.test(errorDetails(cause))) throw cause;
      const agreed = await ask({
        title: 'Discard unsaved changes?',
        body: `The preset that is playing has unsaved changes. Practising ${song.name} will discard them. To keep them, save the preset in the Rig first.`,
        confirm: 'Discard and practise',
      });
      if (!agreed) return false;
      await song.load(true);
    }
    return true;
  }

  async function practise(song: PractiseSong) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      const track = ready && song.track ? await song.track() : null;
      if (ready && song.track && !track)
        throw new Error('This backing track is no longer available.');
      if (
        track &&
        player?.state === 'playing' &&
        player.track?.id !== track &&
        !(await ask({
          title: `Practise ${song.name}?`,
          body: `“${player.track?.title ?? 'Another track'}” is playing. It stops and this song's track is cued.`,
          confirm: 'Stop and practise',
        }))
      )
        return;
      if (!(await load(song))) return;
      // The player says why when it refuses.
      if (
        track &&
        player?.track?.id !== track &&
        !(await send({ kind: 'cue', asset: track }))
      )
        throw new Error('The preset is loaded, but its track was not cued.');
      if (!song.ownTempo) await setSongTempo(track, song.sheet);
      await sendMetronome({ kind: 'stop' });
      refreshMonitorFeed();
      // Gig Mode hides the chord sheet and the player.
      setPerform({ on: false });
      onReady();
      const tools: DockToolId[] = [];
      if (song.sheet) tools.push('sheet');
      if (track) tools.push('player');
      requestTools(tools);
    } catch (cause) {
      setError(friendlyError(cause, `get ${song.name} ready`));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return { practise, busy, error, dialog };
}
