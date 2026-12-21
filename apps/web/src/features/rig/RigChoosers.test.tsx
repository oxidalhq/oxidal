// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { rigAudioCommand, rigAudioState } from '../../api';
import { RigChoosers } from './RigChoosers';
import type { RigViewProps } from './useMixedRigSession';

vi.mock('../../api', () => ({
  rigAudioCommand: vi.fn(),
  rigAudioState: vi.fn(),
}));
vi.mock('../../ModelPicker', () => ({
  ModelPicker: ({
    onAudition,
  }: {
    onAudition: (asset: string) => Promise<void>;
  }) => <button onClick={() => void onAudition('model')}>Select model</button>,
}));
vi.mock('../../SlotChooser', () => ({
  SlotChooser: ({
    onBranch,
    onModel,
  }: {
    onBranch?: () => void;
    onModel: (format: 'nam' | 'ir') => void;
  }) => (
    <>
      {onBranch && <button onClick={onBranch}>Branch</button>}
      <button onClick={() => onModel('nam')}>Add NAM</button>
    </>
  ),
}));
afterEach(() => cleanup());

it('branches after the containing TONE3000 chain at a native slot', () => {
  const setCanvasChoice = vi.fn();
  const setLaneSlot = vi.fn();
  render(
    <RigChoosers
      {...({
        rig: {
          laneSlot: { node: 'tone', target: 'empty' },
          setCanvasChoice,
          setLaneSlot,
        },
        vm: {
          editable: true,
          fullRoute: ['before', 'tone', 'after'],
          effectLanes: [{}],
          sceneLanes: [],
          state: {
            phase: 'running',
            configured: { stream: { input: { sample_rate: 48000 } } },
          },
        },
      } as unknown as RigViewProps)}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Branch' }));
  expect(setLaneSlot).toHaveBeenCalledWith(null);
  expect(setCanvasChoice).toHaveBeenCalledWith({
    kind: 'split',
    at: { split: null, path: 0, index: 2 },
  });
});

it('uses the same slot chooser for a native chain without effect or scene lanes', () => {
  const setPicker = vi.fn();
  const setLaneSlot = vi.fn();
  const state = {
    phase: 'running',
    configured: { stream: { input: { sample_rate: 48000 } } },
  };
  render(
    <RigChoosers
      {...({
        rig: {
          laneSlot: { node: 'tone', target: 'empty' },
          setPicker,
          setLaneSlot,
        },
        vm: {
          editable: false,
          fullRoute: null,
          effectLanes: [],
          sceneLanes: [],
          state,
        },
      } as unknown as RigViewProps)}
    />,
  );
  fireEvent.click(
    screen.getByRole('button', { name: /Add NAM|Amp, pedal or rig capture/ }),
  );
  expect(setPicker).toHaveBeenCalledWith(
    expect.objectContaining({
      node: 'tone',
      target: 'empty',
      format: 'nam',
      insert: true,
    }),
  );
  expect(setLaneSlot).toHaveBeenCalledWith(null);
});

it('moves a free native slot only when a model is selected and uses the new cursor', async () => {
  const opening = {
    session: 'daemon',
    revision: 1,
    configured: { revision: 'source' },
    control: { session: 'audio', revision: 2 },
  };
  const moved = {
    ...opening,
    session: 'working-daemon',
    revision: 2,
    control: { session: 'working-audio', revision: 3 },
  };
  const next = {
    ...moved,
    revision: 3,
    control: { ...moved.control, model_change: { progress: { request: 7 } } },
  };
  vi.mocked(rigAudioState).mockResolvedValue(opening as never);
  vi.mocked(rigAudioCommand).mockResolvedValue(next as never);
  const current = { current: opening };
  const command = vi.fn(async () => {
    current.current = moved;
    return true;
  });
  const rig = {
    picker: {
      opening,
      node: 'native',
      target: 'free',
      name: 'Empty slot',
      insert: true,
      reorder: { lane: 'left', block_ids: ['one', 'free', 'two'] },
    },
    laneSlot: null,
    insertion: null,
    current,
    command,
    alive: { current: true },
    sending: { current: false },
    generation: { current: 0 },
    setBusy: vi.fn(),
    setError: vi.fn(),
    setPicker: vi.fn(),
    accept: vi.fn(),
  };
  const vm = {
    state: opening,
    effectLanes: [],
    sceneLanes: [],
    sceneBranches: [],
    fullRoute: null,
  };
  render(<RigChoosers rig={rig as never} vm={vm as never} />);
  expect(command).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Select model' }));
  await waitFor(() => expect(rigAudioCommand).toHaveBeenCalledTimes(1));
  expect(command).toHaveBeenCalledWith({
    kind: 'authoring',
    command: {
      session: 'audio',
      expected_revision: 2,
      node: 'native',
      action: {
        kind: 'edit',
        edit: {
          kind: 'reorder',
          lane: 'left',
          block_ids: ['one', 'free', 'two'],
        },
      },
    },
  });
  expect(rigAudioCommand).toHaveBeenCalledWith(moved, {
    kind: 'model',
    command: {
      session: 'working-audio',
      expected_revision: 3,
      node: 'native',
      operation: {
        kind: 'prepare',
        assignment: { target: 'free', asset: 'model' },
      },
    },
  });
});
