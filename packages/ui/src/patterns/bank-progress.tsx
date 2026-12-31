// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  CheckCircle,
  Circle,
  CircleHalf,
  type Icon,
  PlayCircle,
  Warning,
} from '@phosphor-icons/react';
import { useEffect, useState } from 'react';

import { Button } from '../components/ui/button';
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
} from '../components/ui/popover';
import { Caption } from '../components/ui/text';
import {
  BANK_MARKS,
  bankAlert,
  type BankProgress,
  type BankRowState,
  bankSummary,
  seconds,
} from '../lib/bank-progress';
import { cn } from '../lib/cn';

const ROWS: Record<BankRowState | 'playing', [Icon, string]> = {
  playing: [PlayCircle, 'Playing'],
  ready: [CheckCircle, 'Ready'],
  preparing: [CircleHalf, 'Preparing'],
  waiting: [Circle, 'Waiting'],
  failed: [Warning, 'Not loaded'],
};

/** Counts on between two reports, so one slow preset does not look stuck. */
function SoFar({ from }: { from: number }) {
  const [more, setMore] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setMore((ms) => ms + 1000), 1000);
    return () => clearInterval(timer);
  }, []);
  return <>{Math.round((from + more) / 1000)} s so far</>;
}

/** The summary, then what did not load and why. */
export function BankNote({
  progress,
  summary = true,
}: {
  progress: BankProgress;
  /** Leave out where the summary already stands above. */
  summary?: boolean;
}) {
  const { failure, state } = progress;
  return (
    <>
      {summary && <p className="m-0 text-sm">{bankSummary(progress)}</p>}
      {failure && (
        <p className="m-0 flex items-start gap-1.5 text-sm [overflow-wrap:anywhere]">
          <Warning aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0">
            {state !== 'failed' &&
              'The last change did not load, so the presets from before are back. '}
            {failure}
          </span>
        </p>
      )}
    </>
  );
}

/** Presets that are in memory, and how to play one. */
export type BankSwitching = {
  ids: ReadonlySet<string>;
  /** Another change is still being applied. */
  waits?: boolean;
  to: (id: string) => void;
};

/**
 * What the Gapless Bank reading, the bank button and the loading cover open:
 * how many presets are ready, each one's state, the time it took and, after a
 * failure, the reason with Try again. The bank loads in one go before sound
 * starts, so there is nothing here to pause or reorder. With `switching`, a
 * press on a ready preset plays it and leaves the list open.
 * @see docs/gapless-audio.md#loading-progress
 */
