// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { ArrowsClockwise, WifiSlash } from '@phosphor-icons/react';

import './focus-loading.css';
import type { BankProgress } from '../lib/bank-progress';
import { cn } from '../lib/cn';
import { BankProgressLine } from './bank-progress';

/** A quiet status over the last confirmed map. Panning stays available. */
export function FocusConnection() {
  return (
    <div
      data-focus-connection=""
      role="status"
      className="shadow-sm pointer-events-none absolute top-2 left-1/2 z-10 flex w-max max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-1.5 rounded-full border border-border bg-card/95 px-3 py-1.5 text-xs font-medium text-foreground"
    >
      <WifiSlash aria-hidden="true" className="size-4 shrink-0" />
      <span>Connection lost · Reconnecting…</span>
      <span className="sr-only">
        The playing sound is unknown. Check the Wi-Fi or cable connection.
      </span>
    </div>
  );
}

export function FocusLoading({
  label,
  detail,
  startup,
  bank,
}: {
  label: string;
  detail?: string;
  startup?: boolean;
  /** Takes the place of the detail while several presets load. */
  bank?: { progress: BankProgress; onOpen: () => void };
}) {
  const loading =
    bank && bank.progress.total > 1 && bank.progress.state !== 'ready'
      ? bank
      : undefined;
  return (
    <div
      data-rig-switching=""
      data-focus-startup={startup || undefined}
      className="pointer-events-none fixed inset-0 z-20 grid place-items-center p-4"
    >
      <div
        className={cn(
          'shadow-sm grid max-w-full gap-2 rounded-xl border border-border bg-card px-4 py-3 text-sm',
          // The count changes: hold the width so the card does not jump.
          loading ? 'w-80' : 'w-fit',
        )}
      >
        <div
          role="status"
          aria-live="polite"
          className="flex min-w-0 items-center gap-3"
        >
          <ArrowsClockwise
            aria-hidden="true"
            className="size-5 shrink-0 motion-safe:animate-spin [[data-display=epaper]_&]:animate-none"
          />
          <span className="grid min-w-0 gap-0.5 text-balance wrap-anywhere">
            <strong>{label}</strong>
            {detail && !loading && (
              <small className="text-muted-foreground">{detail}</small>
            )}
          </span>
        </div>
        {/* Outside the live region: a count that changes several times a
            second must not be read out each time. */}
        {loading && (
          <BankProgressLine
            progress={loading.progress}
            onOpenBank={loading.onOpen}
          />
        )}
      </div>
    </div>
  );
}
