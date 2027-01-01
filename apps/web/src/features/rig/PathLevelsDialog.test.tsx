// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { PathLevel } from './PathLevel';
import { PathLevelsDialog } from './PathLevelsDialog';
import { RigChainSurfaceChooser } from './RigChainSurfaceChooser';
import type { RigViewProps } from './useMixedRigSession';

vi.mock('../../api', async (actual) => ({
  ...(await actual<typeof import('../../api')>()),
  installedLv2: vi.fn().mockResolvedValue([]),
}));

afterEach(cleanup);

// Split: Path 1 holds Echo and a nested split with Hall; Path 2 is dry.
const fullRoute = [
  {
    split: 'split',
    merge: 'merge',
    gains: [1, 1],
    branches: [
      [
        'echo',
        {
          split: 'inner',
          merge: 'inner-merge',
          gains: [1, 1],
          branches: [['hall'], []],
        },
      ],
      [],
    ],
  },
];
function props(editChain = vi.fn()) {
  const setRoutingSplit = vi.fn();
  return {
    editChain,
    setRoutingSplit,
    view: {
      rig: {
        busy: false,
        edit: null,
        editChain,
        editing: false,
        routingSplit: 'split',
        setPathSides: vi.fn(),
        setRoutingSplit,
      },
      vm: {
        disabled: false,
        editable: true,
        fullRoute,
        state: { control: { controls: [] } },
      },
    } as unknown as RigViewProps,
  };
}

it('asks before removing a path with effects, naming the path and count', () => {
  const { editChain, view } = props();
  render(<PathLevelsDialog {...view} />);
  fireEvent.click(screen.getByRole('button', { name: 'Remove path 1' }));
  expect(editChain).not.toHaveBeenCalled();
  const confirm = screen.getByRole('dialog', { name: 'Remove Path 1' });
  expect(confirm).toHaveTextContent('Remove Path 1 and its 2 effects?');
  fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog', { name: 'Remove Path 1' })).toBeNull();
  expect(editChain).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Remove path 1' }));
  fireEvent.click(
    within(screen.getByRole('dialog', { name: 'Remove Path 1' })).getByRole(
      'button',
      { name: 'Remove' },
    ),
  );
  expect(editChain).toHaveBeenCalledTimes(1);
});

it('removes an empty path at once', () => {
  const { editChain, view } = props();
  render(<PathLevelsDialog {...view} />);
  fireEvent.click(screen.getByRole('button', { name: 'Remove path 2' }));
  expect(screen.queryByRole('dialog', { name: /^Remove Path/ })).toBeNull();
  expect(editChain).toHaveBeenCalledTimes(1);
});

it('titles the effect chooser for Replace… and for Add', () => {
  const chooser = (kind: 'replace' | 'add') =>
    ({
      rig: {
        canvasChoice:
          kind === 'replace'
            ? { kind, id: 'echo' }
            : { kind, at: { split: null, path: 0, index: 0 } },
        editChain: vi.fn(),
        matching: null,
        setCanvasChoice: vi.fn(),
      },
      vm: {
        changed: false,
        fullRoute,
        state: { configured: { stream: { input: { sample_rate: 48000 } } } },
      },
    }) as unknown as RigViewProps;
  const { unmount } = render(
    <RigChainSurfaceChooser {...chooser('replace')} />,
  );
  expect(
    screen.getByRole('button', { name: /Add NAM|Amp, pedal or rig capture/ }),
  ).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /^Effect/ }));
  expect(screen.getByRole('dialog', { name: 'Replace with…' })).toBeVisible();
  unmount();
  render(<RigChainSurfaceChooser {...chooser('add')} />);
  fireEvent.click(screen.getByRole('button', { name: /^Effect/ }));
  expect(screen.getByRole('dialog', { name: 'Add an effect' })).toBeVisible();
});

it('keeps Invert when a path is taken to Off and raised again', async () => {
  const onCommit = vi.fn(async () => {});
  const row = (id: string, path: number, gain: number) => (
    <PathLevel
      id={id}
      path={path}
      left={gain}
      right={gain}
      disabled={false}
      onCommit={onCommit}
    />
  );
  const type = (db: string) => {
    fireEvent.click(screen.getByRole('button', { name: /dB$|^Off$/ }));
    const box = screen.getByLabelText('Value in dB');
    fireEvent.change(box, { target: { value: db } });
    fireEvent.keyDown(box, { key: 'Enter' });
  };
  const invert = (path: number) =>
    screen.getByRole('button', { name: `Invert path ${path} polarity` });
  // An inverted path at half level is taken to Off.
  const first = render(row('merge:1', 2, -0.5));
  expect(invert(2)).toHaveAttribute('aria-pressed', 'true');
  type('-60');
  await waitFor(() => expect(onCommit).toHaveBeenLastCalledWith(0, 0));
  first.unmount();
  // The gains read back as 0 and 0, which cannot carry the polarity.
  const second = render(row('merge:1', 2, 0));
  expect(screen.getByText('Off')).toBeVisible();
  expect(invert(2)).toHaveAttribute('aria-pressed', 'true');
  type('0');
  await waitFor(() => expect(onCommit).toHaveBeenLastCalledWith(-1, -1));
  second.unmount();
  // Another path at Off is not inverted by it.
  render(row('merge:0', 1, 0));
  expect(invert(1)).toHaveAttribute('aria-pressed', 'false');
});

it('shows the device level again when a change is refused', async () => {
  let refuse = () => {};
  const onCommit = vi.fn(
    () => new Promise<void>((resolve) => (refuse = resolve)),
  );
  render(
    <PathLevel
      path={1}
      left={1}
      right={1}
      disabled={false}
      onCommit={onCommit}
    />,
  );
  fireEvent.keyDown(screen.getByRole('slider', { name: 'Path 1 pan' }), {
    key: 'Home',
  });
  expect(onCommit).toHaveBeenCalledExactlyOnceWith(1, 0);
  const pan = screen.getByRole('slider', { name: 'Path 1 pan' });
  expect(pan).toHaveAttribute('aria-valuetext', '100% left');
  refuse();
  await waitFor(() => expect(pan).toHaveAttribute('aria-valuetext', 'Centre'));
});

it('opens the levels of a preset whose routing cannot be edited', () => {
  const { view } = props();
  const merge = (side: string, port: number) => ({
    target: { kind: 'merge', node: `merge-${side}`, port },
    value: 1,
    minimum: 0,
    maximum: 2,
  });
  Object.assign(view.vm, {
    editable: false,
    fullRoute: null,
    canvasRoute: fullRoute,
    state: {
      control: {
        controls: [0, 1].flatMap((p) => [merge('left', p), merge('right', p)]),
      },
    },
  });
  render(<PathLevelsDialog {...view} />);
  expect(screen.getByRole('dialog', { name: 'Split · 2 paths' })).toBeVisible();
  expect(screen.queryByRole('button', { name: /^Remove path/ })).toBeNull();
  expect(screen.queryByText(/Removing the second-last path/)).toBeNull();
});

it('says so when a preset has no path levels to change', () => {
  const { view } = props();
  Object.assign(view.vm, {
    editable: false,
    fullRoute: null,
    canvasRoute: fullRoute,
  });
  render(<PathLevelsDialog {...view} />);
  expect(
    screen.getByRole('dialog', { name: 'These paths are fixed' }),
  ).toBeVisible();
});
