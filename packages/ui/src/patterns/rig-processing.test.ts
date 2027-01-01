// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it, vi } from 'vitest';

import { processingFigures } from './rig-processing';

const stream = { period_frames: 64, sample_rate: 48000, periods: 4 };
const instance = (size: number, factor = 0) => ({
  settings: [
    { target: 'block:drive:slimSize', value: size },
    { target: 'osEnabled', value: 1 },
    { target: 'osFactor', value: factor },
  ],
});
it('shows confirmed processing settings and period time, including mixed rigs', () => {
  const open = vi.fn();
  const readings = {
    running: true,
    stream,
    instances: [instance(0), instance(1)],
  };
  const figures = processingFigures(readings, open);
  expect(figures.map((f) => f.value)).toEqual(['Mixed · 2×', '64 · 1.33 ms']);
  expect(figures[0]?.title).toContain('1 Full, 1 Lite');
  expect(figures[1]?.title).toContain('5.33 ms per direction');
  figures.forEach((f) => f.onOpen?.());
  expect(open).toHaveBeenCalledTimes(2);
  expect(
    processingFigures(
      { ...readings, instances: [instance(1, 1), instance(1, 0.5)] },
      open,
    )[0]?.value,
  ).toBe('Full · Mixed');
});
it('names a capture without size details in the tip, not in the reading', () => {
  const plain = { settings: instance(0).settings.slice(1) };
  const [figure] = processingFigures(
    { running: true, stream, instances: [instance(1), plain], expected: 2 },
    vi.fn(),
  );
  expect(figure?.value).toBe('Full · 2×');
  expect(figure?.title).toContain('1 Full, 1 without size details');
});
it('distinguishes missing readings, effects only and stopped audio', () => {
  const readings = { running: true, stream };
  expect(
    processingFigures(
      { ...readings, expected: 2, instances: [instance(1)] },
      vi.fn(),
    )[0]?.value,
  ).toBe('Unknown');
  expect(processingFigures(readings, vi.fn()).map((f) => f.label)).toEqual([
    'Buffer',
  ]);
  expect(
    processingFigures(
      { ...readings, running: false, instances: [instance(0)] },
      vi.fn(),
    ).map((f) => f.value),
  ).toEqual(['Audio stopped']);
  expect(processingFigures({ running: true }, vi.fn())[0]?.value).toBe(
    'Unknown',
  );
});
