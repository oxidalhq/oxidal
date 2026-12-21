// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { compareRig } from '../../api';
import { MatchedComparison } from './MatchedComparison';
vi.mock('../../api', () => ({ compareRig: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
it('keeps both sides aligned and closes the browser player on navigation', async () => {
  const data = new ArrayBuffer(4 + 8 * 96);
  const bytes = new DataView(data);
  bytes.setUint32(0, 48000, true);
  [100, 200, 300, 400].forEach((x, i) => bytes.setInt16(4 + 2 * i, x, true));
  vi.mocked(compareRig).mockResolvedValue(data);
  const start = vi.fn(),
    close = vi.fn(),
    gain = vi.fn();
  const channels: Float32Array[] = [];
  vi.stubGlobal(
    'AudioContext',
    class {
      currentTime = 2;
      close = close;
      resume = () => Promise.resolve();
      createBuffer() {
        return {
          getChannelData() {
            const values = new Float32Array(96);
            channels.push(values);
            return values;
          },
        };
      }
      createBufferSource() {
        return { start, connect: (node: unknown) => node };
      }
      createGain() {
        return { gain: { setTargetAtTime: gain }, connect: vi.fn() };
      }
    },
  );
  const cursor = {
    session: 'worker',
    source_revision: 'version',
    revision: 12,
  };
  const { unmount } = render(
    <MatchedComparison cursor={cursor} disabled={false} />,
  );
  fireEvent.click(screen.getByText('Prepare matched A/B'));
  fireEvent.click(await screen.findByText('A · Saved'));
  expect(compareRig).toHaveBeenCalledWith(cursor, expect.any(AbortSignal));
  expect(channels.map((c) => c[0]! * 32768)).toEqual([100, 200, 300, 400]);
  expect(start.mock.calls).toEqual([[2.04], [2.04]]);
  fireEvent.click(screen.getByText('B · Edited'));
  expect(start).toHaveBeenCalledTimes(2);
  expect(gain.mock.calls.map((c) => c[0])).toEqual([0, 1]);
  unmount();
  expect(close).toHaveBeenCalledOnce();
});
