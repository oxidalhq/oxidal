// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Monitoring } from '../../api';

type Window = {
  key: string;
  sequence: number;
  baseline: number | null;
  last: number | null;
  silent: number;
  frames: number;
};
export function rigReadings(
  previous: Window | null,
  sample: Monitoring,
  fresh: boolean,
): Window {
  const key = JSON.stringify([
    sample.owner_session,
    sample.source,
    sample.preset?.kind,
    sample.preset?.id,
  ]);
  const audio = fresh ? sample.audio : null;
  const frames = audio?.frames ?? 0;
  const xruns = audio ? (sample.xruns ?? null) : null;
  const same = previous?.key === key;
  const reset =
    same &&
    !!audio &&
    (frames < previous.frames ||
      (xruns != null && previous.last != null && xruns < previous.last));
  const silent =
    audio &&
    audio.frames > 0 &&
    audio.input.some((c) => c.peak_dbfs > -48) &&
    audio.output.every((c) => c.peak_dbfs <= -80);
  return {
    key,
    sequence: sample.sequence,
    baseline: reset ? 0 : same ? (previous.baseline ?? xruns) : xruns,
    last: xruns ?? (same ? previous.last : null),
    frames: audio ? frames : same ? previous.frames : 0,
    silent: silent
      ? same && !reset
        ? previous.silent + (sample.sequence === previous.sequence ? 0 : 1)
        : 1
      : 0,
  };
}

export type OutputMode = 'Mono' | 'Summed mono' | 'Stereo' | 'Unknown';

/** The output map is applied after the master sum, even when the meters are silent. */
export function outputMode(
  sample: Monitoring | null,
  fresh: boolean,
): OutputMode {
  const map = sample?.stream?.output_map;
  if (!fresh || !map) return 'Unknown';
  if (map[0] === map[1]) return 'Mono';
  const mono = sample?.audio?.monitoring?.levels?.mono;
  return mono == null ? 'Unknown' : mono ? 'Summed mono' : 'Stereo';
}

export function dspTime(audio: Monitoring['audio']) {
  if (!audio || audio.deadline_us <= 0) return null;
  return {
    text: `${(audio.process_us_p95 / 1000).toFixed(2)} / ${(audio.deadline_us / 1000).toFixed(2)} ms`,
    over: audio.process_us_p95 > audio.deadline_us,
  };
}
