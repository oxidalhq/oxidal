// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  type MouseEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

/** How near the pointer must come, in CSS pixels, to wake a resting panel. */
const WAKE_MARGIN = 24;

/**
 * A panel that rests when left alone: after `after` milliseconds without a
 * pointer near it, keyboard focus in it or a press on it, it reports
 * `data-resting` and the stylesheet dims it. It never rests while focus or
 * the pointer is inside, while one of its menus is open, or on e-paper. On a
 * touch screen the first tap on a resting panel only wakes it.
 * @see docs/interface.md
 */
export function useRest<T extends HTMLElement>(enabled: boolean, after = 8000) {
  const [resting, setResting] = useState(false);
  const node = useRef<T | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const swallow = useRef(false);
  // Start the quiet spell again; the panel rests when it ends untouched.
  const schedule = useCallback(() => {
    window.clearTimeout(timer.current);
    if (!enabled) return;
    const settle = () => {
      const el = node.current;
      if (!el) return;
      const busy =
        el.contains(document.activeElement) ||
        el.matches(':hover') ||
        !!el.querySelector('[aria-expanded="true"], [data-dragging]') ||
        document.documentElement.dataset.display === 'epaper';
      if (busy) timer.current = window.setTimeout(settle, after);
      else setResting(true);
    };
    timer.current = window.setTimeout(settle, after);
  }, [enabled, after]);
  const wake = useCallback(() => {
    setResting(false);
    schedule();
  }, [schedule]);
  useEffect(() => {
    schedule();
    return () => window.clearTimeout(timer.current);
  }, [schedule]);
  useEffect(() => {
    if (!enabled) return;
    const near = (e: globalThis.PointerEvent) => {
      const box = node.current?.getBoundingClientRect();
      if (
        box &&
        e.clientX > box.left - WAKE_MARGIN &&
        e.clientX < box.right + WAKE_MARGIN &&
        e.clientY > box.top - WAKE_MARGIN &&
        e.clientY < box.bottom + WAKE_MARGIN
      )
        wake();
    };
    window.addEventListener('pointermove', near, { passive: true });
    return () => window.removeEventListener('pointermove', near);
  }, [enabled, wake]);
  return {
    ref: (el: T | null) => {
      node.current = el;
    },
    'data-resting': (enabled && resting) || undefined,
    onFocusCapture: () => wake(),
    onKeyDownCapture: () => wake(),
    onPointerEnter: () => wake(),
    onPointerDownCapture: (e: PointerEvent) => {
      // A tap you cannot see clearly must not press anything.
      swallow.current = resting && e.pointerType !== 'mouse';
      wake();
    },
    onClickCapture: (e: MouseEvent) => {
      if (!swallow.current) return;
      swallow.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
  };
}
