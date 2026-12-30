// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { afterEach, expect, it, vi } from 'vitest';

import { calibration } from '../../api';
import { matchBankLevels } from './bankCalibration';

vi.mock('../../api', () => ({ calibration: vi.fn() }));
afterEach(() => {
  vi.resetAllMocks();
  vi.useRealTimers();
});

const progress = { running: false, done: 1, total: 1, measured: 1 };
const entries = [
  {
    key: 'clean',
    name: 'Glass',
    lufs: -24,
    offset_db: 0,
    verified_rig: { revision: 'r', opening: true },
  },
];
const match = (signal = new AbortController().signal, status = vi.fn()) =>
  matchBankLevels(
    [{ id: 'rig', revision: 'r', pinned: false }],
    () => 'Glass',
    status,
    signal,
  );

it('polls only while running and waits for a verified result', async () => {
  vi.useFakeTimers();
  const status = vi.fn();
  vi.mocked(calibration)
    .mockResolvedValueOnce({
      progress: { ...progress, running: true, done: 0, current: 'Glass' },
      entries: [],
    })
    .mockResolvedValueOnce({ progress, entries });
  const run = match(undefined, status);
  await vi.advanceTimersByTimeAsync(1999);
  expect(calibration).toHaveBeenCalledOnce();
  expect(status).toHaveBeenLastCalledWith(expect.stringContaining('Glass'));
  await vi.advanceTimersByTimeAsync(1);
  await run;
  expect(calibration).toHaveBeenCalledTimes(2);
  expect(calibration).toHaveBeenLastCalledWith(
    undefined,
    expect.any(AbortSignal),
  );
});
it.each([4, 5])(
  'allows short connection drops while measuring: %i',
  async (n) => {
    vi.useFakeTimers();
    vi.mocked(calibration).mockResolvedValueOnce({
      progress: { ...progress, running: true, done: 0 },
      entries: [],
    });
    for (let i = 0; i < n; i++)
      vi.mocked(calibration).mockRejectedValueOnce(new Error('No connection'));
    vi.mocked(calibration).mockResolvedValueOnce({ progress, entries });
    const run = match().then(
      () => 'checked',
      (cause: Error) => cause.message,
    );
    await vi.advanceTimersByTimeAsync(2000 * (n + 1));
    expect(await run).toBe(n < 5 ? 'checked' : 'No connection');
  },
);
it('stops measuring and returns when the player loads without it', async () => {
  vi.useFakeTimers();
  const running = (done: number) =>
    ({
      progress: { ...progress, running: true, done, total: 119 },
      entries: [],
    }) as never;
  const status = vi.fn();
  const skip = new AbortController();
  vi.mocked(calibration)
    .mockResolvedValueOnce(running(3))
    // The device answers the stop before its last render has ended.
    .mockResolvedValueOnce(running(3))
    .mockResolvedValueOnce({
      progress: { ...progress, total: 119, done: 3, error: 'Cancelled' },
      entries: [],
    });
  const run = matchBankLevels(
    [{ id: 'rig', revision: 'r', pinned: false }],
    () => 'Glass',
    status,
    new AbortController().signal,
    skip.signal,
  );
  await vi.advanceTimersByTimeAsync(100);
  expect(status).toHaveBeenLastCalledWith(
    'Evening out bank levels · 3 of 119 scenes',
  );
  skip.abort();
  await vi.advanceTimersByTimeAsync(0);
  expect(calibration).toHaveBeenLastCalledWith(
    'cancel',
    expect.any(AbortSignal),
  );
  expect(status).toHaveBeenLastCalledWith(
    expect.stringContaining('Stopping the level check'),
  );
  await vi.advanceTimersByTimeAsync(500);
  await run;
  expect(calibration).toHaveBeenCalledTimes(3);
});
it('rejects a reading for another scene when the opening sound is missing', async () => {
  vi.mocked(calibration).mockResolvedValueOnce({
    progress,
    entries: [
      {
        ...entries[0]!,
        verified_rig: { revision: 'r', scene: 'clean', opening: false },
      },
    ],
  });
  await expect(match()).rejects.toThrow(/Glass/);
  expect(calibration).toHaveBeenCalledOnce();
});

it('stops checking when the user leaves the screen', async () => {
  vi.useFakeTimers();
  const controller = new AbortController();
  vi.mocked(calibration).mockResolvedValueOnce({
    progress: { ...progress, running: true },
    entries,
  });
  const result = expect(match(controller.signal)).rejects.toMatchObject({
    name: 'AbortError',
  });
  controller.abort();
  await vi.advanceTimersByTimeAsync(2000);
  await result;
  expect(calibration).toHaveBeenCalledOnce();
});
it('rejects unavailable, cancelled, incomplete and silent readings', async () => {
  vi.mocked(calibration)
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce({
      progress: { ...progress, error: 'Cancelled' },
      entries,
    })
    .mockResolvedValueOnce({ progress: { ...progress, done: 0 }, entries })
    .mockResolvedValueOnce({
      progress,
      entries: [{ ...entries[0]!, lufs: -96 }],
    });
  await expect(match()).rejects.toThrow(/unavailable/);
  await expect(match()).rejects.toThrow(/Cancelled/);
  await expect(match()).rejects.toThrow(/before all scenes/);
  await expect(match()).rejects.toThrow(/Glass/);
});
