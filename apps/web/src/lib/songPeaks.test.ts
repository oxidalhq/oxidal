// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { afterEach, expect, it, vi } from 'vitest';

import { songPeaks } from '../api';
import { peakStore } from './songPeaks';

vi.mock('../api', () => ({ songPeaks: vi.fn() }));
afterEach(() => vi.clearAllMocks());

/** The device's answer for a click at exactly 100 s in silence. */
const click = (from: number, to: number, count: number) => ({
  from,
  to,
  peaks: Array.from({ length: count }, (_, i) => {
    const step = (to - from) / count;
    const at = 4_800_000;
    return at >= from + i * step && at < from + (i + 1) * step ? 255 : 0;
  }),
});

it('shows the whole song first, then finds a click to the millisecond', async () => {
  vi.mocked(songPeaks).mockImplementation(async (_, from, to, count) =>
    click(from, to, count),
  );
  const changed = vi.fn();
  const store = peakStore('song', 48000, 318, changed);
  expect(Math.max(...store.peaks(0, 318, 200))).toBe(0);
  await vi.waitFor(() => expect(changed).toHaveBeenCalled());
  await vi.waitFor(() => {
    const whole = store.peaks(0, 318, 200);
    expect(whole.indexOf(1)).toBe(Math.floor(100 / (318 / 200)));
  });
  // Coarse bars stand in until the fine ones arrive.
  expect(Math.max(...store.peaks(99.9, 100.1, 200))).toBe(1);
  await vi.waitFor(() => {
    const near = store.peaks(99.9, 100.1, 200);
    expect(near.filter(Boolean)).toHaveLength(1);
    expect(near.indexOf(1)).toBe(100);
  });
});

it('asks for each piece once, and again after a failure', async () => {
  vi.mocked(songPeaks).mockRejectedValueOnce(new Error('offline'));
  vi.mocked(songPeaks).mockImplementation(async (_, from, to, count) =>
    click(from, to, count),
  );
  const store = peakStore('song', 48000, 0.4, () => {});
  store.peaks(0, 0.4, 100);
  store.peaks(0, 0.4, 100);
  await vi.waitFor(() => expect(songPeaks).toHaveBeenCalledTimes(1));
  await new Promise((done) => setTimeout(done, 5));
  store.peaks(0, 0.4, 100);
  await vi.waitFor(() => expect(songPeaks).toHaveBeenCalledTimes(2));
});
