// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { MonitoringHistory } from './api';

type Row = MonitoringHistory['records'][number];
type Ref = NonNullable<Row['readings']['preset']>;
function group(name: string) {
  return {
    name,
    ms: 0,
    intervals: 0,
    xruns: null as number | null,
    clips: null as number | null,
    dsp: null as number | null,
    cpu: null as number | null,
    input: null as number | null,
    output: null as number | null,
  };
}
function max(a: number | null, b?: number | null) {
  return b == null ? a : a == null ? b : Math.max(a, b);
}
function fresh(r: Row) {
  return (
    !!r.audio_session &&
    r.readings.audio &&
    r.readings.audio_age_ms != null &&
    r.readings.audio_age_ms < 3000
  );
}
function delta(a?: number | null, b?: number | null) {
  return a != null && b != null && b >= a ? b - a : null;
}

/** Count only observed intervals within one recording session. @see docs/monitoring.md */
export function rigHealth(records: Row[], preset: Ref) {
  const session = records.at(-1)?.recorder_session;
  const matches = (r: Row) =>
    r.readings.preset?.kind === preset.kind &&
    r.readings.preset.id === preset.id;
  const scenes = new Map<string | null, ReturnType<typeof group>>();
  const events: {
    at: number;
    name: string;
    xruns: number | null;
    clips: number | null;
  }[] = [];
  const total = group('All scenes');
  let switches: number | null = null;
  let samples = 0;
  let last = 0;
  for (const [i, row] of records.entries()) {
    if (row.recorder_session !== session || !fresh(row)) continue;
    const s = row.readings,
      audio = s.audio!;
    const prev = records[i - 1];
    const old = prev?.readings.audio;
    const gap = prev ? row.elapsed_ms - prev.elapsed_ms : 0;
    const continuous =
      prev &&
      old &&
      fresh(prev) &&
      prev.recorder_session === session &&
      prev.audio_session === row.audio_session &&
      gap > 0 &&
      gap <= 15000 &&
      old.frames <= audio.frames;
    const changed =
      continuous &&
      (prev.readings.scene_id !== s.scene_id ||
        prev.readings.preset?.kind !== s.preset?.kind ||
        prev.readings.preset?.id !== s.preset?.id);
    const xruns = continuous ? delta(prev.readings.xruns, s.xruns) : null;
    if (changed && (matches(prev) || matches(row)) && xruns != null) {
      switches = (switches ?? 0) + xruns;
      if (xruns)
        events.push({
          at: row.recorded_at_ms,
          name: 'Across a switch',
          xruns,
          clips: null,
        });
    }
    if (!matches(row)) continue;
    samples++;
    last = row.recorded_at_ms;
    const key = s.scene_id ?? null;
    const scene = scenes.get(key) ?? group(s.scene_name || key || 'No scene');
    scenes.set(key, scene);
    const diffs =
      continuous && !changed
        ? audio.output.map((ch, j) => delta(old.output[j]?.clips, ch.clips))
        : [];
    const clips =
      diffs.length && diffs.every((d) => d != null)
        ? diffs.reduce<number>((n, d) => n + (d ?? 0), 0)
        : null;
    if (!changed && (xruns || clips))
      events.push({ at: last, name: scene.name, xruns, clips });
    for (const entry of [total, scene]) {
      entry.cpu = max(entry.cpu, s.host.cpu_percent);
      if (audio.deadline_us > 0)
        entry.dsp = max(
          entry.dsp,
          (100 * audio.process_us_p95) / audio.deadline_us,
        );
      for (const side of ['input', 'output'] as const)
        for (const ch of audio[side])
          entry[side] = max(entry[side], ch.peak_dbfs);
      if (!continuous || changed) continue;
      entry.ms += gap;
      entry.intervals++;
      if (xruns != null) entry.xruns = (entry.xruns ?? 0) + xruns;
      if (clips != null) entry.clips = (entry.clips ?? 0) + clips;
    }
  }
  return {
    total,
    scenes: [...scenes.values()],
    samples,
    last,
    switches,
    events: events.reverse(),
  };
}
