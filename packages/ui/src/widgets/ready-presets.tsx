// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { CaretDown, Lightning } from '@phosphor-icons/react';

import { Button } from '../components/ui/button';
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
} from '../components/ui/popover';
import { BANK_MARKS, bankAlert, type BankProgress } from '../lib/bank-progress';
import { cn } from '../lib/cn';
import { BankDetails, BankNote } from '../patterns/bank-progress';

/** A preset the device keeps loaded so switching to it is instant. */
export type ReadyPreset = {
  id: string;
  name: string;
  /**
   * playing: the sound you hear; processing: loaded and still rendering a
   * tail; sleeping: loaded, using no processing.
   */
  state: 'playing' | 'processing' | 'sleeping';
  /** Modified since saving, or why it cannot be switched to. */
  note?: string;
  unavailable?: boolean;
};

const STATE_WORDS: Record<ReadyPreset['state'], string> = {
  playing: 'Playing',
  processing: 'Finishing its tail',
  sleeping: 'Ready',
};

/**
 * Presets kept loaded for instant switching, on the chain bar's audio line:
 * "4 loaded". It opens a list with each preset's state (a filled light for
 * the one you hear, a pulsing one while a tail rings out, an empty one when
 * it sleeps) and switches on a press, without restarting audio. Presets, not
 * scenes. Always in view, whatever the panel below is showing.
 *
 * With `bank`, rows keep their Gapless Bank slot number and order whichever
 * one plays, and presets outside the bank come last without a number.
 *
 * While the bank loads, and after it did not, the button says so and opens the
 * loading details in place of the list.
 * @see docs/interface.md
 */
export function ReadyPresets({
  presets,
  bank,
  disabled = false,
  words,
  loading,
  onRetry,
  retryWaits,
  onSwitch,
  onOpenBank,
}: {
  presets: ReadyPreset[];
  /** Every bank slot's preset id in order, loaded or not. Leave out while unknown. */
  bank?: readonly string[];
  /** Holds switching only; the bank can still be opened. */
  disabled?: boolean;
  /** The slot, such as "5 of 32", where no side reading shows it. */
  words?: string;
  loading?: BankProgress;
  onRetry?: () => void;
  /** Why Try again is off. */
  retryWaits?: string;
  onSwitch: (id: string) => void;
  onOpenBank: () => void;
}) {
  const alert = bankAlert(loading);
  if (loading && alert) {
    const Mark = BANK_MARKS[alert.mark];
    return (
      <Popover>
        <PopoverTrigger asChild>
          <Button
            variant="ghost"
            size="xs"
            data-bank-button=""
            className="gap-1 px-2"
            title="How far the Gapless Bank has loaded"
          >
            <Mark
              aria-hidden="true"
              weight={alert.mark === 'loading' ? 'fill' : 'regular'}
              className={cn(alert.mark === 'warning' && 'text-brand')}
            />
            <span className="sr-only">Gapless Bank </span>
            <span className="tabular-nums">{alert.value}</span>
            <CaretDown aria-hidden="true" className="size-3" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="center"
          aria-label="Gapless Bank"
          className="grid max-h-[var(--radix-popover-content-available-height)] w-80 gap-2 overflow-y-auto"
        >
          <strong className="text-sm">Gapless Bank</strong>
          <BankDetails
            progress={loading}
            onRetry={onRetry}
            retryWaits={retryWaits}
          />
          <PopoverClose asChild>
            <Button variant="outline" onClick={onOpenBank}>
              Open Gapless Bank
            </Button>
          </PopoverClose>
        </PopoverContent>
      </Popover>
    );
  }
  if (presets.length < 2 && !words) return null;
  const rows = presets.map((preset) => ({
    ...preset,
    slot: (bank?.indexOf(preset.id) ?? -1) + 1,
  }));
  const numbered = rows.some((row) => row.slot > 0);
  const outside = (bank?.length ?? 0) + 1;
  rows.sort((a, b) => (a.slot || outside) - (b.slot || outside));
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="xs"
          data-bank-button=""
          className="gap-1 px-2"
          title="Presets kept loaded: switch without restarting audio"
        >
          <Lightning aria-hidden="true" />
          {words && <span className="sr-only">Gapless Bank </span>}
          <span className="tabular-nums">
            {words ?? `${presets.length} loaded`}
          </span>
          <CaretDown aria-hidden="true" className="size-3" />
          <span className="sr-only">. Switch to a loaded preset</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="center"
        aria-label="Loaded presets"
        className="flex max-h-[min(32rem,var(--radix-popover-content-available-height))] w-96 max-w-[calc(100vw-2rem)] flex-col gap-2"
      >
        <header className="grid shrink-0 gap-0.5">
          <h3 className="m-0 text-sm font-semibold">Loaded presets</h3>
          <p className="m-0 text-xs text-muted-foreground">
            Select a ready rig to switch without restarting audio.
            {numbered && ' Numbers are Gapless Bank slots.'}
          </p>
          {loading?.state === 'ready' && <BankNote progress={loading} />}
        </header>
        <ul
          // Room for the focus ring, which the scrolling edge would cut off.
          className="-mx-1 my-0 min-h-0 flex-1 list-none overflow-y-auto overscroll-contain p-1"
          role="list"
          // With every row disabled, the keyboard still needs to scroll.
          tabIndex={disabled ? 0 : undefined}
        >
          {rows.map((preset) => {
            const playing = preset.state === 'playing';
            const note = [preset.note, bank && !preset.slot && 'Outside bank']
              .filter(Boolean)
              .join(' · ');
            return (
              <li key={preset.id}>
                <button
                  type="button"
                  title={preset.name}
                  disabled={disabled || playing || preset.unavailable}
                  aria-current={playing || undefined}
                  onClick={() => onSwitch(preset.id)}
                  className="relative flex min-h-touch w-full items-center gap-3 rounded-md px-2 py-1 text-left hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:hover:bg-transparent [&:disabled:not([aria-current])]:opacity-50"
                >
                  {numbered && (
                    <span className="min-w-5 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
                      {preset.slot > 0 && (
                        <>
                          <span className="sr-only">Slot </span>
                          {preset.slot}
                        </>
                      )}
                    </span>
                  )}{' '}
                  <span
                    aria-hidden="true"
                    className={cn(
                      'size-2.5 shrink-0 rounded-full border border-brand',
                      playing && 'bg-brand',
                      preset.state === 'processing' &&
                        'bg-brand/50 motion-safe:animate-pulse',
                    )}
                  />
                  <span className="grid min-w-0 flex-1">
                    <span
                      className={cn(
                        'line-clamp-2 text-sm [overflow-wrap:anywhere]',
                        playing && 'font-semibold',
                      )}
                    >
                      {preset.name}
                    </span>{' '}
                    {note && (
                      <span className="text-xs text-muted-foreground">
                        {note}
                      </span>
                    )}
                  </span>{' '}
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {preset.unavailable
                      ? 'Unavailable'
                      : STATE_WORDS[preset.state]}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <PopoverClose asChild>
          <Button
            variant="outline"
            className="w-full shrink-0"
            onClick={onOpenBank}
          >
            Open Gapless Bank
          </Button>
        </PopoverClose>
      </PopoverContent>
    </Popover>
  );
}