export function BankDetails({
  progress,
  summary = true,
  onRetry,
  retryWaits,
  switching,
}: {
  progress: BankProgress;
  /** Leave out where the summary already stands above the details. */
  summary?: boolean;
  onRetry?: () => void;
  /** Why Try again is off, such as Protect. */
  retryWaits?: string;
  switching?: BankSwitching;
}) {
  const { state, presets, playing } = progress;
  const [scrolls, setScrolls] = useState(false);
  // While a bank loads or after it failed, the ready rows are not in memory.
  const play = state === 'ready' ? switching : undefined;
  // A load that has stopped has nothing left waiting its turn.
  const word = (row: BankRowState) =>
    row === 'waiting' && state === 'failed' ? 'Not loaded' : ROWS[row][1];
  return (
    <div className="grid min-h-0 gap-2 text-sm">
      <BankNote progress={progress} summary={summary} />
      {state !== 'idle' && state !== 'ready' && (
        <Caption className="m-0 tabular-nums">
          {state === 'failed' ? (
            `Stopped after ${seconds(progress.elapsedMs)}`
          ) : (
            <SoFar key={progress.elapsedMs} from={progress.elapsedMs} />
          )}
        </Caption>
      )}
      {state === 'failed' && onRetry && (
        <div className="grid gap-1">
          <Button
            variant="outline"
            disabled={!!retryWaits}
            onClick={onRetry}
            className="w-full"
          >
            Try again
          </Button>
          {(retryWaits || playing) && (
            <Caption className="m-0">
              {retryWaits ?? 'Stops the sound while the bank loads.'}
            </Caption>
          )}
        </div>
      )}
      {play && presets.length > 1 && (
        <Caption className="m-0">
          Select a ready preset to switch without a gap.
        </Caption>
      )}
      {presets.length > 0 && (
        <ul
          role="list"
          aria-label="Presets in loading order"
          // The keyboard needs to reach a bank that is long enough to scroll.
          ref={(list) => {
            if (list) setScrolls(list.scrollHeight > list.clientHeight);
          }}
          tabIndex={scrolls && (!play || play.waits) ? 0 : undefined}
          className="-mx-1 my-0 grid max-h-[min(18rem,40dvh)] list-none overflow-y-auto overscroll-contain rounded-md p-1 focus-visible:outline-2 focus-visible:outline-ring"
        >
          {presets.map((preset) => {
            const row =
              preset.id === playing && state !== 'preparing'
                ? 'playing'
                : preset.state;
            const Mark = ROWS[row][0];
            const line = (
              <>
                <Mark
                  aria-hidden="true"
                  weight={
                    row === 'playing' || row === 'preparing'
                      ? 'fill'
                      : 'regular'
                  }
                  className={cn(
                    'size-4 shrink-0',
                    row === 'playing' && 'text-brand',
                    row === 'waiting' && 'text-muted-foreground',
                  )}
                />
                <span
                  className={cn(
                    'min-w-0 flex-1 [overflow-wrap:anywhere]',
                    (row === 'playing' || row === 'preparing') &&
                      'font-semibold',
                  )}
                >
                  {preset.name}
                </span>{' '}
                <span className="shrink-0 text-xs text-muted-foreground">
                  {row === 'playing' ? ROWS.playing[1] : word(row)}
                </span>
              </>
            );
            const heard = row === 'playing';
            return (
              <li key={preset.id} className="min-w-0">
                {play && (heard || play.ids.has(preset.id)) ? (
                  <button
                    type="button"
                    disabled={heard || play.waits}
                    aria-current={heard || undefined}
                    onClick={() => play.to(preset.id)}
                    className="flex min-h-touch w-full min-w-0 items-center gap-2 rounded-md px-1 py-1 text-left hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:hover:bg-transparent [&:disabled:not([aria-current])]:opacity-50"
                  >
                    {line}
                  </button>
                ) : (
                  <span className="flex min-w-0 items-center gap-2 py-1">
                    {line}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** On the loading cover: how far the bank is, and a button for the details. */
export function BankProgressLine({
  progress,
  onOpenBank,
}: {
  progress: BankProgress;
  onOpenBank: () => void;
}) {
  const alert = bankAlert(progress);
  if (!alert || progress.total < 2) return null;
  const Mark = BANK_MARKS[alert.mark];
  const current = progress.presets.find((p) => p.state === 'preparing');
  return (
    <span
      data-bank-progress=""
      className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1"
    >
      <span className="flex min-w-0 flex-1 basis-40 items-start gap-1.5">
        <Mark
          aria-hidden="true"
          weight={alert.mark === 'loading' ? 'fill' : 'regular'}
          className="mt-0.5 size-4 shrink-0"
        />
        <span className="grid min-w-0">
          <span className="tabular-nums">
            {progress.state === 'failed'
              ? 'The bank did not load'
              : alert.value}
          </span>
          {/* The name changes several times a second: keep its line in place. */}
          <small className="truncate text-muted-foreground">
            {progress.state === 'failed'
              ? 'Starting only the active preset'
              : (current?.name ?? 'Starting audio')}
          </small>
        </span>
      </span>
      <Popover>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            aria-label="Gapless Bank details"
            className="pointer-events-auto"
          >
            Details
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="center"
          aria-label="Gapless Bank"
          className="grid max-h-[var(--radix-popover-content-available-height)] w-80 gap-2 overflow-y-auto"
        >
          <strong className="text-sm">Gapless Bank</strong>
          <BankDetails progress={progress} />
          <PopoverClose asChild>
            <Button variant="outline" onClick={onOpenBank}>
              Open Gapless Bank
            </Button>
          </PopoverClose>
        </PopoverContent>
      </Popover>
    </span>
  );
}
