// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useSyncExternalStore } from 'react';

function preference(key: string, fallback: string) {
  let temporary: string | undefined;
  const read = () => {
    try {
      return temporary ?? localStorage.getItem(key) ?? fallback;
    } catch {
      return temporary ?? fallback;
    }
  };
  function subscribe(notify: () => void) {
    window.addEventListener(key, notify);
    window.addEventListener('storage', notify);
    return () => {
      window.removeEventListener(key, notify);
      window.removeEventListener('storage', notify);
    };
  }
  function set(value: string) {
    try {
      localStorage.setItem(key, value);
      temporary = undefined;
    } catch {
      temporary = value;
    }
    window.dispatchEvent(new Event(key));
  }
  function useValue() {
    return useSyncExternalStore(subscribe, read, () => fallback);
  }
  return { read, set, useValue };
}

const switching = preference('oxidal.rig.preset-switch', 'ask');
export const autoDiscard = () => switching.read() === 'discard';
export const useAutoDiscard = () => switching.useValue() === 'discard';
export const setAutoDiscard = (on: boolean) =>
  switching.set(on ? 'discard' : 'ask');

export const labelSizes = { Default: 100, Medium: 125, Large: 150, XL: 175 };
const labels = preference('oxidal.rig.side-labels', 'Default');
export const setSideLabels = labels.set;
export function useSideLabels() {
  const value = labels.useValue();
  if (Object.hasOwn(labelSizes, value))
    return {
      name: value,
      percent: labelSizes[value as keyof typeof labelSizes],
    };
  const percent = Number(value);
  return Number.isInteger(percent) && percent >= 100 && percent <= 200
    ? { name: 'Custom', percent }
    : { name: 'Default', percent: 100 };
}

/** @see docs/interface.md */
export function matchesRigPreferences(query: string) {
  return 'rig preferences rig performance processing buffer oversampling a2 size preset switching rig spillover preserve cut delay reverb tails ask auto-discard side labels size dsp cpu'.includes(
    query.trim().toLowerCase(),
  );
}
