// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useState, useSyncExternalStore } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import {
  type BackupSize,
  LibraryBackup as LibraryBackupView,
  type LibraryLoad,
  type LoadReview,
} from '@oxidal/design-system/patterns/library-backup';

import {
  type BackupSizes,
  backupSizes,
  libraryBackup,
  type RestoreState,
} from './api';
import { useProtect } from './components/media/sessionMedia';
import { dataSize } from './lib/dataSize';
import { friendlyError } from './lib/friendlyError';
import {
  type LibraryLoader,
  libraryLoader,
  type LoadView,
} from './lib/libraryLoad';

type Review = NonNullable<RestoreState['review']>;

const ITEMS: Record<Review['items'][number]['item'], string> = {
  presets: 'Presets',
  earlier_versions: 'Preset parts and earlier versions',
  captures: 'NAM captures and IRs',
  recordings: 'Recordings',
  stems: 'Stems',
  mixes: 'Mixes',
  song_plans: 'Song plans',
  notes: 'Canvas notes',
};
const SETTINGS: Record<Review['settings'][number]['settings'], string> = {
  set_list: 'Set list and preset names',
  descriptions: 'Descriptions',
  midi_map: 'MIDI map',
  knob_mappings: 'Knob mappings',
  folders: 'Folders',
  boosts: 'Boosts',
  blends: 'Scene blends',
  morph: 'Morph',
  loudness: 'Loudness measurements',
  guitars: 'Guitars',
  venue_eq: 'Venue EQ profiles',
  block_settings: 'Saved block settings',
  chord_sheets: 'Chord sheets',
  song_links: 'Backing track links',
  downloaded_captures: 'List of downloaded captures',
  taste: 'Notes for your assistant',
};

function sizeText(sizes: BackupSizes | null): BackupSize | null {
  if (!sizes) return null;
  return {
    library: dataSize(sizes.library_bytes),
    recordings: sizes.recordings
      ? {
          count: sizes.recordings,
          size: dataSize(sizes.recordings_bytes),
        }
      : undefined,
  };
}

function reviewText(review: Review): LoadReview {
  const day = review.created_at
    ? new Date(review.created_at).toLocaleDateString(undefined, {
        dateStyle: 'long',
      })
    : 'on an unknown date';
  return {
    made: `Saved ${day}${review.version ? ` by Oxidal ${review.version}` : ''}`,
    counts: review.items.map((line) => ({
      label: ITEMS[line.item],
      add: line.add,
      here: line.here,
    })),
    settings: review.settings.map((line) => ({
      label: SETTINGS[line.settings],
      add: line.add,
      kept: line.kept,
    })),
    wholeSetList: review.whole_set_list,
    problems: review.problems,
    problemCount: review.problem_count,
    size: review.add_bytes > 0 ? dataSize(review.add_bytes) : undefined,
    changes:
      review.items.some((line) => line.add > 0) ||
      review.settings.some((line) => line.add > 0),
  };
}

const percent = (part: number, all: number) =>
  all > 0 ? Math.min(100, Math.floor((part / all) * 100)) : 0;

function loadText({ status, sending, paused }: LoadView): LibraryLoad | null {
  const load = status?.restore;
  if (!load) return null;
  const { name } = load;
  switch (load.phase) {
    case 'receiving':
      return {
        phase: paused ? 'paused' : sending ? 'sending' : 'elsewhere',
        name,
        percent: percent(load.received, load.bytes),
      };
    case 'checking':
      return {
        phase: 'checking',
        name,
        percent: percent(load.checked, load.check_bytes),
      };
    case 'ready':
      return load.review
        ? { phase: 'ready', name, review: reviewText(load.review) }
        : null;
    case 'restoring':
      return { phase: 'adding', name };
    case 'done':
      return { phase: 'done', name };
    case 'refused':
      return {
        phase: 'refused',
        name,
        reason: load.reason ?? 'The file cannot be used.',
      };
  }
}

/**
 * Settings, Maintenance: save the library as a file, or load one. The device
 * checks the file and says what it would add before anything changes.
 * @see docs/library.md#library-backup
 */
export function LibraryBackup({
  connected,
  loader = libraryLoader,
}: {
  connected: boolean;
  loader?: LibraryLoader;
}) {
  const view = useSyncExternalStore(loader.subscribe, loader.snapshot);
  const protect = useProtect(connected);
  const [sizes, setSizes] = useState<BackupSizes | null>(null);
  const [recordings, setRecordings] = useState(true);
  const [sizeError, setSizeError] = useState<unknown>(null);
  const done = view.status?.restore?.phase === 'done';

  useEffect(() => {
    if (connected) void loader.refresh();
  }, [connected, loader]);
  // A finished load changes how large the next backup is.
  useEffect(() => {
    if (!connected) return;
    let active = true;
    backupSizes().then(
      (next) => {
        if (!active) return;
        setSizes(next);
        setSizeError(null);
      },
      (error: unknown) => active && setSizeError(error),
    );
    return () => {
      active = false;
    };
  }, [connected, done]);

  const unfinished = view.status?.unfinished ?? false;
  const notice = view.error
    ? {
        tone: 'error' as const,
        text: friendlyError(view.error, 'load this backup'),
      }
    : unfinished
      ? {
          tone: 'error' as const,
          text: 'An earlier backup did not finish loading. Restart Oxidal to finish it.',
          action: (
            <Button
              size="sm"
              variant="outline"
              onClick={() => void loader.close()}
            >
              Remove it
            </Button>
          ),
        }
      : sizeError
        ? {
            tone: 'error' as const,
            text: friendlyError(sizeError, 'measure your library'),
          }
        : protect
          ? {
              tone: 'info' as const,
              text: 'Protect is on. You can save a backup, but not load one.',
            }
          : undefined;
  return (
    <LibraryBackupView
      size={sizeText(sizes)}
      recordings={recordings}
      onRecordings={setRecordings}
      href={
        connected ? libraryBackup(recordings && !!sizes?.recordings) : undefined
      }
      load={loadText(view)}
      notice={notice}
      loadDisabled={!connected || protect || unfinished}
      busy={!connected}
      onFile={(file) => void loader.send(file)}
      onAdd={() => void loader.add()}
      onCancel={() => void loader.close()}
      onClose={() => void loader.close()}
    />
  );
}
