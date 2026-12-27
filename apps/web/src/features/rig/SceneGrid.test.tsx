// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { SceneGrid } from './SceneGrid';
import type { RigViewProps } from './useMixedRigSession';

afterEach(cleanup);

const power = (node: string, block: string, label: string) => ({
  target: { kind: 'native', node, parameter: `block:${block}:enabled` },
  label,
});

function props(savedOff = false): RigViewProps {
  const row = (node: string, block: string, value = false) => ({
    node,
    block,
    value,
  });
  const captures = [row('jc', 'amp'), row('duo', 'l'), row('duo', 'r')];
  return {
    rig: {
      matching: {
        manifest: {
          extensions: {},
          tone3000: { instances: [] },
          oxidal: {
            lv2: [],
            graph: {
              nodes: [
                { id: 'jc', kind: 'tone3000' },
                { id: 'duo', kind: 'tone3000' },
                { id: 'echo', kind: 'lv2' },
              ],
              edges: [],
            },
          },
        },
      },
      sceneSharing: { conflict: false },
      sceneUpdates: null,
      setSceneUpdates: vi.fn(),
      recallScene: vi.fn(),
      saveScenes: vi.fn(),
    },
    vm: {
      disabled: false,
      describeNode: (n: { id: string; kind: string }) => ({
        block: {
          label: { jc: 'jc-clean', duo: 'duo', echo: 'Echo' }[n.id],
          caption: n.kind === 'tone3000' ? 'TONE3000 · Amp' : undefined,
          face: null,
        },
      }),
      state: {
        control: {
          session: 's',
          scene: 'clean',
          native_bypass_defaults: captures,
          native_bypass_armed: captures,
          scenes: {
            branches: [],
            scenes: ['clean', 'lead'].map((id) => ({
              id,
              name: id === 'clean' ? 'Clean' : 'Lead',
              gains: [],
              bypass: [{ node: 'echo', value: id === 'lead' }],
              native_bypass:
                savedOff && id === 'lead' ? [row('jc', 'amp', true)] : [],
            })),
          },
          controls: [
            power(
              'jc',
              'amp',
              'Roland JC 120B · Roland JC 120B · left · enabled',
            ),
            power('duo', 'l', 'Twin · Bright · left · enabled'),
            power('duo', 'r', 'Twin · Dark · right · enabled'),
          ],
        },
      },
    },
  } as unknown as RigViewProps;
}
const grid = (p: RigViewProps) =>
  render(<SceneGrid {...p} open onOpenChange={() => {}} />);
const rows = () =>
  screen.getAllByRole('rowheader').map((cell) => cell.textContent);

it('names each block once, with its captures under it', () => {
  grid(props());
  expect(rows()).toEqual([
    'jc-cleanRoland JC 120B',
    'duoTONE3000 · Amp',
    'Twin · Bright · left',
    'Twin · Dark · right',
    'Echo',
  ]);
});

it('keeps a row for an only capture that the preset saves as off', () => {
  grid(props(true));
  expect(rows().slice(0, 2)).toEqual([
    'jc-cleanRoland JC 120B',
    'Roland JC 120B · left',
  ]);
});

it('leaves only what differs, captures included', () => {
  grid(props());
  fireEvent.click(screen.getByRole('switch'));
  expect(rows()).toEqual(['Echo']);
});
