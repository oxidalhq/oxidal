// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useState } from 'react';

import { useNotice } from '@oxidal/design-system/notices';
import type {
  ResourceReadings,
  ResourceState,
} from '@oxidal/design-system/widgets/resource-strip';

import { dspTime, outputMode, rigReadings } from './features/rig/rigReadings';
import { useMonitorFeed } from './monitorFeed';
import { processingHeadroom } from './processingHeadroom';
import { recentTrouble } from './recentTrouble';

/** Confirmed monitor readings shared by the shell and device pages.
 * @see docs/monitoring.md
 */
export function useResourceStatus(
  displayMode: string,
  connected: boolean,
  onAudioSetup?: () => void,
) {
  const feed = useMonitorFeed(displayMode === 'epaper' ? 5000 : 1000);
  const [connectedOnce, setConnectedOnce] = useState(connected);
  if (connected && !connectedOnce) setConnectedOnce(true);
  const state = feed.snapshot;
  const disconnected = feed.disconnected;
  const running =
    state?.audio_phase === 'running' ||
    state?.graph_phase === 'running' ||
    state?.rig_phase === 'running';
  const starting = [
    state?.audio_phase,
    state?.graph_phase,
    state?.rig_phase,
  ].includes('starting');
  const stopping = [
    state?.audio_phase,
    state?.graph_phase,
    state?.rig_phase,
  ].includes('stopping');
  const failed =
    !running &&
    !starting &&
    !stopping &&
    (state?.audio_phase === 'failed' ||
      state?.graph_phase === 'failed' ||
      state?.rig_phase === 'failed');
  const fresh =
    !disconnected &&
    running &&
    state?.audio &&
    state.audio_age_ms != null &&
    state.audio_age_ms < 3000;
  const audio = fresh ? state.audio : null;
  const [lately, setLately] = useState<ReturnType<typeof recentTrouble>>(null);
  const [window, setWindow] = useState<ReturnType<typeof rigReadings> | null>(
    null,
  );
  const readings = state
    ? rigReadings(window, state, !!audio && connected)
    : null;
  if (
    readings?.sequence !== window?.sequence ||
    readings?.key !== window?.key ||
    readings?.silent !== window?.silent
  )
    setWindow(readings);
  const { p95: load, peak } = processingHeadroom(audio);
  const clips = audio
    ? [...audio.input, ...audio.output].reduce(
        (sum, channel) => sum + channel.clips,
        0,
      )
    : null;
  const trouble = recentTrouble(
    lately,
    audio && lately?.frames !== audio.frames
      ? {
          frames: audio.frames,
          sampleRate: state?.stream?.input.sample_rate ?? 48_000,
          peak: audio.process_us_max / audio.deadline_us,
          late: audio.deadline_misses ?? 0,
          xruns: state?.xruns ?? 0,
          clips: clips ?? 0,
        }
      : null,
  );
  if (trouble !== lately) setLately(trouble);
  const peak_ = (v: number | undefined) =>
    v !== undefined && Number.isFinite(v) ? v : null;
  // Peak level of each channel, shown in the display bar; only while the meters are fresh.
  const levels = audio
    ? {
        input: [
          peak_(audio.input[0]?.peak_dbfs),
          peak_(audio.input[1]?.peak_dbfs),
        ] as [number | null, number | null],
        output: [
          peak_(audio.output[0]?.peak_dbfs),
          peak_(audio.output[1]?.peak_dbfs),
        ] as [number | null, number | null],
      }
    : null;
  const tempo =
    !disconnected && running && state?.tempo?.bpm != null
      ? {
          bpm: state.tempo.bpm,
          source: String(state.tempo.source),
          tapNote: state.tempo.tap_note,
        }
      : null;
  const host = disconnected ? null : state?.host;
  const used = host?.memory_used_bytes;
  const total = host?.memory_total_bytes;
  const status = disconnected
    ? 'Disconnected'
    : !state
      ? 'Connecting'
      : running
        ? fresh
          ? 'Audio running'
          : state.audio
            ? 'Audio stale'
            : 'Awaiting meters'
        : starting
          ? 'Audio starting'
          : stopping
            ? 'Audio stopping'
            : failed
              ? 'Audio failed'
              : [state.audio_phase, state.graph_phase, state.rig_phase].every(
                    (phase) => phase === 'unavailable',
                  )
                ? 'Audio unavailable'
                : 'Audio stopped';
  // Stopped, starting or waiting for meters is already shown by the dashes;
  // only a problem posts a notice.
  useNotice(
    'connection',
    (!connected && connectedOnce) || disconnected
      ? { tone: 'warning', text: 'Connection lost · reconnecting' }
      : null,
  );
  useNotice(
    'audio',
    connected && !disconnected && failed
      ? {
          tone: 'error',
          text: 'Audio stopped unexpectedly',
          action: onAudioSetup
            ? { label: 'Audio setup', run: onAudioSetup }
            : undefined,
        }
      : connected && !disconnected && status === 'Audio stale'
        ? { tone: 'warning', text: 'Audio meters are stale' }
        : null,
  );
  return {
    connected: connected && state !== null && !disconnected,
    label: status,
    timing: dspTime(audio),
    outputMode: outputMode(state, !!audio && connected),
    presetXruns:
      audio && state?.xruns != null && readings?.baseline != null
        ? Math.max(0, state.xruns - readings.baseline)
        : null,
    silentOutput: !!readings && readings.silent >= 3,
    rigLevel: audio ? state?.rig_level : null,
    levelScene: audio ? state?.scene_id : null,
    sceneName: audio ? state?.scene_name : null,
    offset: audio ? (state?.stream?.levels?.boost_db ?? 0) : null,
    stream: state?.stream?.input,
    frames: state?.stream?.input.period_frames,
    levels,
    tempo,
    preset: connected && !disconnected && running ? state?.preset : null,
    running: connected && !disconnected && running,
    state: (!connected || disconnected
      ? 'disconnected'
      : !running
        ? 'stopped'
        : !fresh
          ? 'stale'
          : 'live') as ResourceState,
    readings: {
      dsp:
        load != null && peak != null
          ? { p95: load / 100, peak: peak / 100 }
          : null,
      cpu: host?.cpu_percent,
      ram:
        used != null && total != null && total > 0
          ? { used: used / 1048576, total: total / 1048576 }
          : null,
      temperature: host?.temperature_c,
      xruns: fresh ? state?.xruns : null,
      clips,
      recent: trouble?.recent,
    } satisfies ResourceReadings,
  };
}
