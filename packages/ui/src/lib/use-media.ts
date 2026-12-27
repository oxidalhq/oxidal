// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import * as React from 'react';

/** True while the media query matches; false before the first check and in tests without matchMedia. */
export function useMedia(query: string): boolean {
  const [matches, setMatches] = React.useState(false);
  React.useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const list = window.matchMedia(query);
    const update = () => setMatches(list.matches);
    update();
    list.addEventListener('change', update);
    return () => list.removeEventListener('change', update);
  }, [query]);
  return matches;
}

/**
 * True when movement is welcome: not when the system asks for reduced
 * motion, and not in the E-paper display mode, where every redraw flashes.
 */
export function useMotion(): boolean {
  const reduced = useMedia('(prefers-reduced-motion: reduce)');
  const [epaper, setEpaper] = React.useState(false);
  React.useEffect(() => {
    const root = document.documentElement;
    const read = () => setEpaper(root.dataset.display === 'epaper');
    read();
    const observer = new MutationObserver(read);
    observer.observe(root, {
      attributes: true,
      attributeFilter: ['data-display'],
    });
    return () => observer.disconnect();
  }, []);
  return !reduced && !epaper;
}

/** Phone-sized Rig routes read from input to output down the screen. */
export function useVerticalRig() {
  return useMedia('(max-width: 47.99rem)');
}

/** Sheets and docked tools have less room than the window containing them. */
export const CompactWorkspace = React.createContext(false);

export function useWideWorkspace(query: string) {
  const compact = React.useContext(CompactWorkspace);
  const wide = useMedia(query);
  return wide && !compact;
}

/** A phone held upright, where the preset has its own line. */
export function useUprightPhone() {
  return useMedia('(max-width: 480px)');
}
