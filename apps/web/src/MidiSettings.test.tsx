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

import {
  type AudioState,
  type MidiMap,
  playbackCommand,
  playbackState,
  rigAudioCommand,
  type RigAudioState,
  rigAudioState,
} from './api';
import { MidiSettings } from './MidiSettings';
vi.mock('./api', () => ({
  playbackState: vi.fn(),
  graphAudioState: vi.fn(),
  playbackCommand: vi.fn(),
  rigAudioState: vi.fn(),
  rigAudioCommand: vi.fn(),
}));
vi.mock('./SceneMidi', () => ({
  MidiControls: ({
    onApply,
    disabled,
  }: {
    onApply: (v: null) => Promise<void>;
    disabled: boolean;
  }) => (
    <button disabled={disabled} onClick={() => void onApply(null)}>
      Disable MIDI
    </button>
  ),
}));
vi.mock('./MidiMapScreen', () => ({
  MidiMapScreen: ({
    onMapApplied,
  }: {
    onMapApplied: (map: MidiMap) => Promise<void>;
  }) => (
    <button
      onClick={() =>
        void onMapApplied({
          revision: 'r',
          input: 'hw:SINCO,0,0',
          channel: 1,
          bank_profiles: [
            {
              input: 'hw:SINCO,0,0',
              channel: 1,
              chocolate: true,
              scenes: 4,
              entries: [null, null, null, null],
            },
          ],
          entries: [
            {
              entry: { kind: 'rig', id: 'rig' },
              bindings: [
                { program: 0, scene: 'lead' },
                { controller: 16, scene: 'clean' },
              ],
              branch_bindings: [],
              parameter_bindings: [],
              disabled: [{ kind: 'scene', program: 0 }],
            },
          ],
        })
      }
    >
      Whole MIDI map
    </button>
  ),
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
it('sends native MIDI configuration to the native owner and keeps rejection visible', async () => {
  const native = {
    phase: 'running',
    session: 'n',
    revision: 2,
    controls: [],
  } as unknown as AudioState;
  vi.mocked(playbackState).mockResolvedValue(native);
  vi.mocked(rigAudioState).mockResolvedValue({
    phase: 'stopped',
  } as RigAudioState);
  vi.mocked(playbackCommand).mockRejectedValue(new Error('Session changed'));
  render(<MidiSettings connected />);
  fireEvent.click(await screen.findByRole('button', { name: 'Disable MIDI' }));
  await screen.findByRole('alert');
  expect(playbackCommand).toHaveBeenCalledWith(native, {
    kind: 'midi',
    settings: null,
  });
  expect(rigAudioCommand).not.toHaveBeenCalled();
});
it('sends mixed MIDI configuration only to the active mixed owner', async () => {
  const mixed = {
    phase: 'running',
    session: 'm',
    revision: 3,
    control: { controls: [] },
  } as unknown as RigAudioState;
  vi.mocked(playbackState).mockResolvedValue({
    phase: 'stopped',
  } as AudioState);
  vi.mocked(rigAudioState).mockResolvedValue(mixed);
  vi.mocked(rigAudioCommand).mockResolvedValue(mixed);
  render(<MidiSettings connected />);
  fireEvent.click(await screen.findByRole('button', { name: 'Disable MIDI' }));
  await waitFor(() =>
    expect(rigAudioCommand).toHaveBeenCalledWith(mixed, {
      kind: 'midi',
      settings: null,
    }),
  );
  expect(playbackCommand).not.toHaveBeenCalled();
});

it('leaves disabled scene programs out of the live worker when applying bank assignments', async () => {
  const mixed = {
    phase: 'running',
    session: 'm',
    revision: 3,
    configured: { revision: 'rig' },
    control: { controls: [] },
  } as unknown as RigAudioState;
  vi.mocked(playbackState).mockResolvedValue({
    phase: 'stopped',
  } as AudioState);
  vi.mocked(rigAudioState).mockResolvedValue(mixed);
  vi.mocked(rigAudioCommand).mockResolvedValue(mixed);
  render(<MidiSettings connected />);
  await screen.findByRole('button', { name: 'Disable MIDI' });
  fireEvent.click(screen.getByRole('button', { name: 'Whole MIDI map' }));
  await waitFor(() =>
    expect(rigAudioCommand).toHaveBeenCalledWith(mixed, {
      kind: 'midi',
      settings: expect.objectContaining({
        bindings: [{ controller: 16, scene: 'clean' }],
      }),
    }),
  );
});
