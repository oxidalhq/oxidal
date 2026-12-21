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
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import {
  type AudioState,
  captureEngine,
  type NativeDefaults,
  nativeDefaults,
  playbackCommand,
  playbackState,
  rigAudioState,
} from './api';
import { EngineSettings } from './EngineSettings';
vi.mock('./api', () => ({
  captureEngine: vi.fn(),
  nativeDefaults: vi.fn(),
  playbackCommand: vi.fn(),
  playbackState: vi.fn(),
  rigAudioState: vi.fn(() => Promise.reject(new Error('none'))),
  graphAudioState: vi.fn(() => Promise.reject(new Error('none'))),
}));
// jsdom has no modal dialog.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};
beforeEach(() => {
  vi.mocked(captureEngine).mockResolvedValue({
    a2_engine: 'nam-a2-engine',
    comparison: false,
    instruction_set: 'neon',
    tone3000: 'v0.0.14',
    tone3000_revision: '39e00606870ef0532c8020a029fde9e1d922106f',
  });
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
const running = {
  session: 's',
  revision: 4,
  phase: 'running',
  authoring: {
    settings: [
      {
        target: 'osEnabled',
        label: 'Oversampling',
        display: 'On',
        value: 1,
        toggle: true,
      },
      {
        target: 'block:a:slimSize',
        label: 'NAM size · left · Amp',
        display: 'Lite',
        value: 0,
      },
    ],
    setting_steps: { osEnabled: 1 },
  },
} as unknown as AudioState;

it('lists unit engine settings with device defaults and applies through the running session', async () => {
  vi.mocked(playbackState).mockResolvedValue(running);
  vi.mocked(nativeDefaults).mockResolvedValue({
    revision: 1,
    settings: { nam_size: 0, multi_core: false, parameters: { osEnabled: 0 } },
  } as unknown as NativeDefaults);
  vi.mocked(playbackCommand).mockResolvedValue({ ...running, revision: 5 });
  render(<EngineSettings connected />);
  const group = await screen.findByRole('group', {
    name: 'Prepared DSP settings',
  });
  expect(group).toHaveTextContent('Oversampling');
  // Block model size stays with the block in Rig, not here.
  expect(group).not.toHaveTextContent('NAM size');
  await waitFor(() => expect(group).toHaveTextContent('Device default: Off.'));
  fireEvent.click(screen.getByRole('button', { name: 'Oversampling · On' }));
  fireEvent.click(screen.getByRole('switch', { name: 'Oversampling' }));
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
  await waitFor(() =>
    expect(playbackCommand).toHaveBeenCalledWith(running, {
      kind: 'authoring',
      action: { kind: 'parameter', parameter: 'osEnabled', value: 0 },
    }),
  );
});

it('explains that a native rig must be running', async () => {
  vi.mocked(playbackState).mockResolvedValue({
    ...running,
    phase: 'stopped',
  } as AudioState);
  vi.mocked(nativeDefaults).mockRejectedValue(new Error('offline'));
  render(<EngineSettings connected />);
  expect(
    await screen.findByText(/Audio is stopped. Play a TONE3000 preset/),
  ).toBeInTheDocument();
});

it('recognises a mixed preset with TONE3000 blocks as the audio owner', async () => {
  vi.mocked(playbackState).mockResolvedValue({
    ...running,
    phase: 'stopped',
  } as AudioState);
  vi.mocked(nativeDefaults).mockRejectedValue(new Error('offline'));
  vi.mocked(rigAudioState).mockResolvedValue({
    phase: 'running',
    control: { authoring: [{ node: 'amp' }] },
  } as unknown as Awaited<ReturnType<typeof rigAudioState>>);
  render(<EngineSettings connected />);
  expect(
    await screen.findByText(/A mixed preset with TONE3000 blocks is playing/),
  ).toBeVisible();
});

it('shows which engine runs A2 captures, and Unknown when it is not reported', async () => {
  vi.mocked(playbackState).mockRejectedValue(new Error('stopped'));
  vi.mocked(nativeDefaults).mockRejectedValue(new Error('none'));
  render(<EngineSettings connected />);
  expect(await screen.findByText('Fast A2 engine')).toBeTruthy();
  expect(screen.getByText(/Built from TONE3000 v0\.0\.14/)).toBeTruthy();
  cleanup();
  vi.mocked(captureEngine).mockRejectedValue(new Error('unavailable'));
  render(<EngineSettings connected />);
  expect(await screen.findByText('Unknown')).toBeTruthy();
});
