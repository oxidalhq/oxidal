// SPDX-FileCopyrightText: 2027 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useSyncExternalStore } from 'react';

/** How blocks are drawn on the Rig. @see docs/interface.md */
export type BlockStyle = 'plain' | 'pictures' | 'gear';

// It began as an on and off switch for pictures, and keeps what was saved.
const key = 'oxidal.focus.capture-artwork';
const SAVED: Record<BlockStyle, string> = {
  plain: 'off',
  pictures: 'on',
  gear: 'gear',
};
/** Used only while the browser refuses to save. */
let temporary: BlockStyle | undefined;

function read(): BlockStyle {
  if (temporary) return temporary;
  try {
    const saved = window.localStorage.getItem(key);
    return saved === 'on' ? 'pictures' : saved === 'gear' ? 'gear' : 'plain';
  } catch {
    return 'plain';
  }
}

function subscribe(refresh: () => void) {
  window.addEventListener(key, refresh);
  window.addEventListener('storage', refresh);
  return () => {
    window.removeEventListener(key, refresh);
    window.removeEventListener('storage', refresh);
  };
}

export function setBlockStyle(style: BlockStyle) {
  try {
    window.localStorage.setItem(key, SAVED[style]);
    temporary = undefined;
  } catch {
    temporary = style;
  }
  window.dispatchEvent(new Event(key));
}

export const useBlockStyle = () =>
  useSyncExternalStore(subscribe, read, (): BlockStyle => 'plain');
