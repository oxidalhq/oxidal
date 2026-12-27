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
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SelectedBlockPanel } from './SelectedBlockPanel';
import type { RigViewProps } from './useMixedRigSession';

vi.mock('../../api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../api')>()),
  rigBlocks: vi.fn(
    async () =>
      new Map(
        ['a', 'b'].map((letter) => [
          letter.repeat(64),
          Array.from({ length: letter === 'a' ? 4 : 26 }, (_, i) => ({
            id: `${letter}${i}`,
            lane: 'left',
            kind: 'nam',
            title: '',
            gear: '',
          })),
        ]),
      ),
  ),
}));
afterEach(cleanup);

function props(removeBlock = vi.fn(), busy = false) {
  return {
    onRemoved: vi.fn(),
    rig: {
      busy,
      command: vi.fn(),
      deleteBlock: vi.fn(),
      edit: null,
      editChain: vi.fn(),
      removeBlock,
      editing: false,
      picker: null,
      setCanvasChoice: vi.fn(),
      setPathSides: vi.fn(),
      shift: vi.fn(),
      shiftPath: vi.fn(),
      switching: false,
    },
    vm: {
      disabled: busy,
      draft: false,
      structureDisabled: busy,
      editable: true,
      fullRoute: ['echo'],
      inLane: false,
      place: { first: true, last: true },
      running: true,
      sceneCanvas: null,
      selected: { id: 'echo', kind: 'lv2' },
      selectedBranch: { paths: 0 },
      selectedInScene: false,
      selectedSpot: undefined,
      selectedView: {
        block: { kind: 'delay' },
        bypass: { target: { kind: 'bypass', node: 'echo' }, value: 0 },
        label: 'Echo',
      },
      state: { control: { session: 's', revision: 1, controls: [] } },
    },
  } as unknown as RigViewProps & { onRemoved: () => void };
}

it('asks before removing the selected block, and Cancel keeps it', () => {
  const removeBlock = vi.fn();
  render(<SelectedBlockPanel {...props(removeBlock)} />);
  fireEvent.click(screen.getByRole('button', { name: 'Remove Echo' }));
  expect(removeBlock).not.toHaveBeenCalled();
  const confirm = screen.getByRole('dialog', { name: 'Remove Echo' });
  expect(confirm).toHaveTextContent(
    'Remove Echo and its settings from this preset?',
  );
  fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog', { name: 'Remove Echo' })).toBeNull();
  expect(removeBlock).not.toHaveBeenCalled();
});

it('removes the block once confirmed', () => {
  const removeBlock = vi.fn();
  render(<SelectedBlockPanel {...props(removeBlock)} />);
  fireEvent.click(screen.getByRole('button', { name: 'Remove Echo' }));
  const confirm = screen.getByRole('dialog', { name: 'Remove Echo' });
  const remove = within(confirm).getByRole('button', { name: 'Remove' });
  fireEvent.click(remove);
  expect(removeBlock).toHaveBeenCalledExactlyOnceWith('echo');
  expect(screen.queryByRole('dialog', { name: 'Remove Echo' })).toBeNull();
});

it('offers no Remove while a change is in flight', () => {
  render(<SelectedBlockPanel {...props(vi.fn(), true)} />);
  expect(screen.getByRole('button', { name: 'Remove Echo' })).toBeDisabled();
});

it('keeps Remove and Move while audio is stopped, without the live on/off switch', () => {
  const input = props();
  Object.assign(input.vm, {
    running: false,
    draft: true,
    disabled: true,
    structureDisabled: false,
  });
  render(<SelectedBlockPanel {...input} />);
  expect(screen.getByRole('button', { name: 'Remove Echo' })).toBeEnabled();
  expect(screen.queryByRole('switch')).toBeNull();
});

it('says that the inner blocks of a TONE3000 preset need audio while it is stopped', () => {
  const input = props();
  input.vm.selected!.kind = 'tone3000';
  Object.assign(input.vm, {
    running: false,
    draft: true,
    disabled: true,
    structureDisabled: false,
  });
  render(<SelectedBlockPanel {...input} />);
  expect(screen.getByText(/inside a TONE3000 preset need audio/)).toBeVisible();
  cleanup();
  // A plain effect has no such limit.
  const effect = props();
  Object.assign(effect.vm, { running: false, draft: true });
  render(<SelectedBlockPanel {...effect} />);
  expect(screen.queryByText(/need audio/)).toBeNull();
});

it('shows nothing for a rig that is neither playing nor holding a preset', () => {
  const input = props();
  Object.assign(input.vm, { running: false, draft: false });
  const { container } = render(<SelectedBlockPanel {...input} />);
  expect(container).toBeEmptyDOMElement();
});

it('can remove an added TONE3000 host block that is not a scene anchor', () => {
  const input = props();
  input.vm.selected!.kind = 'tone3000';
  render(<SelectedBlockPanel {...input} />);
  expect(screen.getByRole('button', { name: 'Remove Echo' })).toBeEnabled();
});

