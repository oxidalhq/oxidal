// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import type { RigAudioState } from '../../api';
import { samePreset } from './mixedRigViewModel';

const playing = (revision: string | null, count = 1) =>
  ({
    revision: count,
    configured: revision && { revision },
  }) as unknown as RigAudioState;

it('knows a preset by what plays, not by how often its status changed', () => {
  expect(samePreset(playing('a'), playing('a', 7))).toBe(true);
  expect(samePreset(playing('a'), playing('b'))).toBe(false);
  expect(samePreset(playing('a'), playing(null))).toBe(false);
});

it('follows a first edit to its working copy, and to no other', () => {
  const copy = { copy: 'copy', source: 'a' };
  expect(samePreset(playing('a'), playing('copy'), copy)).toBe(true);
  expect(samePreset(playing('b'), playing('copy'), copy)).toBe(false);
  expect(samePreset(playing('a'), playing('b'), copy)).toBe(false);
});
