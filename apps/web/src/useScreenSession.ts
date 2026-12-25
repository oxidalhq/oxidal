// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useState } from 'react';

import type {
  ScreenAwake,
  WakeMode,
  WakeStatus,
} from '@oxidal/design-system/lib/screen-awake';

/** Browser display preferences, independent of the audio session and current view. */
export function useScreenSession() {
  const wakeSupported = window.isSecureContext && !!navigator.wakeLock;
  const fullscreenSupported =
    !!document.fullscreenEnabled &&
    typeof document.documentElement.requestFullscreen === 'function';
  const [gig, setGig] = useState(false);
  const [mode, change] = useState<WakeMode>(() => {
    try {
      const saved = localStorage.getItem('oxidal.keepAwake');
      if (saved === 'true' || saved === 'always') return 'always';
      if (saved === 'system') return 'system';
    } catch {
      // Private browsing can disable storage.
    }
    return 'auto';
  });
  const wanted = mode === 'always' || (mode === 'auto' && gig);
  const [wakeStatus, setWakeStatus] = useState<WakeStatus>('off');
  const [attempt, setAttempt] = useState(0);
  const [fullscreen, setFullscreen] = useState(!!document.fullscreenElement);
  const [fullscreenError, setFullscreenError] = useState('');
  useEffect(() => {
    try {
      localStorage.setItem('oxidal.keepAwake', mode);
    } catch {
      /* This page session still works without preference storage. */
    }
  }, [mode]);
  useEffect(() => {
    if (!wanted || !wakeSupported) return;
    let disposed = false;
    let pending = false;
    let sentinel: WakeLockSentinel | null = null;
    async function acquire() {
      if (disposed || pending || sentinel || document.hidden) return;
      pending = true;
      setWakeStatus('requesting');
      try {
        const acquired = await navigator.wakeLock.request('screen');
        if (disposed || document.hidden) {
          await acquired.release();
          return;
        }
        if (acquired.released) {
          setWakeStatus('paused');
          return;
        }
        sentinel = acquired;
        acquired.addEventListener('release', () => {
          if (sentinel !== acquired) return;
          sentinel = null;
          if (!disposed) setWakeStatus('paused');
        });
        setWakeStatus('active');
      } catch {
        if (!disposed) setWakeStatus('denied');
      } finally {
        pending = false;
      }
    }
    function visibility() {
      if (!document.hidden) {
        void acquire();
      } else {
        const previous = sentinel;
        sentinel = null;
        setWakeStatus('paused');
        if (previous) void previous.release().catch(() => undefined);
      }
    }
    document.addEventListener('visibilitychange', visibility);
    visibility();
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', visibility);
      if (sentinel) void sentinel.release().catch(() => undefined);
    };
  }, [wanted, wakeSupported, attempt]);
  useEffect(() => {
    const changed = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  }, []);
  async function toggleFullscreen() {
    setFullscreenError('');
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
      setFullscreen(!!document.fullscreenElement);
    } catch {
      setFullscreenError('Fullscreen was not allowed by this browser.');
    }
  }
  const awake: ScreenAwake = {
    mode,
    change,
    setGig,
    status: !wanted ? 'off' : !wakeSupported ? 'unavailable' : wakeStatus,
    retry: () => setAttempt((value) => value + 1),
  };
  return {
    awake,
    fullscreen,
    fullscreenSupported,
    fullscreenError,
    toggleFullscreen,
  };
}
