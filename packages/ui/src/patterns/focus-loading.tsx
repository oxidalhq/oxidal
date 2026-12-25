// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { ArrowsClockwise, WifiSlash } from '@phosphor-icons/react';

import './focus-loading.css';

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
}: {
  label: string;
  detail?: string;
  startup?: boolean;
}) {
  return (
    <div
      data-rig-switching=""
      data-focus-startup={startup || undefined}
      className="pointer-events-none fixed inset-0 z-20 grid place-items-center p-4"
    >
      <div
        role="status"
        aria-live="polite"
        className="shadow-sm flex w-fit max-w-full items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 text-sm"
      >
        <ArrowsClockwise
          aria-hidden="true"
          className="size-5 shrink-0 motion-safe:animate-spin"
        />
        <span className="grid min-w-0 gap-0.5 text-balance wrap-anywhere">
          <strong>{label}</strong>
          {detail && <small className="text-muted-foreground">{detail}</small>}
        </span>
      </div>
    </div>
  );
}
