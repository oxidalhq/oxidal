// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useState } from 'react';

import { type GuitarProfiles, guitarProfiles } from './api';
import { friendlyError } from './lib/friendlyError';

/** Sent on the window when the active guitar changed outside this view. */
export const GUITARS_CHANGED_EVENT = 'oxidal:guitars-changed';

/** Unit guitar profiles; null while loading, 'unsupported' on an older daemon. */
export function useGuitars() {
  const [profiles, setProfiles] = useState<
    GuitarProfiles | null | 'unsupported'
  >(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let pending: AbortController | undefined;
    function refresh(event?: Event) {
      pending?.abort();
      // A profile edited in a sheet is also shown on the rig underneath.
      if (event instanceof CustomEvent && event.detail) {
        setProfiles(event.detail as GuitarProfiles);
        return;
      }
      const abort = new AbortController();
      pending = abort;
      guitarProfiles(undefined, abort.signal)
        .then((current) => {
          if (!abort.signal.aborted) setProfiles(current ?? 'unsupported');
        })
        .catch((cause) => {
          if (!abort.signal.aborted)
            setError(friendlyError(cause, 'read your guitars'));
        });
    }
    refresh();
    window.addEventListener(GUITARS_CHANGED_EVENT, refresh);
    return () => {
      pending?.abort();
      window.removeEventListener(GUITARS_CHANGED_EVENT, refresh);
    };
  }, []);
  async function save(next: GuitarProfiles) {
    setBusy(true);
    setError('');
    try {
      const saved = await guitarProfiles(next);
      if (saved)
        window.dispatchEvent(
          new CustomEvent(GUITARS_CHANGED_EVENT, { detail: saved }),
        );
    } catch (cause) {
      setError(friendlyError(cause, 'read your guitars'));
    } finally {
      setBusy(false);
    }
  }
  return { profiles, error, busy, save };
}

/** Trim the daemon applies for the active guitar (mirrors guitars.rs). */
export function trimFor(profiles: GuitarProfiles) {
  return profiles.guitars.find((g) => g.id === profiles.active)?.trim_db ?? 0;
}

/** Gate threshold the daemon will apply for the active guitar (mirrors guitars.rs). */
export function gateFor(profiles: GuitarProfiles) {
  const guitar = profiles.guitars.find((g) => g.id === profiles.active);
  if (!guitar?.gate || guitar.noise_dbfs == null) return null;
  const gate = Math.round(guitar.noise_dbfs + (guitar.trim_db ?? 0) + 6);
  return Math.min(-20, Math.max(-96, gate));
}
