// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import { Caption } from '@oxidal/design-system/components/text';

import {
  chordSheet,
  chordSheetLinks,
  saveChordSheet,
  type SheetDocument,
} from '../../api';
import {
  resolveSheet,
  SHEETS_CHANGED,
} from '../../features/library/sheetResolution';
import type {
  CuedTrack,
  LoopRange,
  SectionCue,
} from '../../generated/contract';
import { friendlyError } from '../../lib/friendlyError';
import { positionAt } from '../../lib/playerClock';
import { SectionPanel } from './SectionPanel';
import { mixSourceOf, useSessionMedia } from './sessionMedia';

async function linked(track: string, original?: string | null) {
  const { links } = await chordSheetLinks();
  const link =
    resolveSheet(links, null, track) ?? resolveSheet(links, null, original);
  return link?.available && link.target.kind === 'track'
    ? { id: link.sheet, asset: link.target.asset }
    : null;
}

/** Only fetch the backing track's sheet when Practice sections are opened. @see docs/media.md */
export function PracticeSections({
  track,
  frame,
  selection,
  protectedMode,
  onLoop,
}: {
  track: CuedTrack;
  frame: number;
  selection: { a: number; b: number | null } | null;
  protectedMode: boolean;
  onLoop: (range: LoopRange | null) => void;
}) {
  const { player, receivedAt, tracks, pending, send } = useSessionMedia();
  const asset = tracks.find((row) => row.id === track.id);
  const original = player?.stems?.source ?? (asset && mixSourceOf(asset));
  const [opened, open] = useState(false);
  const [attempt, refresh] = useState(0);
  const [data, set] = useState<{
    sheet: SheetDocument;
    source: string;
  } | null>();
  const [busy, saving] = useState(false);
  const [error, fail] = useState('');
  const [message, say] = useState('');
  useEffect(() => {
    if (!opened) return;
    let active = true;
    void linked(track.id, original)
      .then(async (link) =>
        link ? { sheet: await chordSheet(link.id), source: link.asset } : null,
      )
      .then(
        (next) => {
          if (active) set(next);
        },
        (reason) => {
          if (active) fail(friendlyError(reason, 'read section cues'));
        },
      );
    return () => {
      active = false;
    };
  }, [opened, attempt, track.id, original]);
  async function save(section_cues: SectionCue[]) {
    if (!data || busy || protectedMode) return false;
    const { sheet, source } = data;
    saving(true);
    fail('');
    say('');
    try {
      const link = await linked(track.id, original);
      if (link?.id !== sheet.id || link.asset !== source)
        throw new Error('The song link changed. Reload cues.');
      const result = await saveChordSheet(sheet.id, {
        title: sheet.title,
        format: sheet.format,
        source: sheet.source,
        expected: sheet.revision,
        section_cues,
      });
      set({ sheet: result.sheet, source });
      say(result.durability_warning || 'Section cues saved.');
      window.dispatchEvent(
        new CustomEvent(SHEETS_CHANGED, { detail: 'section-cues' }),
      );
      return true;
    } catch (reason) {
      fail(
        friendlyError(reason, 'save section cues') +
          ' Reload cues to read the latest song. Reloading discards your cue draft.',
      );
      return false;
    } finally {
      saving(false);
    }
  }
  return (
    <details
      className="min-w-0 border-y border-border text-sm"
      onToggle={(e) => {
        if (e.currentTarget.open) open(true);
      }}
    >
      <summary className="cursor-pointer py-3 font-semibold">
        Section cues
      </summary>
      {opened && (
        <div className="grid min-w-0 gap-2 pb-3">
          {error && (
            <p role="alert" className="text-brand">
              {error}
            </p>
          )}
          {message && <Caption role="status">{message}</Caption>}
          {data ? (
            <SectionPanel
              key={data.sheet.id + data.source}
              sheet={data.sheet}
              track={track}
              source={data.source}
              frame={frame}
              mark={() =>
                Math.min(
                  track.frames - 1,
                  Math.round(
                    positionAt(player, receivedAt, performance.now()) *
                      track.rate,
                  ),
                )
              }
              selection={selection}
              active={player?.range}
              pending={busy || pending}
              protectedMode={protectedMode}
              save={save}
              seek={(at) => void send({ kind: 'seek_to', frame: at }, track.id)}
              loop={onLoop}
            />
          ) : data === null ? (
            <Caption>
              In Library → Songbook, choose a song and use Link to… to connect
              this backing track. Then reload cues.
            </Caption>
          ) : (
            !error && <Caption>Reading Songbook…</Caption>
          )}
          {(!!error || data === null) && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => {
                set(undefined);
                fail('');
                say('');
                refresh((v) => v + 1);
              }}
            >
              Reload cues
            </Button>
          )}
        </div>
      )}
    </details>
  );
}
