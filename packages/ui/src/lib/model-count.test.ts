// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import { modelCount } from './model-count';

it('says how many of a tone’s models are on this device', () => {
  expect(modelCount(undefined)).toBeUndefined();
  expect(modelCount(1)).toBe('1 model');
  expect(modelCount(3)).toBe('3 models');
  expect(modelCount(3, 3)).toBe('3 models');
  expect(modelCount(3, 1)).toBe('1 of 3 models on this device');
});
