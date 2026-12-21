// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { MonitoringHistory } from './api';
type Sample = MonitoringHistory['records'][number];
export function recordedCoreIds(records: Sample[]) {
  return [
    ...new Set(
      records.flatMap(({ readings }) =>
        (readings.host.cpu_cores ?? []).map(({ core }) => core),
      ),
    ),
  ].sort((a, b) => a - b);
}
function audioCpu(sample: Sample['readings']) {
  return sample.audio_age_ms != null && sample.audio_age_ms < 3000
    ? (sample.audio?.audio_cpu ?? null)
    : null;
}
export function historyPoints(records: Sample[]) {
  return records.map((record, index) => {
    const sample = record.readings;
    const previous = records[index - 1];
    const boundary =
      !!previous &&
      (previous.recorder_session !== record.recorder_session ||
        previous.audio_session !== record.audio_session ||
        previous.readings.preset?.id !== sample.preset?.id ||
        previous.readings.scene_id !== sample.scene_id ||
        (sample.audio?.frames ?? 0) < (previous.readings.audio?.frames ?? 0) ||
        record.elapsed_ms <= previous.elapsed_ms ||
        record.elapsed_ms - previous.elapsed_ms > 15000);
    const valid =
      sample.audio && sample.audio_age_ms != null && sample.audio_age_ms < 3000;
    const oldXruns = previous?.readings.xruns;
    return {
      time: new Date(record.recorded_at_ms).toLocaleTimeString(),
      ...Object.fromEntries(
        (sample.host.cpu_cores ?? []).map(({ core, percent }) => [
          `core_${core}`,
          boundary ? null : (percent ?? null),
        ]),
      ),
      audioCpu: boundary ? null : audioCpu(sample),
      cpu: boundary ? null : sample.host.cpu_percent,
      dsp:
        !boundary && valid && sample.audio!.deadline_us > 0
          ? (100 * sample.audio!.process_us_p95) / sample.audio!.deadline_us
          : null,
      memory:
        boundary ||
        !sample.host.memory_total_bytes ||
        sample.host.memory_used_bytes == null
          ? null
          : (100 * sample.host.memory_used_bytes) /
            sample.host.memory_total_bytes,
      temperature: boundary ? null : sample.host.temperature_c,
      xruns:
        !boundary &&
        valid &&
        previous &&
        previous.readings.audio_age_ms != null &&
        previous.readings.audio_age_ms < 3000 &&
        oldXruns != null &&
        sample.xruns != null &&
        sample.xruns >= oldXruns
          ? sample.xruns - oldXruns
          : null,
    };
  });
}
/** Snapshot export, explicit units and blanks for unavailable readings. */
export function historyCsv(records: Sample[]) {
  const cell = (value: unknown) => {
    if (value == null) return '';
    let text = String(value);
    if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text))
      text = `'${text}`;
    return `"${text.replaceAll('"', '""')}"`;
  };
  const cores = recordedCoreIds(records);
  const columns = [
    'recorded_at_utc',
    'recorder_session',
    'audio_session',
    'elapsed_ms',
    'source',
    'cpu_percent',
    'memory_used_bytes',
    'memory_total_bytes',
    'temperature_c',
    'audio_age_ms',
    'deadline_us',
    'process_us_p95',
    'process_us_max',
    'xruns_total',
    'output_left_peak_dbfs',
    'output_right_peak_dbfs',
    'output_left_clips_total',
    'output_right_clips_total',
    'preset_kind',
    'preset_id',
    'scene_id',
    'scene_name',
    'control_revision',
    'sample_rate_hz',
    'period_frames',
    'periods',
    'frames_total',
    'process_us_p50',
    'process_us_peak',
    'dsp_p95_percent',
    'limited_frames_total',
    'deadline_misses_total',
    'invalid_samples_total',
    'input_trim_db',
    'master_db',
    'tone_offset_db',
    'mono',
    'muted',
    'backing_underruns_total',
    'input_left_peak_dbfs',
    'input_left_rms_dbfs',
    'input_left_clips_total',
    'output_left_rms_dbfs',
    'input_right_peak_dbfs',
    'input_right_rms_dbfs',
    'input_right_clips_total',
    'output_right_rms_dbfs',
    'audio_cpu',
    ...cores.map((core) => `cpu_${core}_percent`),
  ];
  return (
    [
      columns.join(','),
      ...records.map((r) => {
        const s = r.readings,
          a = s.audio;
        return [
          new Date(r.recorded_at_ms).toISOString(),
          r.recorder_session,
          r.audio_session,
          r.elapsed_ms,
          s.source,
          s.host.cpu_percent,
          s.host.memory_used_bytes,
          s.host.memory_total_bytes,
          s.host.temperature_c,
          s.audio_age_ms,
          a?.deadline_us,
          a?.process_us_p95,
          a?.process_us_max,
          s.xruns,
          a?.output[0].peak_dbfs,
          a?.output[1].peak_dbfs,
          a?.output[0].clips,
          a?.output[1].clips,
          s.preset?.kind,
          s.preset?.id,
          s.scene_id,
          s.scene_name,
          s.control_revision,
          s.stream?.input.sample_rate,
          s.stream?.input.period_frames,
          s.stream?.input.periods,
          a?.frames,
          a?.process_us_p50,
          a?.process_us_peak,
          a && a.deadline_us > 0
            ? (100 * a.process_us_p95) / a.deadline_us
            : null,
          a?.limited_frames,
          a?.deadline_misses,
          a?.invalid_samples,
          a?.monitoring?.levels?.input_trim_db,
          a?.monitoring?.levels?.output_level_db,
          a?.monitoring?.levels?.boost_db,
          a?.monitoring?.levels?.mono,
          a?.monitoring?.output_muted,
          a?.monitoring?.backing?.underruns,
          a?.input[0].peak_dbfs,
          a?.input[0].rms_dbfs,
          a?.input[0].clips,
          a?.output[0].rms_dbfs,
          a?.input[1].peak_dbfs,
          a?.input[1].rms_dbfs,
          a?.input[1].clips,
          a?.output[1].rms_dbfs,
          audioCpu(s),
          ...cores.map(
            (core) => s.host.cpu_cores?.find((c) => c.core === core)?.percent,
          ),
        ]
          .map(cell)
          .join(',');
      }),
    ].join('\r\n') + '\r\n'
  );
}
