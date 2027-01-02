// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { PathTools } from '@oxidal/design-system/widgets/path-tools';

import { comparePaths } from '../../api';
import type { PathNote } from './pathTools';
import type { RigViewProps } from './useMixedRigSession';
import { usePathTools } from './usePathTools';

vi.mock('../../api', async (actual) => ({
  ...(await actual<typeof import('../../api')>()),
  comparePaths: vi.fn(),
}));
const compare = vi.mocked(comparePaths);
beforeEach(() => {
  compare.mockReset();
});
afterEach(cleanup);

type Vm = RigViewProps['vm'];
const gain = (node: string, port: number, value: number) => ({
  target: { kind: 'merge', node, port },
  value,
});
function view(names = ['left', 'right'], second = 1, delays?: number[]) {
  let loading = false;
  let builds = 0;
  const live = { current: { configured: { revision: 'one' } } };
  const rig = {
    current: live,
    matching: { revision: 'one' },
    setPathSides: vi.fn(async () => {}),
    stepHistory: vi.fn(),
    // The rig plays a new version once it is built. Its paths are not known
    // while that one loads.
    rebuild: vi.fn(async () => {
      loading = true;
      builds += 1;
      await act(async () => page.rerender(<Rig />));
      loading = false;
      live.current = { configured: { revision: 'two' } };
      rig.matching = { revision: 'two' };
    }),
  };
  const vm = {
    running: true,
    state: {
      control: {
        session: 's',
        revision: 4,
        source_revision: 'one',
        controls: names.flatMap((side) => [
          gain(`merge-${side}`, 0, 1),
          gain(`merge-${side}`, 1, second),
        ]),
      },
    },
  } as unknown as Vm;
  const split = {
    split: 'split',
    merge: 'merge',
    gains: [1, second],
    ...(delays ? { delays } : {}),
    branches: [['a'], ['b']],
  };
  function Tools({ rig: shown }: { rig: object }) {
    const compared = usePathTools(
      { rig: shown as RigViewProps['rig'], vm },
      loading ? undefined : split,
    );
    return compared && <PathTools {...compared.tools} />;
  }
  /** The rig stays while its panel is built again for a new version. */
  function Rig() {
    const [pathNote, setPathNote] = useState<PathNote | null>(null);
    return <Tools key={builds} rig={{ ...rig, pathNote, setPathNote }} />;
  }
  const page = render(<Rig />);
  return rig;
}
const press = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));
const upsideDown = [
  { lufs: -20, later_ms: 0, inverted: false, alike: 1 },
  { lufs: -26, later_ms: 0.1458, inverted: true, alike: 0.94 },
];

it('lines the paths up as one change that Undo takes back', async () => {
  compare.mockResolvedValue(upsideDown);
  const rig = view();
  press('Align paths');
  expect(await screen.findByText(/Flipped path 2/)).toBeVisible();
  expect(compare.mock.calls[0]![0]).toEqual({
    session: 's',
    revision: 4,
    source_revision: 'one',
    left: 'merge-left',
    right: 'merge-right',
  });
  expect(rig.rebuild).toHaveBeenCalledOnce();
  press('Undo');
  expect(rig.stepHistory).toHaveBeenCalledExactlyOnceWith(-1);
});

it('matches the levels live, also in a preset with numbered sides', async () => {
  compare.mockResolvedValue(upsideDown);
  const rig = view(['0', '1']);
  press('Match paths');
  expect(await screen.findByText(/Turned path 1 down 6.0 dB/)).toBeVisible();
  const by = 10 ** (-6 / 20);
  expect(rig.setPathSides).toHaveBeenCalledExactlyOnceWith([
    [{ kind: 'merge', node: 'merge-0', port: 0 }, by],
    [{ kind: 'merge', node: 'merge-1', port: 0 }, by],
  ]);
  expect(rig.rebuild).not.toHaveBeenCalled();
  press('Undo');
  expect(rig.setPathSides).toHaveBeenLastCalledWith([
    [{ kind: 'merge', node: 'merge-0', port: 0 }, 1],
    [{ kind: 'merge', node: 'merge-1', port: 0 }, 1],
  ]);
});

it('changes nothing when the device could not listen', async () => {
  compare.mockRejectedValue(new Error('no'));
  const rig = view();
  press('Align paths');
  await waitFor(() =>
    expect(screen.getByRole('status')).not.toBeEmptyDOMElement(),
  );
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Align paths' })).toBeEnabled(),
  );
  expect(rig.rebuild).not.toHaveBeenCalled();
  expect(rig.setPathSides).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
});

it('shows a saved delay and removes it', () => {
  const rig = view(undefined, 1, [0.15, 0]);
  expect(screen.getByText('Path 1 waits 0.15 ms')).toBeVisible();
  press('Remove delay');
  expect(rig.rebuild).toHaveBeenCalledOnce();
});
