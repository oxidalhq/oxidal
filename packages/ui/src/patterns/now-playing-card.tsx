// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { ReactNode } from 'react';

import { placeMenu, placePreset } from '../lib/now-playing-slots';

/**
 * What is playing, on an upright phone: the preset on its own line, then its
 * scene with Undo, Save and the preset menu. The header keeps only the
 * device's own buttons. With a panel open, the card shows just the preset.
 */
export function NowPlayingCard({
  children,
  folded,
}: {
  children: ReactNode;
  /** Only the preset line, to leave the room to an open panel. */
  folded?: boolean;
}) {
  return (
    <div
      role="group"
      aria-label="Now playing"
      className="focus-now shadow-sm pointer-events-auto grid w-full min-w-0 border border-border bg-card"
    >
      <span ref={placePreset} className="flex h-12 min-w-0 items-center px-1" />
      {!folded && (
        <div className="flex min-w-0 items-center border-t border-border">
          {children}
          <span ref={placeMenu} className="flex shrink-0" />
        </div>
      )}
    </div>
  );
}
