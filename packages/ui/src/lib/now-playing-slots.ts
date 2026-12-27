// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useSyncExternalStore } from 'react';

type Slot = 'preset' | 'menu';

const slots: Record<Slot, HTMLElement | null> = { preset: null, menu: null };
const readers = new Set<() => void>();

function placer(slot: Slot) {
  return (element: HTMLElement | null) => {
    slots[slot] = element;
    readers.forEach((read) => read());
  };
}

/** Refs for the places the now playing card gives the header's parts. */
export const placePreset = placer('preset');
export const placeMenu = placer('menu');

function subscribe(read: () => void) {
  readers.add(read);
  return () => {
    readers.delete(read);
  };
}

/** Where the header shows this part, or null to keep it in the header. */
export function useNowPlayingSlot(slot: Slot) {
  return useSyncExternalStore(
    subscribe,
    () => slots[slot],
    () => null,
  );
}
