// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { FocusRouting } from './FocusRouting';
import type { RigViewProps } from './useMixedRigSession';

afterEach(cleanup);

const merge = (side: string, port: number, value: number) => ({
  target: { kind: 'merge', node: `merge-${side}`, port },
  value,
  minimum: -4,
  maximum: 4,
});

/** Echo on Path 1 of a two-path split; Path 2 is empty. */
function props(vm: object = {}) {
  const rig = {
    busy: false,
    deleteBlock: vi.fn(),
    edit: null,
    editChain: vi.fn(),
    editing: false,
    picker: null,
    setCanvasChoice: vi.fn(),
    setPathSides: vi.fn(async () => {}),
    shift: vi.fn(),
    shiftPath: vi.fn(),
    switching: false,
  };
  const view = {
    rig,
    vm: {
      disabled: false,
      structureDisabled: false,
      editable: true,
      fullRoute: [{ split: 'split', merge: 'merge', branches: [['echo'], []] }],
      place: { first: true, last: false },
      running: true,
      sceneCanvas: null,
      selected: { id: 'echo', kind: 'lv2' },
      selectedInScene: false,
      selectedSpot: {
        index: 0,
        length: 1,
        owners: [{ split: 'split', path: 0, paths: 2 }],
      },
      selectedView: { block: { kind: 'delay' }, label: 'Echo' },
      state: {
        control: {
          controls: [
            merge('left', 0, 1),
            merge('right', 0, 1),
            merge('left', 1, 0.5),
            merge('right', 1, 0.5),
          ],
        },
      },
      ...vm,
    },
  } as unknown as RigViewProps;
  return { rig, view };
}
const button = (name: string) => screen.getByRole('button', { name });

it('moves the block and stays open', () => {
  const { rig, view } = props();
  const onDone = vi.fn();
  render(<FocusRouting {...view} onDone={onDone} />);
  expect(button('Move Echo left')).toBeDisabled();
  expect(button('Move Echo to the path above')).toBeDisabled();
  fireEvent.click(button('Move Echo to the path below'));
  expect(rig.shiftPath).toHaveBeenCalledExactlyOnceWith('echo', 1);
  fireEvent.click(button('Move Echo right'));
  expect(rig.shift).toHaveBeenCalledExactlyOnceWith('echo', 1);
  expect(onDone).not.toHaveBeenCalled();
  fireEvent.click(button('Done'));
  expect(onDone).toHaveBeenCalledOnce();
});

it('mixes every path of the split and marks the block’s own', () => {
  const { rig, view } = props();
  render(<FocusRouting {...view} />);
  const own = screen.getByRole('group', { name: 'Path 1 mix' });
  const other = screen.getByRole('group', { name: 'Path 2 mix' });
  expect(own).toHaveAttribute('aria-current', 'true');
  expect(other).not.toHaveAttribute('aria-current');
  expect(within(other).getByText('-6.0 dB')).toBeVisible();
  fireEvent.click(button('Invert path 2 polarity'));
  expect(rig.setPathSides).toHaveBeenCalledExactlyOnceWith([
    [{ kind: 'merge', node: 'merge-left', port: 1 }, -0.5],
    [{ kind: 'merge', node: 'merge-right', port: 1 }, -0.5],
  ]);
});

it('asks before removing a path with effects, and not for an empty one', async () => {
  const { rig, view } = props();
  render(<FocusRouting {...view} />);
  const remove = (path: number) => {
    fireEvent.keyDown(button(`More for path ${path}`), { key: 'Enter' });
    fireEvent.click(
      screen.getByRole('menuitem', { name: new RegExp(`Remove path ${path}`) }),
    );
  };
  remove(1);
  const confirm = await screen.findByRole('dialog', { name: 'Remove Path 1' });
  expect(confirm).toHaveTextContent('its 1 effect?');
  expect(rig.editChain).not.toHaveBeenCalled();
  fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
  remove(2);
  expect(rig.editChain).toHaveBeenCalledOnce();
});

it('locks every change while an edit is in flight', () => {
  const { view } = props();
  Object.assign(view.rig, { editing: true, busy: true });
  render(<FocusRouting {...view} />);
  expect(button('Move Echo to the path below')).toBeDisabled();
  expect(button('Split here')).toBeDisabled();
  expect(button('Add path')).toBeDisabled();
  expect(button('Invert path 1 polarity')).toBeDisabled();
});

it('says why a scene path has no path controls', () => {
  const { view } = props({
    sceneCanvas: { split: 'split', names: ['Clean', 'Lead'] },
  });
  render(<FocusRouting {...view} />);
  expect(screen.getByText(/Each scene is one path/)).toBeVisible();
  expect(screen.queryByRole('group', { name: 'Path mix' })).toBeNull();
});

it('says levels need audio only while audio is stopped', () => {
  const stopped = props({ running: false, state: { control: null } });
  const { unmount } = render(<FocusRouting {...stopped.view} />);
  expect(screen.getByText(/Start audio to set each path/)).toBeVisible();
  unmount();
  render(<FocusRouting {...props().view} />);
  expect(screen.queryByText(/Start audio to set each path/)).toBeNull();
});

it('lines up the amps of a preset whose routing cannot be edited here', () => {
  const levels = (left: number, right: number) => ({
    // An assistant's preset numbers its two sides.
    control: {
      controls: [0, 1].flatMap((side) =>
        [left, right].map((value, port) => ({
          ...merge('', port, value),
          target: { kind: 'merge', node: `scene-return-${side}`, port },
        })),
      ),
    },
  });
  const built = {
    editable: false,
    fullRoute: null,
    selectedSpot: null,
    selected: { id: 'amp-1', kind: 'tone3000' },
  };
  const side = (n: number) => [
    ['in', n, `scene-input-${n}`, 0],
    [`scene-input-${n}`, 0, 'amp-1', n],
    [`scene-input-${n}`, 1, 'amp-2', n],
    ['amp-1', n, `scene-return-${n}`, 0],
    ['amp-2', n, `scene-return-${n}`, 1],
    [`scene-return-${n}`, 0, 'out', n],
  ];
  const graph = {
    nodes: [
      { id: 'in', kind: 'input' },
      { id: 'out', kind: 'output' },
      ...['amp-1', 'amp-2'].map((id) => ({ id, kind: 'tone3000' })),
      ...[0, 1].flatMap((n) => [
        { id: `scene-input-${n}`, kind: 'split' },
        { id: `scene-return-${n}`, kind: 'merge', inputGains: [1, 0] },
      ]),
    ],
    edges: [...side(0), ...side(1)].map(([from, out, to, into]) => ({
      from: { node: from, port: out },
      to: { node: to, port: into },
    })),
  };
  const matching = { manifest: { oxidal: { graph } } };
  const { view } = props({ ...built, state: levels(0.7, 0.7) });
  Object.assign(view.rig, { matching });
  const { rerender } = render(<FocusRouting {...view} />);
  expect(button('Align paths')).toBeEnabled();
  expect(button('Match paths')).toBeEnabled();
  // With one amp silent there is nothing to compare.
  const { view: alone } = props({ ...built, state: levels(1, 0) });
  Object.assign(alone.rig, { matching });
  rerender(<FocusRouting {...alone} />);
  expect(screen.queryByRole('button', { name: 'Align paths' })).toBeNull();
});
