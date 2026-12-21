// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import { sceneFollowTarget } from './sceneFollow';

it('follows the equivalent block when a scene makes another path sound', () => {
  expect(
    sceneFollowTarget(
      [
        {
          active: true,
          dim: false,
          blocks: [
            { id: 'plain::chorus', label: 'CS Chorus 2' },
            { id: 'plain::add', label: 'Add', empty: true },
          ],
        },
        {
          active: false,
          dim: true,
          blocks: [
            { id: 'velvet::pitch', label: 'Oxidal Pitch' },
            { id: 'velvet::chorus', label: 'CS Chorus 2' },
          ],
        },
      ],
      'velvet::chorus',
    ),
  ).toBe('plain::chorus');
});

it('keeps a selected block when its path is still sounding', () => {
  expect(
    sceneFollowTarget(
      [
        {
          active: true,
          dim: false,
          blocks: [{ id: 'wide::chorus', label: 'CS Chorus 2' }],
        },
      ],
      'wide::chorus',
    ),
  ).toBeUndefined();
});
