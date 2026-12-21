// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useRef, useState } from 'react';

import { protectState, setProtect } from '../../api';
import { friendlyError } from '../../lib/friendlyError';
import { useMonitorReadings } from '../../monitorFeed';
import { setOutputMute } from './outputMute';

/**
 * Mute and Protect as the device reports them, for the Rig header's stage
 * controls and the floating capsule (Mute beside the preset, Protect in its
 * ☰ menu). Neither is ever shown on hope: Mute is read from the monitor
 * feed, Protect is read every five seconds, and both show the device's
 * answer after a change. Turning Protect off asks first (`confirmOff`).
 * @see docs/interface.md
 */

/** Runs one change at a time and keeps its failure in plain words. */
function useOneAtATime() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function run(task: () => Promise<void>, failure: string) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (cause) {
      setError(friendlyError(cause, failure));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run };
}

export function useOutputMute(connected: boolean) {
  const [muted, setMuted] = useState<boolean | null>(null);
  const { busy, error, run } = useOneAtATime();
  // A reading taken before a confirmed change must not flip the button back.
  // Keep the confirmed value until a reading agrees, for a few seconds at most.
  const confirmed = useRef<{ value: boolean; until: number } | null>(null);
  useMonitorReadings(5000, (reading) => {
    const value = reading.snapshot?.audio?.monitoring?.output_muted;
    const read =
      !reading.disconnected && typeof value === 'boolean' ? value : null;
    const held = confirmed.current;
    if (held && Date.now() < held.until && read !== null && read !== held.value)
      return;
    confirmed.current = null;
    setMuted(read);
  });
  return {
    /** Null until the device says. */
    muted,
    busy,
    error,
    disabled: !connected || busy || muted === null,
    toggle: () =>
      void run(
        async () => {
          await setOutputMute(!muted);
          confirmed.current = { value: !muted, until: Date.now() + 8000 };
          setMuted(!muted);
        },
        muted ? 'unmute' : 'mute',
      ),
  };
}

/** Sent on this page when one Protect control changes it. */
const PROTECT_CHANGED = 'oxidal-protect-changed';

export function useProtect(connected: boolean) {
  const [protect, setProtectOn] = useState<boolean | null>(null);
  const [confirmOff, setConfirmOff] = useState(false);
  const { busy, error, run } = useOneAtATime();
  useEffect(() => {
    let alive = true;
    const read = () => {
      // Any failure, even one thrown before a request, reads as unknown.
      void Promise.resolve()
        .then(() => protectState())
        .then((s) => alive && setProtectOn(s.on))
        .catch(() => alive && setProtectOn(null));
    };
    read();
    const timer = window.setInterval(read, 5000);
    // Another control on this page changed Protect: show it at once.
    window.addEventListener(PROTECT_CHANGED, read);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener(PROTECT_CHANGED, read);
    };
  }, []);
  return {
    /** Null until the device says. */
    protect,
    busy,
    error,
    disabled: !connected || busy || protect === null,
    /** On in one tap; off asks first. */
    request: () =>
      protect
        ? setConfirmOff(true)
        : void run(async () => {
            setProtectOn((await setProtect(true)).on);
            window.dispatchEvent(new Event(PROTECT_CHANGED));
          }, 'turn on Protect'),
    confirmOff,
    keepOn: () => setConfirmOff(false),
    turnOff: () => {
      setConfirmOff(false);
      void run(async () => {
        setProtectOn((await setProtect(false)).on);
        window.dispatchEvent(new Event(PROTECT_CHANGED));
      }, 'turn off Protect');
    },
  };
}
