// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { describe, expect, it } from 'vitest';

import { safeLink } from './links';

describe('safeLink', () => {
  it('keeps https addresses', () => {
    expect(safeLink('https://www.tone3000.com/tones/1')).toBe(
      'https://www.tone3000.com/tones/1',
    );
  });
  it('drops other schemes and addresses with credentials', () => {
    expect(safeLink('javascript:alert(1)')).toBeUndefined();
    expect(safeLink('http://example.com')).toBeUndefined();
    expect(safeLink('https://user:pass@example.com')).toBeUndefined();
    expect(safeLink('not a url')).toBeUndefined();
    expect(safeLink(undefined)).toBeUndefined();
  });
});
