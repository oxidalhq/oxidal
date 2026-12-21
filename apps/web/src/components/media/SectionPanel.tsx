// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useMemo, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import { Caption } from '@oxidal/design-system/components/text';
import { parseSong } from '@oxidal/design-system/lib/song';

import type { SheetDocument } from '../../api';
import type {
  CuedTrack,
  LoopRange,
  SectionCue,
} from '../../generated/contract';
import { clock } from '../../lib/playerClock';
import { sectionTiming } from './sectionTiming';

type Props = {
  sheet: SheetDocument;
  track: CuedTrack;
  source: string;
  frame: number;
  mark?: () => number;
  selection: { a: number; b: number | null } | null;
  active?: LoopRange | null;
  pending: boolean;
  protectedMode: boolean;
  save: (cues: SectionCue[]) => Promise<boolean>;
  seek: (frame: number) => void;
  loop: (range: LoopRange | null) => void;
};
function showEditor(node: HTMLFormElement | null) {
  node?.scrollIntoView?.({ block: 'nearest' });
}
function time(cue: SectionCue) {
  return (
    clock(cue.a / cue.rate) +
    (cue.b != null ? ' – ' + clock(cue.b / cue.rate) : '')
  );
}

/** Source-frame cues never initiate a rig or scene change. @see docs/media.md */
export function SectionPanel({
  sheet,
  track,
  source,
  frame,
  mark,
  selection,
  active,
  pending,
  protectedMode,
  save,
  seek,
  loop,
}: Props) {
  const [draft, edit] = useState<{ cue: SectionCue; original?: SectionCue }>();
  const [removing, remove] = useState<SectionCue>();
  const cues = sheet.section_cues ?? [];
  const headings = useMemo(
    () =>
      parseSong(sheet.source, sheet.format, sheet.title).lines.flatMap(
        (line) => (line.kind === 'section' ? [line.text] : []),
      ),
    [sheet],
  );
  const { current, overlap, next, available, unavailable } = sectionTiming(
    cues,
    track,
    frame,
    source,
  );
  const locked = protectedMode || pending;
  const canSaveRange =
    selection?.b != null &&
    selection.b - selection.a >= Math.ceil(track.rate / 4) &&
    selection.b <= track.frames;
  function begin(at: number, b?: number | null) {
    edit({
      cue: {
        asset: source,
        rate: track.rate,
        frames: track.frames,
        a: at,
        b,
        name: '',
      },
    });
    remove(undefined);
  }
  const duplicate =
    draft &&
    available.some(
      (c) =>
        c !== draft.original &&
        c.a === draft.cue.a &&
        (c.b ?? null) === (draft.cue.b ?? null),
    );
  async function submit() {
    if (!draft || duplicate || locked || !draft.cue.name.trim()) return;
    const cue = {
      ...draft.cue,
      name: draft.cue.name.trim(),
      scene: draft.cue.scene?.trim() || undefined,
    };
    const updated = draft.original
      ? cues.map((c) => (c === draft.original ? cue : c))
      : [...cues, cue];
    if (await save(updated)) edit(undefined);
  }
  return (
    <div className="grid min-w-0 gap-3 text-sm">
      <Caption>
        {sheet.title} · Scene names are reminders. Cue and Loop only move the
        track.
      </Caption>
      {overlap && <Caption>Overlapping cues here. Choose a cue below.</Caption>}
      {(current || next) && (
        <div className="grid gap-1 border-l-2 border-brand pl-3 wrap-anywhere">
          {current && (
            <strong>
              Now · {current.name}
              {current.scene && ' / ' + current.scene}
            </strong>
          )}
          {next && (
            <Caption>
              Next · {next.name}
              {next.scene && ' / ' + next.scene} · {clock(next.a / next.rate)}
            </Caption>
          )}
        </div>
      )}
      {unavailable > 0 && (
        <p role="status">
          Track length or sample rate changed. {unavailable} saved cues are
          unavailable.
        </p>
      )}
      {protectedMode && (
        <Caption>Turn off Protect to edit section cues.</Caption>
      )}
      {!draft && !removing && !protectedMode && (
        <>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={pending || frame >= track.frames}
              onClick={() => begin(mark?.() ?? frame)}
            >
              Mark here
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={pending || !canSaveRange}
              onClick={() => {
                if (selection && canSaveRange) begin(selection.a, selection.b);
              }}
            >
              Save A–B
            </Button>
          </div>
          {!canSaveRange && (
            <Caption>
              Set A and B at least a quarter second apart to save a loop.
            </Caption>
          )}
        </>
      )}
      {draft && (
        <form
          ref={showEditor}
          className="grid min-w-0 gap-2 rounded-lg border border-border p-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <strong className="font-mono text-sm">{time(draft.cue)}</strong>
          {headings.length > 0 && (
            <div
              className="flex max-h-28 flex-wrap gap-1 overflow-y-auto"
              role="group"
              aria-label="Song headings"
            >
              {headings.map((name, i) => (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  key={i}
                  disabled={locked}
                  className="max-w-full"
                  onClick={() =>
                    edit({
                      ...draft,
                      cue: { ...draft.cue, name: name.slice(0, 120) },
                    })
                  }
                >
                  <span className="truncate">
                    {i + 1} · {name}
                  </span>
                </Button>
              ))}
            </div>
          )}
          <label className="grid min-w-0 gap-1">
            Section name
            <input
              className="min-h-touch min-w-0 rounded-lg border border-input bg-background px-3"
              required
              disabled={locked}
              maxLength={120}
              placeholder="Chorus"
              value={draft.cue.name}
              onChange={(e) =>
                edit({ ...draft, cue: { ...draft.cue, name: e.target.value } })
              }
            />
          </label>
          <label className="grid min-w-0 gap-1">
            Scene reminder (optional)
            <input
              className="min-h-touch min-w-0 rounded-lg border border-input bg-background px-3"
              disabled={locked}
              maxLength={120}
              placeholder="Lead"
              value={draft.cue.scene ?? ''}
              onChange={(e) =>
                edit({ ...draft, cue: { ...draft.cue, scene: e.target.value } })
              }
            />
          </label>
          {draft.original && (
            <div className="flex flex-wrap gap-1">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={locked || frame >= track.frames}
                onClick={() =>
                  edit({
                    ...draft,
                    cue: { ...draft.cue, a: mark?.() ?? frame, b: null },
                  })
                }
              >
                Use playhead
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={locked || !canSaveRange}
                onClick={() => {
                  if (selection && canSaveRange)
                    edit({ ...draft, cue: { ...draft.cue, ...selection } });
                }}
              >
                Use A–B
              </Button>
            </div>
          )}
          {duplicate && (
            <p role="alert">
              This timing is already saved. Edit that cue or change the
              selection.
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              disabled={pending}
              onClick={() => edit(undefined)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={locked || duplicate || !draft.cue.name.trim()}
            >
              Save cue
            </Button>
          </div>
        </form>
      )}
      {available.map((c) => {
        const looping = !!active && active.a === c.a && active.b === c.b;
        return (
          <div
            className="grid min-w-0 gap-1 border-t border-border pt-2"
            role="group"
            aria-label={c.name + ' · ' + time(c)}
            key={JSON.stringify([c.asset, c.a, c.b])}
          >
            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
              <strong className="wrap-anywhere">{c.name}</strong>
              <span className="font-mono text-xs">{time(c)}</span>
            </div>
            {c.scene && <Caption>Scene · {c.scene}</Caption>}
            {removing === c ? (
              <div>
                <p>Remove this cue from the song?</p>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    disabled={pending}
                    variant="ghost"
                    onClick={() => remove(undefined)}
                  >
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    disabled={locked}
                    variant="destructive"
                    onClick={async () => {
                      if (await save(cues.filter((item) => item !== c)))
                        remove(undefined);
                    }}
                  >
                    Remove cue
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-1">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={() => seek(c.a)}
                >
                  Cue
                </Button>
                {c.b != null && (
                  <Button
                    size="sm"
                    variant={looping ? 'default' : 'outline'}
                    disabled={pending}
                    aria-pressed={looping}
                    onClick={() => loop(looping ? null : { a: c.a, b: c.b! })}
                  >
                    {looping ? 'End loop' : 'Loop'}
                  </Button>
                )}
                {!draft && !removing && !protectedMode && (
                  <>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={pending}
                      onClick={() => edit({ cue: c, original: c })}
                    >
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={pending}
                      onClick={() => remove(c)}
                    >
                      Remove
                    </Button>
                  </>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
