// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import type { RigDocument } from '../../api';
import { presetPitch } from './presetPitch';

const host: NonNullable<RigDocument['manifest']['oxidal']> = {
  recall: { tails: 'cut' },
  lv2: [
    {
      id: 'p',
      pluginUri: 'urn:oxidal:plugin:pitch#stereo',
      controls: { semitones: -1 },
      assets: [],
      requiredFeatures: [],
    },
  ],
  graph: {
    nodes: [
      { id: 'in', kind: 'input', audioInputs: 0, audioOutputs: 2 },
      {
        id: 'pitch',
        instance: 'p',
        kind: 'lv2',
        audioInputs: 2,
        audioOutputs: 2,
      },
      { id: 'out', kind: 'output', audioInputs: 2, audioOutputs: 0 },
    ],
    edges: [
      { from: { node: 'in', port: 0 }, to: { node: 'pitch', port: 0 } },
      { from: { node: 'pitch', port: 0 }, to: { node: 'out', port: 0 } },
    ],
  },
};
it('shows a stacked full-wet interval and follows the scene override', () => {
  expect(presetPitch(host, [], -1)).toContain('After the first block −2');
  expect(
    presetPitch(
      host,
      [
        {
          target: { kind: 'lv2', node: 'pitch', symbol: 'semitones' },
          value: 2,
        },
      ],
      -1,
    ),
  ).toContain('After the first block +1');
  expect(
    presetPitch(
      host,
      [{ target: { kind: 'bypass', node: 'pitch' }, value: 1 }],
      -1,
    ),
  ).toBeUndefined();
  expect(presetPitch(host, [], 0)).toBeUndefined();
});
it('never totals parallel or partially wet shifts', () => {
  const parallel = {
    ...host,
    graph: {
      ...host.graph,
      edges: [
        ...host.graph.edges,
        { from: { node: 'in', port: 1 }, to: { node: 'out', port: 1 } },
      ],
    },
  };
  expect(presetPitch(parallel, [], -1)).toContain('paths or blends');
  expect(
    presetPitch(
      host,
      [{ target: { kind: 'lv2', node: 'pitch', symbol: 'mix' }, value: 0.4 }],
      -1,
    ),
  ).toContain('paths or blends');
});
