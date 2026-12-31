// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { type RefObject, useEffect, useRef } from 'react';

import { useMonitorReadings } from './monitorFeed';

/** A page hidden this long may have slept with its connection. */
const SLEPT_MS = 10_000;

/**
 * Reopens the live event stream when it may have died without an error. A
 * phone that slept or lost Wi-Fi for a moment can keep a stream that looks open
 * but never speaks again, so footswitch changes would stop showing. Opening it
 * again fetches the current state; nothing the player tapped is sent twice.
 * @see docs/interface.md
 */
export function useStreamRecovery(reopen: RefObject<() => void>) {
  const lost = useRef(false);
  useMonitorReadings(null, ({ disconnected }) => {
    if (lost.current && !disconnected) reopen.current();
    lost.current = disconnected;
  });
  useEffect(() => {
    let hiddenAt = document.hidden ? Date.now() : undefined;
    const visibility = () => {
      if (document.hidden) {
        hiddenAt = Date.now();
        return;
      }
      if (hiddenAt !== undefined && Date.now() - hiddenAt >= SLEPT_MS)
        reopen.current();
      hiddenAt = undefined;
    };
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) reopen.current();
    };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pageshow', restored);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pageshow', restored);
    };
  }, [reopen]);
}
