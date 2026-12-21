// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { ArrowsClockwise } from '@phosphor-icons/react';

import './focus-loading.css';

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
