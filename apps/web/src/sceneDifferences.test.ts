// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import { sceneDifferences } from './sceneDifferences';
it('compares signed path levels and distinguishes missing settings, zero, bypass and native targets', () => {
  const common = {
    id: 'a',
    name: 'A',
    gains: [{ node: 'mix', port: 0, value: 1 }],
    controls: [{ node: 'drive', symbol: 'tone', value: 0 }],
  };
  const other = {
    ...common,
    id: 'b',
    gains: [{ node: 'mix', port: 0, value: -1 }],
    bypass: [{ node: 'drive', value: false }],
    native_bypass: [{ node: 'drive', block: 'tone', value: true }],
    native_controls: [{ node: 'drive', parameter: 'tone', value: 0 }],
  };
  expect(
    sceneDifferences(common, other, []).map((r) => [r.left, r.right]),
  ).toEqual([
    ['1', '-1'],
    ['Not set', 'On'],
    ['Not set', 'Bypassed'],
    ['Not set', '0'],
  ]);
  expect(sceneDifferences(other, other, [])).toEqual([]);
});
