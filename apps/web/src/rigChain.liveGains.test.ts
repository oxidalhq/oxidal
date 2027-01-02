// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import { type IdStep, silentBlocks, withLiveGains } from './rigChain';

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

it('finds the blocks no sound gets out of', () => {
  const inner = (name: string) => ({
    split: name,
    merge: name + '-merge',
    gains: [1, 0],
    // The first path plays on the left side only.
    rightGains: [0, 0],
    branches: [[name + '-left'], [name + '-off']],
  });
  const levels: IdStep[] = [
    'drive',
    {
      split: 'amps',
      merge: 'amps-merge',
      gains: [0, 0, 1],
      rightGains: [0, -1, 1],
      branches: [['clean', inner('a')], ['flipped'], ['lead', inner('b')]],
    },
    'reverb',
  ];
  // Everything on an off path, nested blocks too. A path that is flipped or
  // plays on one side is heard.
  expect([...silentBlocks(levels)].sort()).toEqual([
    'a-left',
    'a-off',
    'b-off',
    'clean',
  ]);
});

it('follows the playing scene where each path is a scene', () => {
  const lanes = (enabled: (boolean | undefined)[]) => [
    ...silentBlocks(
      [
        {
          split: 'scenes',
          merge: 'scene-merge',
          // Saved levels do not say which scene plays.
          gains: [1, 0],
          branches: [['clean'], ['lead']],
        },
      ],
      { split: 'scenes', enabled },
    ),
  ];
  expect(lanes([false, true])).toEqual(['clean']);
  // Nothing is called silent before the device has said so.
  expect(lanes([undefined, undefined])).toEqual([]);
});
