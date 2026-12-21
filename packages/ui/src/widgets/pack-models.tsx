// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { DownloadSimple, SpeakerHigh } from '@phosphor-icons/react';
import { useState } from 'react';

import { Button } from '../components/ui/button';
import { Caption, Eyebrow } from '../components/ui/text';
import { cn } from '../lib/cn';

/** One model in a TONE3000 tone, as the block editor lists it. */
export type PackModel = {
  id: string;
  name: string;
  /** Such as "A2 · Standard". */
  detail?: string;
  onDevice: boolean;
  playing?: boolean;
};

/** Rows shown before "Show all", so the editor never scrolls inside itself. */
const FIRST = 6;

/**
 * Every model in the tone a capture block plays, as TONE3000 asks a tone's
 * details to offer. A model on the device plays at once; any other model
 * downloads first and plays in this block, where it can be kept or undone.
 * @see docs/interface.md
 */
export function PackModels({
  models,
  getting,
  disabled = false,
  note,
  onPlay,
  onGet,
}: {
  models: PackModel[];
  /** The model downloading now, if any. */
  getting?: string;
  disabled?: boolean;
  /** Why the list may be short, such as being offline. */
  note?: string;
  onPlay: (id: string) => void;
  onGet?: (id: string) => void;
}) {
  const [all, setAll] = useState(false);
  const playing = models.findIndex((m) => m.playing);
  // Keep the playing model in view when the list is folded.
  const shown =
    all || models.length <= FIRST
      ? models
      : models.filter((_, i) => i < FIRST || i === playing);
  const local = models.filter((m) => m.onDevice).length;
  return (
    <section aria-label="Models in this tone" className="grid gap-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <Eyebrow>Models in this tone · {models.length}</Eyebrow>
        <Caption>
          {local === models.length
            ? 'All on this device'
            : `${local} on this device`}
        </Caption>
      </div>
      <ul className="m-0 grid list-none gap-1 p-0">
        {shown.map((m) => {
          const busy = getting === m.id;
          const act = m.onDevice ? onPlay : onGet;
          return (
            <li key={m.id}>
              <button
                type="button"
                disabled={disabled || !!getting || m.playing || !act}
                aria-current={m.playing ? 'true' : undefined}
                onClick={() => act?.(m.id)}
                className={cn(
                  'grid min-h-touch w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 rounded-md border border-border px-2.5 py-1.5 text-left text-sm hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring disabled:hover:bg-transparent',
                  m.playing && 'border-foreground bg-accent',
                  disabled && !m.playing && 'opacity-60',
                )}
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">{m.name}</span>
                  {m.detail && (
                    <span className="block truncate text-xs text-muted-foreground">
                      {m.detail}
                    </span>
                  )}
                </span>
                <span className="flex items-center gap-1 text-xs whitespace-nowrap">
                  {m.playing ? (
                    <>
                      <SpeakerHigh aria-hidden="true" /> Playing
                    </>
                  ) : busy ? (
                    'Getting…'
                  ) : m.onDevice ? (
                    'On device'
                  ) : (
                    <>
                      <DownloadSimple aria-hidden="true" /> Get
                    </>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {models.length > FIRST && (
        <Button
          variant="ghost"
          size="sm"
          className="justify-self-start"
          aria-expanded={all}
          onClick={() => setAll(!all)}
        >
          {all ? 'Show fewer' : `Show all ${models.length}`}
        </Button>
      )}
      {(note || (onGet && local < models.length)) && (
        <Caption>
          {note ??
            'Get downloads a model and plays it in this block. Undo or discard the change to go back.'}
        </Caption>
      )}
    </section>
  );
}
