// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import { type IdStep, withLiveGains } from './rigChain';

const route: IdStep[] = [
  'drive',
  {
    split: 'scenes',
    merge: 'scene-merge',
    gains: [1, 0],
    branches: [
      [
        {
          split: 'split-a',
          merge: 'merge-a',
          gains: [1, 1],
          branches: [['echo'], []],
        },
      ],
      [],
    ],
  },
];

it('draws the path levels now sounding and leaves scene lanes and the saved route alone', () => {
  const live: Record<string, number> = {
    'merge-a-left:0': 0.5,
    'merge-a-right:0': 0.25,
    'scene-merge-left:0': 0,
  };
  const before = structuredClone(route);
  const drawn = withLiveGains(
    route,
    (node, port) => live[`${node}:${port}`],
    'scenes',
  );
  expect(drawn[1]).toMatchObject({
    gains: [1, 0],
    branches: [[{ gains: [0.5, 1], rightGains: [0.25, 1] }], []],
  });
  expect(route).toEqual(before);
});
