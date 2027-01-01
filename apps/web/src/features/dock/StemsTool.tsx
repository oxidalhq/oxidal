// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';

import { type SongView, songView } from '../../api';
import { stemsOf } from '../../components/media/liveStems';
import { useSessionMedia } from '../../components/media/sessionMedia';
import { LiveStemsPanel } from '../../components/media/StemMixer';

/**
 * Stems for the cued track. A split song plays as one finished track until
 * its stems are asked for, so that is offered here.
 * @see docs/media.md#stems
 */
export function StemsTool() {
  const { player, split, ready, send } = useSessionMedia();
  const track = player?.track?.id;
  const stems = player?.stems;
  const [song, setSong] = useState<SongView | null>(null);
  useEffect(() => {
    if (!track || stems) return;
    let active = true;
    void songView(track).then(
      (view) => active && setSong(view),
      () => active && setSong(null),
    );
    return () => {
      active = false;
    };
  }, [track, stems, split?.phase]);
  const command = song && song.source === track ? stemsOf(song) : null;
  return (
    <>
      {split?.phase === 'running' && (
        <p role="status" className="m-0 mb-3 text-sm">
          Splitting · {split.percent}%
        </p>
      )}
      {stems ? (
        <LiveStemsPanel faders />
      ) : command ? (
        <div className="grid justify-items-start gap-3 text-sm">
          <p className="m-0">
            This plays the finished song. Play its stems to make room for your
            part.
          </p>
          <Button
            variant="outline"
            disabled={!ready}
            onClick={() => void send(command)}
          >
            Play its stems
          </Button>
        </div>
      ) : (
        <p className="m-0 text-sm text-muted-foreground">
          {track
            ? 'This track has no stems. Choose a split song in the Player, or split this one in Library › Stems.'
            : 'Choose a split song in the Player first.'}
        </p>
      )}
    </>
  );
}
