// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { CaretDown } from '@phosphor-icons/react';

import { Button } from '@oxidal/design-system/components/button';
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
} from '@oxidal/design-system/components/popover';

import type {
  CuedTrack,
  LoopRange,
  SectionCue,
} from '../../generated/contract';
import { clock } from '../../lib/playerClock';
import { sectionTiming } from './sectionTiming';

/** Read-only section list for a playing rig. @see docs/media.md */
export function CueStrip({
  track,
  source,
  cues,
  frame,
  active,
  pending,
  seek,
  loop,
}: {
  track: CuedTrack;
  source: string;
  cues: SectionCue[];
  frame: number;
  active?: LoopRange | null;
  pending: boolean;
  seek: (a: number) => void;
  loop: (range: LoopRange | null) => void;
}) {
  const { available, current, next, overlap } = sectionTiming(
    cues,
    track,
    frame,
    source,
  );
  if (!available.length) return null;
  const label = (c: SectionCue) =>
    [c.name, c.scene].filter(Boolean).join(' / ');
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="flex min-h-touch w-full min-w-0 basis-full items-center gap-2 rounded-md border-l-2 border-brand px-2 text-left text-sm hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
        >
          {(current || overlap) && (
            <span className="sr-only">Section cues · </span>
          )}
          <span className="grid min-w-0 flex-1">
            <span className="truncate font-medium">
              {current
                ? 'Now · ' + label(current)
                : overlap
                  ? 'Overlapping cues'
                  : 'Section cues'}
            </span>
            {next && (
              <span className="truncate text-xs text-muted-foreground">
                Next · {label(next)} · {clock(next.a / next.rate)}
              </span>
            )}
          </span>
          <CaretDown aria-hidden="true" className="size-4 shrink-0" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        aria-label="Jump to section"
        className="grid max-h-[min(28rem,var(--radix-popover-content-available-height))] w-96 divide-y divide-border overflow-y-auto py-1"
      >
        {available.map((c) => {
          const b = c.b;
          const looping = b != null && active?.a === c.a && active.b === b;
          return (
            <div
              key={JSON.stringify([c.asset, c.a, b])}
              role="group"
              aria-label={label(c)}
              className="flex min-w-0 items-center gap-2 py-2 text-sm"
            >
              <div className="grid min-w-0 flex-1 gap-0.5 wrap-anywhere">
                <strong className={current === c ? 'text-brand' : ''}>
                  {label(c)}
                </strong>
                <span className="font-mono text-xs text-muted-foreground">
                  {clock(c.a / c.rate)}
                  {b != null && ' – ' + clock(b / c.rate)}
                </span>
              </div>
              <PopoverClose asChild>
                <Button
                  variant="outline"
                  disabled={pending}
                  onClick={() => seek(c.a)}
                >
                  Cue
                </Button>
              </PopoverClose>
              {b != null && (
                <PopoverClose asChild>
                  <Button
                    variant={looping ? 'default' : 'outline'}
                    aria-pressed={looping}
                    disabled={pending}
                    onClick={() => loop(looping ? null : { a: c.a, b })}
                  >
                    {looping ? 'End loop' : 'Loop'}
                  </Button>
                </PopoverClose>
              )}
            </div>
          );
        })}
      </PopoverContent>
    </Popover>
  );
}
