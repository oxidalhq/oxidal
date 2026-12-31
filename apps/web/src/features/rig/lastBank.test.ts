// SPDX-FileCopyrightText: 2027 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { beforeEach, expect, it, vi } from 'vitest';

import type { MidiMap } from '../../api';

beforeEach(() => {
  localStorage.clear();
  vi.resetModules();
});

it('knows the bank, its names and its footswitch labels after a reload', async () => {
  const entries = [{ id: 'one', revision: 'a', pinned: false }];
  const mapping = { bank_profiles: [] } as unknown as MidiMap;
  const names = new Map([
    ['a', 'Bright Porch'],
    ['z', 'Not in the bank'],
  ]);
  (await import('./lastBank')).rememberBank({ entries, names, mapping });
  vi.resetModules();
  expect((await import('./lastBank')).lastBank()).toEqual({
    entries,
    mapping,
    names: new Map([['a', 'Bright Porch']]),
  });
});

it('ignores a damaged copy', async () => {
  localStorage.setItem('oxidal.bank.last', '{"entries":4');
  expect((await import('./lastBank')).lastBank()).toBeUndefined();
});