describe('the Delete key', () => {
  it('removes the selected block and says which one', () => {
    const input = props();
    render(<SelectedBlockPanel {...input} />);
    fireEvent.keyDown(document.body, { key: 'Delete' });
    expect(input.rig.deleteBlock).toHaveBeenCalledWith('echo', 'Echo');
    expect(input.onRemoved).toHaveBeenCalled();
  });

  it('takes Backspace as well, once per press', () => {
    const input = props();
    render(<SelectedBlockPanel {...input} />);
    fireEvent.keyDown(document.body, { key: 'Backspace' });
    fireEvent.keyDown(document.body, { key: 'Backspace', repeat: true });
    expect(input.rig.deleteBlock).toHaveBeenCalledTimes(1);
  });

  it('leaves the key to a text field, a dialog and other keys', () => {
    const input = props();
    render(
      <>
        <input aria-label="Name" />
        <SelectedBlockPanel {...input} />
      </>,
    );
    fireEvent.keyDown(screen.getByLabelText('Name'), { key: 'Backspace' });
    fireEvent.keyDown(document.body, { key: 'a' });
    expect(input.rig.deleteBlock).not.toHaveBeenCalled();
    // The Remove confirmation owns the key while it is open.
    fireEvent.click(screen.getByRole('button', { name: 'Remove Echo' }));
    fireEvent.keyDown(document.body, { key: 'Delete' });
    expect(input.rig.deleteBlock).not.toHaveBeenCalled();
  });

  it('does nothing while a change is in flight or Protect is on', () => {
    const busy = props(vi.fn(), true);
    render(<SelectedBlockPanel {...busy} />);
    fireEvent.keyDown(document.body, { key: 'Delete' });
    expect(busy.rig.deleteBlock).not.toHaveBeenCalled();
    cleanup();
    const protectedRig = props();
    Object.assign(protectedRig.vm, { protected: true });
    render(<SelectedBlockPanel {...protectedRig} />);
    fireEvent.keyDown(document.body, { key: 'Delete' });
    expect(protectedRig.rig.deleteBlock).not.toHaveBeenCalled();
  });
});

it('says how much of a heavy rig each path carries', async () => {
  const input = props();
  Object.assign(input.rig, {
    matching: {
      revision: 'r',
      manifest: {
        resources: [
          { id: 'ra', sha256: 'a'.repeat(64) },
          { id: 'rb', sha256: 'b'.repeat(64) },
        ],
        tone3000: {
          instances: [
            { id: 'ia', preset: 'ra' },
            { id: 'ib', preset: 'rb' },
          ],
        },
        oxidal: {
          graph: {
            nodes: [
              { id: 'echo', kind: 'tone3000', instance: 'ia' },
              { id: 'other', kind: 'tone3000', instance: 'ib' },
            ],
          },
        },
      },
    },
  });
  Object.assign(input.vm, {
    inLane: true,
    selectedBranch: { paths: 2, merge: 'merge', port: 0 },
    selectedSpot: {
      index: 0,
      length: 1,
      owners: [{ split: 'split', merge: 'merge', path: 0, paths: 2 }],
    },
    fullRoute: [
      {
        split: 'split',
        merge: 'merge',
        gains: [1, 1],
        branches: [['echo'], ['other']],
      },
    ],
    state: {
      configured: { stream: { output: { period_frames: 64 } } },
      control: { session: 's', revision: 1, controls: [] },
    },
  });
  render(<SelectedBlockPanel {...input} />);
  // 30 blocks play at once against a guide of 12 at 64 frames.
  expect(await screen.findByText('Path 1 of 2 · 4 of 30 blocks')).toBeVisible();
});

it('adds nothing to a path of a rig that is within the guide', async () => {
  const input = props();
  Object.assign(input.rig, {
    matching: {
      revision: 'r',
      manifest: {
        resources: [{ id: 'ra', sha256: 'a'.repeat(64) }],
        tone3000: { instances: [{ id: 'ia', preset: 'ra' }] },
        oxidal: {
          graph: { nodes: [{ id: 'echo', kind: 'tone3000', instance: 'ia' }] },
        },
      },
    },
  });
  Object.assign(input.vm, {
    inLane: true,
    selectedBranch: { paths: 2, merge: 'merge', port: 0 },
    selectedSpot: {
      index: 0,
      length: 1,
      owners: [{ split: 'split', merge: 'merge', path: 0, paths: 2 }],
    },
    fullRoute: [
      {
        split: 'split',
        merge: 'merge',
        gains: [1, 1],
        branches: [['echo'], ['other']],
      },
    ],
    state: {
      configured: { stream: { output: { period_frames: 64 } } },
      control: { session: 's', revision: 1, controls: [] },
    },
  });
  render(<SelectedBlockPanel {...input} />);
  expect(await screen.findByText('Path 1 of 2')).toBeVisible();
});
