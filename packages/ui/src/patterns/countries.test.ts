// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import { COUNTRIES, likelyCountry } from './countries';

it('names every country and lists none twice', () => {
  expect(COUNTRIES.length).toBeGreaterThan(170);
  expect(new Set(COUNTRIES.map(({ label }) => label)).size).toBe(
    COUNTRIES.length,
  );
  expect(COUNTRIES.find(({ value }) => value === 'NZ')?.label).toBe(
    'New Zealand',
  );
});

it('guesses from the browser, then from the device', () => {
  expect(likelyCountry('en-AU', 'NZ')).toBe('AU');
  expect(likelyCountry('en', 'NZ')).toBe('NZ');
  expect(likelyCountry('not a language', 'NZ')).toBe('NZ');
  // Antarctica has no radio rules in the list.
  expect(likelyCountry('en-AQ')).toBeNull();
});
