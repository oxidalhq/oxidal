// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import type { StartAudio } from '../../api';
import { PresetBuffer, ReviewBuffer } from './PresetBuffer';
afterEach(cleanup);
it('offers a draft for both channels without restarting playback', () => {
  const change = vi.fn();
  const stream = {
    input: { period_frames: 96, periods: 3 },
    output: { period_frames: 96, periods: 3 },
  } as StartAudio['stream'];
  render(
    <>
      <ReviewBuffer
        name="Atlas"
        close={() => {}}
        advice={{
          frames: 96,
          count: 10,
          piGuide: 4,
          tryLite: false,
          suggestedFrames: 256,
        }}
      />
      <PresetBuffer stream={stream} onChange={change} />
    </>,
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Review 256 samples in Audio' }),
  );
  expect(change).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Use 256 samples' }));
  expect(change).toHaveBeenCalledWith({
    input: { period_frames: 256, periods: 3 },
    output: { period_frames: 256, periods: 3 },
  });
  expect(stream.input.period_frames).toBe(96);
});
