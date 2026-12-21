// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

import { type Monitoring, monitoring, setProtect } from '../../api';
import { useMonitorFeed } from '../../monitorFeed';
import { setOutputMute } from './outputMute';
import { ProtectedIndicator, StageControls } from './StageControls';

// The device remembers what was set, so a fresh read agrees with it.
const device = vi.hoisted(() => ({ protect: false }));
vi.mock('../../api', () => ({
  protectState: vi.fn(async () => ({ on: device.protect })),
  setProtect: vi.fn(async (on: boolean) => {
    device.protect = on;
    return { on };
  }),
  monitoring: vi.fn(async () => ({
    sequence: 1,
    audio: { monitoring: { output_muted: false } },
  })),
}));
vi.mock('./outputMute', () => ({ setOutputMute: vi.fn(async () => {}) }));

afterEach(() => {
  cleanup();
  device.protect = false;
});

it('turns Protect on in one tap and asks before turning it off', async () => {
  const user = userEvent.setup();
  render(<StageControls connected />);
  const protect = await screen.findByRole('button', { name: /Protect/ });
  await waitFor(() => expect(protect).toBeEnabled());
  await user.click(protect);
  expect(setProtect).toHaveBeenLastCalledWith(true);
  await screen.findByRole('button', { name: /Protected/ });
  await user.click(screen.getByRole('button', { name: /Protected/ }));
  expect(
    screen.getByRole('heading', { name: 'Turn Protect off?' }),
  ).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Keep Protect on' }));
  expect(setProtect).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole('button', { name: /Protected/ }));
  await user.click(screen.getByRole('button', { name: 'Turn off' }));
  expect(setProtect).toHaveBeenLastCalledWith(false);
});

it('mutes the playing output and shows the confirmed state', async () => {
  const user = userEvent.setup();
  render(<StageControls connected />);
  const mute = await screen.findByRole('button', { name: 'Mute' });
  await waitFor(() => expect(mute).toBeEnabled());
  await user.click(mute);
  expect(setOutputMute).toHaveBeenCalledWith(true);
  expect(
    await screen.findByRole('button', { name: 'Muted', pressed: true }),
  ).toBeVisible();
});

it('shares monitoring with another surface and keeps unknown mute unavailable', async () => {
  vi.mocked(monitoring).mockResolvedValueOnce({
    sequence: 3,
    audio: { monitoring: {} },
  } as Monitoring);
  function OtherSurface() {
    useMonitorFeed(5000);
    return null;
  }
  vi.mocked(monitoring).mockClear();
  render(
    <>
      <StageControls connected />
      <OtherSurface />
    </>,
  );
  const mute = await screen.findByRole('button', { name: 'Mute' });
  await waitFor(() => expect(monitoring).toHaveBeenCalledTimes(1));
  expect(mute).toBeDisabled();
});

it('shows a lock in Focus only while Protect is on, and asks before turning it off', async () => {
  const user = userEvent.setup();
  device.protect = true;
  render(<ProtectedIndicator connected />);
  const lock = await screen.findByRole('button', {
    name: 'Protected · editing locked',
  });
  await waitFor(() => expect(lock).toBeEnabled());
  await user.click(lock);
  await user.click(screen.getByRole('button', { name: 'Turn off' }));
  expect(setProtect).toHaveBeenLastCalledWith(false);
  await waitFor(() =>
    expect(
      screen.queryByRole('button', { name: 'Protected · editing locked' }),
    ).not.toBeInTheDocument(),
  );
});

it('keeps a confirmed mute when an older reading still says unmuted', async () => {
  // Readings keep reporting the state from before the change.
  function FastFeed() {
    useMonitorFeed(200);
    return null;
  }
  const user = userEvent.setup();
  render(
    <>
      <StageControls connected />
      <FastFeed />
    </>,
  );
  const mute = await screen.findByRole('button', { name: 'Mute' });
  await waitFor(() => expect(mute).toBeEnabled());
  await user.click(mute);
  await screen.findByRole('button', { name: 'Muted', pressed: true });
  const before = vi.mocked(monitoring).mock.calls.length;
  await waitFor(() =>
    expect(vi.mocked(monitoring).mock.calls.length).toBeGreaterThan(before + 1),
  );
  expect(
    screen.getByRole('button', { name: 'Muted', pressed: true }),
  ).toBeVisible();
});
