// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { EdgeFigure } from './edge-lanes';

export type ProcessingReadings = {
  running: boolean;
  stream?: {
    period_frames: number;
    sample_rate: number;
    periods: number;
  } | null;
  instances?: {
    settings?: { target: string; value: number }[];
  }[];
  expected?: number;
};

function uniform(values: Set<string>) {
  if (values.has('Unknown')) return 'Unknown';
  return values.size > 1 ? 'Mixed' : [...values][0];
}

/** Use confirmed requests from the worker. A capture can quantise a request
 * to a smaller number of supported sizes. @see docs/performance.md */
export function processingFigures(
  { running, stream, instances = [], expected }: ProcessingReadings,
  open: () => void,
) {
  const figures: EdgeFigure[] = [];
  if (running && (instances.length || expected)) {
    const sizes = new Set<string>();
    const rates = new Set<string>();
    let full = 0,
      lite = 0,
      scaled = 0,
      unavailable = 0;
    for (const { settings } of instances) {
      const blocks =
        settings?.filter((item) => item.target.endsWith(':slimSize')) ?? [];
      if (!blocks.length) unavailable++;
      for (const { value } of blocks) {
        if (value === 0) {
          sizes.add('Lite');
          lite++;
        } else if (value === 1) {
          sizes.add('Full');
          full++;
        } else {
          sizes.add('Scaled');
          scaled++;
        }
      }
      const enabled = settings?.find((s) => s.target === 'osEnabled')?.value;
      const factor = settings?.find((s) => s.target === 'osFactor')?.value;
      rates.add(
        enabled === 0
          ? 'Off'
          : enabled !== 1
            ? 'Unknown'
            : factor === 0
              ? '2×'
              : factor === 0.5
                ? '4×'
                : factor === 1
                  ? '8×'
                  : 'Unknown',
      );
    }
    const missing = Math.max(0, (expected ?? 0) - instances.length);
    if (missing) {
      rates.add('Unknown');
      unavailable += missing;
    }
    // A capture without size details is named in the tip, not shown as Unknown.
    if (missing && sizes.size) sizes.add('Unknown');
    const rate = uniform(rates);
    const size = uniform(sizes);
    const summary = [size, rate].filter(Boolean);
    const parts = [
      full && full + ' Full',
      lite && lite + ' Lite',
      scaled && scaled + ' scaled',
      unavailable && unavailable + ' without size details',
    ].filter(Boolean);
    figures.push({
      label: 'Processing',
      value:
        size === 'Unknown' && rate === 'Unknown'
          ? 'Unknown'
          : summary.join(' · '),
      title:
        'Loaded NAM settings, including idle paths. Requested sizes may map to model-specific steps. ' +
        parts.join(', ') +
        '. Oversampling per instance: ' +
        [...rates].join(', ') +
        '.',
      onOpen: open,
    });
  }
  const valid =
    stream &&
    stream.sample_rate > 0 &&
    stream.period_frames > 0 &&
    stream.periods > 0;
  const ms = valid ? (1000 * stream.period_frames) / stream.sample_rate : 0;
  figures.push({
    label: 'Buffer',
    stays: true,
    value: !running
      ? 'Audio stopped'
      : valid
        ? stream.period_frames + ' · ' + ms.toFixed(2) + ' ms'
        : 'Unknown',
    title:
      running && valid
        ? stream.period_frames +
          ' frames at ' +
          stream.sample_rate / 1000 +
          ' kHz. One period takes ' +
          ms.toFixed(2) +
          ' ms. ' +
          stream.periods +
          ' periods hold ' +
          (ms * stream.periods).toFixed(2) +
          ' ms per direction. Round-trip latency also depends on the interface and rig.'
        : 'Open Audio settings to review the session buffer.',
    onOpen: open,
  });
  return figures;
}
