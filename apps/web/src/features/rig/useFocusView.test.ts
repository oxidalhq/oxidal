// SPDX-FileCopyrightText: 2027 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { useFocusView } from './useFocusView';
import type { RigViewProps } from './useMixedRigSession';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

/** A preset as the Rig first sees it (loading), then with its first block. */
function preset(revision: string, block?: string, id = 'preset-' + revision) {
  return {
    rig: {
      revision,
      matching: block ? { manifest: { id } } : undefined,
      connected: true,
      selectLaneTile: vi.fn(),
      clearSelection: vi.fn(),
    },
    vm: {
      state: {},
      nodes: [],
      selected: block ? { id: block, kind: 'lv2' } : undefined,
      selectedLaneTile: block,
      nativeTiles: () => [],
    },
  } as unknown as RigViewProps;
}

const open = (phone = false) =>
  renderHook((props: RigViewProps) => useFocusView(props, phone), {
    initialProps: preset('a', 'echo'),
  });

it.each([false, true])(
  'opens pinned Scenes with each new preset (phone: %s)',
  (phone) => {
    const view = open(phone);
    act(() => view.result.current.show('scenes'));
    act(() => view.result.current.toggleScenesPin());
    act(() => view.result.current.placeAt('scenes', 'right'));
    view.rerender(preset('b'));
    expect(view.result.current.tab).toBe('scenes');
    view.rerender(preset('b', 'fuzz'));
    expect(view.result.current.tab).toBe('scenes');
    expect(view.result.current.placements).toEqual({ scenes: 'right' });
  },
);

it('opens a new preset on its block while Scenes is not pinned', () => {
  const view = open();
  act(() => view.result.current.show('scenes'));
  view.rerender(preset('b', 'fuzz'));
  expect(view.result.current.tab).toBe('block');
});

it('stays on the block when the same preset is saved', () => {
  const view = open();
  act(() => view.result.current.show('scenes'));
  act(() => view.result.current.toggleScenesPin());
  act(() => view.result.current.select('echo'));
  view.rerender(preset('a2', 'echo', 'preset-a'));
  expect(view.result.current.tab).toBe('block');
  expect(view.result.current.scenesPinned).toBe(true);
});

it('leaves pinned Scenes folded when the player folded them', () => {
  const view = open();
  act(() => view.result.current.toggleScenesPin());
  act(() => view.result.current.fold(['scenes']));
  view.rerender(preset('b', 'fuzz'));
  expect(view.result.current.tab).toBe('block');
  expect(view.result.current.folded).toEqual(['scenes']);
});

it('shows the controls of a block chosen after the preset has loaded', () => {
  const view = open();
  act(() => view.result.current.toggleScenesPin());
  view.rerender(preset('b'));
  view.rerender(preset('b', 'fuzz'));
  view.rerender(preset('b', 'echo'));
  expect(view.result.current.tab).toBe('block');
});

it('remembers the pin on this device until Scenes is unpinned', () => {
  const first = open();
  act(() => first.result.current.toggleScenesPin());
  first.unmount();
  const second = open();
  expect(second.result.current.tab).toBe('scenes');
  act(() => second.result.current.unpin('scenes'));
  second.unmount();
  expect(open().result.current.scenesPinned).toBe(false);
});
