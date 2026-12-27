// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { Pause, Play } from '@phosphor-icons/react';

import { Button } from '../components/ui/button';
import {
  TrackList,
  TrackListItem,
  TrackListItemActions,
  TrackListItemContent,
  TrackListItemDescription,
  TrackListItemDuration,
  TrackListItemIndex,
  TrackListItemTitle,
} from '../focus/audiocn/track-list';
import { formatTime } from '../lib/time';

export type SongRow = {
  id: string;
  title: string;
  /** What pressing the title does, for a screen reader. */
  openLabel: string;
  caption?: string;
  /** Seconds. */
  duration: number;
  active: boolean;
  playing: boolean;
};

/**
 * Backing tracks in playing order: press a title to open the song, or play
 * it from the list.
 * @see docs/interface.md
 */
export function SongList({
  label,
  songs,
  onOpen,
  onPlay,
}: {
  label: string;
  songs: SongRow[];
  onOpen: (id: string) => void;
  onPlay: (id: string) => void;
}) {
  return (
    <TrackList aria-label={label} className="m-0 list-none p-0">
      {songs.map((song, index) => (
        <TrackListItem
          key={song.id}
          active={song.active}
          playing={song.playing}
          tabIndex={-1}
          className="min-h-14"
        >
          <TrackListItemIndex>{index + 1}</TrackListItemIndex>
          <TrackListItemContent>
            <TrackListItemTitle>
              <button
                type="button"
                aria-label={song.openLabel}
                className="max-w-full truncate text-left before:absolute before:inset-0 before:rounded-lg focus-visible:outline-none focus-visible:before:outline-2 focus-visible:before:outline-ring"
                onClick={() => onOpen(song.id)}
              >
                {song.title}
              </button>
            </TrackListItemTitle>
            {song.caption && (
              <TrackListItemDescription>
                {song.caption}
              </TrackListItemDescription>
            )}
          </TrackListItemContent>
          <TrackListItemDuration>
            {formatTime(song.duration)}
          </TrackListItemDuration>
          <TrackListItemActions className="relative">
            <Button
              variant="ghost"
              size="icon"
              aria-label={(song.playing ? 'Pause ' : 'Play ') + song.title}
              onClick={() => onPlay(song.id)}
            >
              {song.playing ? <Pause aria-hidden /> : <Play aria-hidden />}
            </Button>
          </TrackListItemActions>
        </TrackListItem>
      ))}
    </TrackList>
  );
}
