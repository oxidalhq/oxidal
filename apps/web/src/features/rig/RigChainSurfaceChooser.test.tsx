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

import { downloadVoice } from '../../api';
import { RigChainSurfaceChooser } from './RigChainSurfaceChooser';
import type { RigViewProps } from './useMixedRigSession';

vi.mock('../../api', () => ({ downloadVoice: vi.fn() }));
vi.mock('../../SlotChooser', () => ({
  SlotChooser: ({
    onModel,
    onBranch,
  }: {
    onModel: (kind: string) => void;
    onBranch?: () => void;
  }) => (
    <>
      <button onClick={() => onModel('nam')}>Add NAM</button>
      {onBranch && <button onClick={onBranch}>Branch</button>}
    </>
  ),
}));
let selectTone: (tone: number, model: number, name: string) => Promise<string>;
vi.mock('../../ModelPicker', () => ({
  ModelPicker: ({ onTone }: { onTone: typeof selectTone }) => {
    selectTone = onTone;
    return <p>Choose TONE3000</p>;
  },
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it('offers the same chooser and parallel branch on a chain gap', () => {
  const setCanvasChoice = vi.fn();
  const at = { split: 'scene', path: 1, index: 1 };
  render(
    <RigChainSurfaceChooser
      {...({
        rig: { canvasChoice: { kind: 'gap', at }, setCanvasChoice },
        vm: {
          state: { configured: { stream: { input: { sample_rate: 48000 } } } },
        },
      } as unknown as RigViewProps)}
    />,
  );
  expect(screen.getByRole('button', { name: 'Add NAM' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Branch' }));
  expect(setCanvasChoice).toHaveBeenCalledWith({ kind: 'split', at });
});

it('downloads the chosen capture and inserts its saved source at the requested point', async () => {
  const source = {
    preset: { sha256: 'a'.repeat(64), name: 'Capture', size_bytes: 123 },
    source: { kind: 'owned', preset: 'copy' },
  };
  vi.mocked(downloadVoice).mockResolvedValue({
    capture: { tone_id: 10, model_id: 20, source },
    downloaded: true,
  } as never);
  const state = {
    session: 'session',
    configured: { revision: 'r', stream: { input: { sample_rate: 48000 } } },
  };
  const insertBlock = vi.fn();
  const current = { current: state };
  render(
    <RigChainSurfaceChooser
      {...({
        rig: {
          canvasChoice: { kind: 'add', at: { split: null, path: 0, index: 0 } },
          insertBlock,
          setCanvasChoice: vi.fn(),
          current,
        },
        vm: { state, fullRoute: [] },
      } as unknown as RigViewProps)}
    />,
  );
  fireEvent.click(screen.getByText('Add NAM'));
  await selectTone(10, 20, 'Capture');
  expect(downloadVoice).toHaveBeenCalledWith(10, 20, 'Capture');
  await waitFor(() =>
    expect(insertBlock).toHaveBeenCalledWith(
      { split: null, path: 0, index: 0 },
      expect.objectContaining({
        kind: 'native',
        preset: source.preset,
        source: source.source,
      }),
      false,
    ),
  );
});

it('refuses to insert into a different rig after the download', async () => {
  const state = {
    session: 'before',
    configured: { revision: 'r', stream: { input: { sample_rate: 48000 } } },
  };
  const insertBlock = vi.fn();
  vi.mocked(downloadVoice).mockResolvedValue({} as never);
  render(
    <RigChainSurfaceChooser
      {...({
        rig: {
          canvasChoice: { kind: 'add', at: { split: null, path: 0, index: 0 } },
          insertBlock,
          setCanvasChoice: vi.fn(),
          current: { current: { ...state, session: 'after' } },
        },
        vm: { state, fullRoute: [] },
      } as unknown as RigViewProps)}
    />,
  );
  fireEvent.click(screen.getByText('Add NAM'));
  await expect(selectTone(10, 20, 'Capture')).rejects.toThrow(
    'The playing rig changed',
  );
  expect(insertBlock).not.toHaveBeenCalled();
});

it.each(['Inside the TONE3000 chain', 'As a separate block'])(
  'keeps the requested position when adding %s',
  (name) => {
    const at = { split: 's', path: 3, index: 1 };
    const setCanvasChoice = vi.fn(),
      setPicker = vi.fn();
    const state = {
      session: 'original',
      configured: { revision: 'r1', stream: { input: { sample_rate: 48000 } } },
    };
    const inside = {
      after: 'Combo',
      node: 'amp',
      target: 'slot3',
      opening: state,
    };
    render(
      <RigChainSurfaceChooser
        {...({
          rig: {
            canvasChoice: { kind: 'gap', at, inside },
            setPicker,
            setCanvasChoice,
          },
          vm: { state },
        } as unknown as RigViewProps)}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add NAM' }));
    fireEvent.click(screen.getByRole('button', { name }));
    if (name.startsWith('Inside')) {
      expect(setPicker).toHaveBeenCalledWith(
        expect.objectContaining({
          node: 'amp',
          target: 'slot3',
          format: 'nam',
          insert: true,
          opening: state,
        }),
      );
      expect(setCanvasChoice).toHaveBeenCalledWith(null);
    } else {
      expect(setPicker).not.toHaveBeenCalled();
      expect(setCanvasChoice).toHaveBeenCalledWith({ kind: 'add', at });
    }
  },
);
