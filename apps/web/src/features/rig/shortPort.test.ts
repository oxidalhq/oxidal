// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import { shortPort } from './shortPort';

it('names a controller once and keeps it clear of the rig', () => {
  expect(shortPort('SINCO · SINCO MIDI 1')).toBe('SINCO');
  expect(shortPort('Pedal')).toBe('Pedal');
  expect(shortPort('Hub · Port 2')).toBe('Hub · Port 2');
  expect(shortPort('A very long controller name')).toHaveLength(16);
});
