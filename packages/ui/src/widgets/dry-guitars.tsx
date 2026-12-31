// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { CaretDown, Guitar, Play, Stop } from '@phosphor-icons/react';
import { useId } from 'react';

import { Button } from '../components/ui/button';
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
} from '../components/ui/popover';
import { Switch } from '../components/ui/switch';
import { cn } from '../lib/cn';

/** A recording of a guitar straight into the interface, with no amp. */
export type DryGuitar = { id: string; name: string; length: string };

/**
 * Dry guitar recordings, beside the backing player but apart from it. Selecting
 * one plays it through the preset you hear now, in place of your guitar, while
 * a song or its stems play on. Presets, scenes and knobs stay free. The list
 * stays open to compare several.
 * @see docs/media.md
 */
export function DryGuitars({
  guitars,
  chosen,
  playing = false,
  repeat,
  waits,
  problem,
  onPlay,
  onStop,
  onRepeat,
  onOpenAll,
  variant = 'ghost',
}: {
  guitars: readonly DryGuitar[];
  /** The recording played last. */
  chosen?: string;
  playing?: boolean;
  repeat: boolean;
  /** Why nothing can be played right now. */
  waits?: string;
  /** Why the last one did not play. */
  problem?: string;
  onPlay: (id: string) => void;
  onStop: () => void;
  onRepeat: (repeat: boolean) => void;
  onOpenAll: () => void;
  variant?: 'ghost' | 'outline';
}) {
  const repeats = useId();
  if (!guitars.length) return null;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant={variant}
          className="gap-1 px-2"
          title={
            playing
              ? 'A dry guitar is playing through your current preset'
              : 'Play a dry guitar through your current preset'
          }
        >
          <Guitar aria-hidden="true" weight={playing ? 'fill' : 'regular'} />
          <span data-word="">Dry guitar</span>{' '}
          {playing && <span className="font-semibold text-brand">On</span>}
          <CaretDown aria-hidden="true" className="size-3" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="center"
        aria-label="Dry guitars"
        className="flex max-h-[min(32rem,var(--radix-popover-content-available-height))] w-96 max-w-[calc(100vw-2rem)] flex-col gap-2"
      >
        <header className="grid shrink-0 gap-0.5">
          <h3 className="m-0 text-sm font-semibold">Dry guitars</h3>
          <p className="m-0 text-xs text-muted-foreground">
            Select one to play it through your current preset. Your guitar is
            silent until it stops. A backing track keeps playing.
          </p>
          {(waits || problem) && (
            <p role="status" className="m-0 text-xs font-medium">
              {waits || problem}
            </p>
          )}
        </header>
        <ul
          // Room for the focus ring, which the scrolling edge would cut off.
          className="-mx-1 my-0 min-h-0 flex-1 list-none overflow-y-auto overscroll-contain p-1"
          role="list"
          // With every row disabled, the keyboard still needs to scroll.
          tabIndex={waits ? 0 : undefined}
        >
          {guitars.map((guitar) => {
            const current = guitar.id === chosen;
            const sounding = current && playing;
            const Icon = sounding ? Stop : Play;
            return (
              <li key={guitar.id}>
                <button
                  type="button"
                  disabled={!!waits}
                  aria-current={current || undefined}
                  onClick={() => (sounding ? onStop() : onPlay(guitar.id))}
                  className="relative flex min-h-touch w-full items-center gap-3 rounded-md px-2 py-1 text-left hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:opacity-50 disabled:hover:bg-transparent"
                >
                  <Icon
                    aria-hidden="true"
                    weight="fill"
                    className={cn('size-4 shrink-0', sounding && 'text-brand')}
                  />
                  <span className="sr-only">{sounding ? 'Stop' : 'Play'}</span>{' '}
                  <span
                    className={cn(
                      'line-clamp-2 min-w-0 flex-1 text-sm [overflow-wrap:anywhere]',
                      current && 'font-semibold',
                    )}
                  >
                    {guitar.name}
                  </span>{' '}
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                    {sounding ? 'Playing' : guitar.length}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <div className="flex shrink-0 items-center justify-between gap-3 px-1">
          <label htmlFor={repeats} className="text-sm">
            Repeat
          </label>
          <Switch id={repeats} checked={repeat} onCheckedChange={onRepeat} />
        </div>
        <PopoverClose asChild>
          <Button
            variant="outline"
            className="w-full shrink-0"
            onClick={onOpenAll}
          >
            Open DI and reamps
          </Button>
        </PopoverClose>
      </PopoverContent>
    </Popover>
  );
}
