// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { CaretDown, DownloadSimple, SpeakerHigh } from '@phosphor-icons/react';
import { useState } from 'react';

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '../components/ui/popover';
import { Skeleton } from '../components/ui/states';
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

const GET_NOTE =
  'Get downloads a model and plays it in this block. Undo or discard the change to go back.';

const ROW =
  'grid min-h-touch w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 rounded-md border border-border px-2.5 py-1.5 text-left text-sm';

/** A row's place while TONE3000 answers. Each bar sits in a line of text. */
function WaitingRow({ index }: { index: number }) {
  return (
    <div className={ROW}>
      <div className="min-w-0">
        <div className="flex items-center">
          &#8203;
          <Skeleton className={cn('h-3', index % 2 ? 'w-1/2' : 'w-2/3')} />
        </div>
        <div className="flex items-center text-xs">
          &#8203;
          <Skeleton className="h-2.5 w-8" />
        </div>
      </div>
      <Skeleton className="h-3 w-10" />
    </div>
  );
}

/**
 * The model a capture block plays, on one row that keeps its height. It opens
 * every model in the tone over the form, as TONE3000 asks a tone's details to
 * offer, so nothing below it moves while the list loads. A model on the device
 * plays at once; any other downloads first, and can be kept or undone.
 * @see docs/interface.md
 */
export function PackModels({
  models,
  current,
  loading = false,
  expected,
  getting,
  disabled = false,
  note,
  onPlay,
  onGet,
}: {
  models: PackModel[];
  /** The playing model's name, when it is known before the list. */
  current?: string;
  /** The rest of the list is on its way: hold its place. */
  loading?: boolean;
  /** How many models the tone has, when that is known before the list. */
  expected?: number;
  /** The model downloading now, if any. */
  getting?: string;
  disabled?: boolean;
  /** Why the list may be short, such as being offline. */
  note?: string;
  onPlay: (id: string) => void;
  onGet?: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const local = models.filter((m) => m.onDevice).length;
  const total = loading
    ? Math.max(expected ?? 0, models.length)
    : models.length;
  const waiting = loading ? Math.max(0, (total || 3) - models.length) : 0;
  const playing =
    models.find((m) => m.playing)?.name ?? current ?? 'Choose a model';
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            ROW,
            'min-h-12 hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring',
          )}
        >
          <span className="min-w-0">
            <span className="block text-xs text-muted-foreground">Model</span>{' '}
            <span className="block truncate font-medium">{playing}</span>
          </span>{' '}
          <span className="flex items-center gap-1.5 text-xs whitespace-nowrap">
            {getting
              ? 'Getting…'
              : total > 0
                ? `${total} ${total === 1 ? 'model' : 'models'}`
                : ''}
            <CaretDown aria-hidden="true" />
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        aria-label="Models in this tone"
        aria-busy={loading || undefined}
        className="grid max-h-[min(26rem,var(--radix-popover-content-available-height))] w-[max(18rem,var(--radix-popover-trigger-width))] grid-rows-[auto_minmax(0,1fr)_auto] gap-2"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <Eyebrow>Models in this tone{total ? ` · ${total}` : ''}</Eyebrow>
          <Caption role="status">
            {loading
              ? 'Loading from TONE3000…'
              : !models.length
                ? ''
                : local === models.length
                  ? 'All on this device'
                  : `${local} on this device`}
          </Caption>
        </div>
        <ul className="m-0 grid min-h-0 list-none content-start gap-1 overflow-y-auto overscroll-contain p-0">
          {models.map((m) => {
            const busy = getting === m.id;
            const act = m.onDevice ? onPlay : onGet;
            return (
              <li
                key={m.id}
                ref={
                  m.playing
                    ? (row) => row?.scrollIntoView?.({ block: 'nearest' })
                    : undefined
                }
              >
                <button
                  type="button"
                  disabled={disabled || !!getting || m.playing || !act}
                  aria-current={m.playing ? 'true' : undefined}
                  onClick={() => {
                    setOpen(false);
                    act?.(m.id);
                  }}
                  className={cn(
                    ROW,
                    'hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:hover:bg-transparent',
                    m.playing && 'border-foreground bg-accent',
                    disabled && !m.playing && 'opacity-60',
                  )}
                >
                  <span className="min-w-0">
                    <span className="block font-medium wrap-anywhere">
                      {m.name}
                    </span>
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
          {Array.from({ length: waiting }, (_, index) => (
            <li key={'waiting' + index} aria-hidden="true">
              <WaitingRow index={index} />
            </li>
          ))}
        </ul>
        {(note || (onGet && local < total)) && (
          <Caption>{note ?? GET_NOTE}</Caption>
        )}
      </PopoverContent>
    </Popover>
  );
}
