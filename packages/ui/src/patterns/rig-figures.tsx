// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  bankAlert,
  type BankProgress,
  bankSummary,
} from '../lib/bank-progress';
import type { EdgeFigure } from './edge-lanes';
const minus = (text: string) => text.replace('-', '−');
/** @see docs/interface.md */
export const rigLevel = (db: number) => minus(`${Number(db.toFixed(1))} dBFS`);
const SIGNAL_DB = -50;
/** @see docs/interface.md */
export function rigFigures(
  input: number | null,
  output: number | null,
  resource: {
    readings: {
      dsp?: { p95: number; peak: number } | null;
      cpu?: number | null;
      temperature?: number | null;
      ram?: { used: number; total: number } | null;
      clips?: number | null;
      xruns?: number | null;
    };
    sceneName?: string | null;
    autoScene?: { value: string; title: string };
    /** Zero means the rig has no scenes. Omit while its scene list is unknown. */
    activeScene?:
      | 0
      | {
          position: number;
          total: number;
          name: string;
          open?: () => void;
        };
    offset?: number | null;
    timing?: { text: string; over: boolean } | null;
    presetXruns?: number | null;
    mode?: Pick<EdgeFigure, 'value' | 'details'>;
    silentOutput?: boolean;
    muted?: boolean;
  },
) {
  const { readings } = resource;
  const inputLive = input != null && input > SIGNAL_DB;
  const outputLive = output != null && output > SIGNAL_DB;
  const signalLive = inputLive || outputLive;
  const left: EdgeFigure[] = [];
  if (input != null)
    left.push({
      label: 'Input',
      value: rigLevel(input),
      active: inputLive,
      light: inputLive ? 'on' : 'off',
      attention: input > -3,
    });

  const right: EdgeFigure[] = [];
  if (output != null)
    right.push({
      label: 'Output',
      value: resource.muted
        ? 'Muted'
        : resource.silentOutput
          ? 'Silent'
          : rigLevel(output),
      title: resource.silentOutput
        ? 'Guitar input detected with no audible output. Check mute, the gate and path levels.'
        : undefined,
      active: outputLive,
      light: outputLive ? 'on' : 'off',
      attention: resource.muted || output > -3 || resource.silentOutput,
    });
  if (resource.mode)
    right.push({
      label: 'Output mode',
      ...resource.mode,
      title:
        resource.mode.value === 'Mono'
          ? 'Left and right share one output channel. Choose two different outputs in Audio settings for stereo.'
          : resource.mode.value === 'Unknown'
            ? 'Waiting for live output routing.'
            : 'Mono sums left and right to both outputs. Stereo keeps them separate. This setting applies to all presets.',
    });
  const scene = resource.activeScene;
  if (scene === 0) {
    right.push({
      label: 'Scenes',
      value: '0',
      title: 'This rig has no scenes.',
    });
  } else if (scene && scene.position > 0 && scene.position <= scene.total) {
    const prefix = `${scene.position} of ${scene.total} – `;
    const name = Array.from(scene.name);
    const limit = Math.max(4, 20 - prefix.length);
    right.push({
      label: 'Scenes',
      value:
        prefix +
        (name.length > limit
          ? name.slice(0, limit - 1).join('') + '…'
          : scene.name),
      title:
        `Playing scene ${scene.position} of ${scene.total} · ${scene.name}` +
        (scene.open ? '. Open Scenes.' : ''),
      active: true,
      onOpen: scene.open,
    });
  }
  if (resource.autoScene)
    right.push({ label: 'Auto Scene', ...resource.autoScene, active: true });
  if (resource.sceneName && resource.offset != null)
    right.push({
      label: 'Scene trim',
      value: minus(
        `${resource.offset > 0 ? '+' : ''}${resource.offset.toFixed(1)} dB`,
      ),
      title: resource.sceneName + ' · Even out and manual boosts',
      active: signalLive,
    });
  if (readings.dsp)
    left.push({
      label: 'DSP',
      title: resource.timing
        ? 'Processing time (p95) / buffer deadline · ' + resource.timing.text
        : undefined,
      value: `${Math.round(readings.dsp.p95 * 100)}%`,
      active: signalLive,
      attention: readings.dsp.peak > 0.9 || resource.timing?.over,
    });
  if (readings.cpu != null)
    left.push({
      label: 'CPU',
      value: `${Math.round(readings.cpu)}%`,
      active: signalLive,
      attention: readings.cpu > 85,
    });

  if (readings.temperature != null)
    left.push({
      label: 'Temp',
      value: Math.round(readings.temperature) + ' °C',
      attention: readings.temperature >= 75,
    });
  if (readings.ram && readings.ram.total > 0) {
    const fraction = readings.ram.used / readings.ram.total;
    left.push({
      label: 'RAM',
      value: Math.round(fraction * 100) + '%',
      attention: fraction > 0.9,
    });
  }
  if (readings.clips != null)
    right.push({
      label: 'Clips',
      value: String(readings.clips),
      attention: readings.clips > 0,
    });
  if (readings.xruns != null)
    right.push({
      label: 'Xruns',
      value:
        resource.presetXruns == null
          ? String(readings.xruns)
          : '+' + resource.presetXruns,
      title:
        'Since first observing this preset · ' +
        readings.xruns +
        ' total for this worker',
      attention: (resource.presetXruns ?? readings.xruns) > 0,
    });

  return { left, right };
}

/** Each side reads from level, to music, to health. */
const ORDER = {
  left: {
    music: ['Rig', 'Source', 'Gapless Bank', 'MIDI'],
    health: ['CPU', 'Temp', 'RAM'],
  },
  right: {
    music: ['Output mode', 'Scenes', 'Auto Scene', 'Scene trim', 'Rig level'],
    health: ['DSP', 'Buffer', 'Processing', 'Clips', 'Xruns'],
  },
};

/**
 * Puts every reading in its place: what goes in and the device on the left,
 * what comes out and the audio engine on the right. A reading without a place,
 * such as the metronome, joins the music on the side it came from.
 * @see docs/interface.md
 */
export function arrangeFigures(sides: {
  left: EdgeFigure[];
  right: EdgeFigure[];
}): { left: EdgeFigure[]; right: EdgeFigure[] } {
  const all = [...sides.left, ...sides.right];
  const placed = new Set([
    ...Object.values(ORDER.left).flat(),
    ...Object.values(ORDER.right).flat(),
    'Input',
    'Output',
  ]);
  const pick = (labels: string[]) =>
    labels.flatMap((label) => all.filter((f) => f.label === label));
  const arrange = (side: 'left' | 'right', level: string) => [
    ...pick([level, ...ORDER[side].music]),
    ...sides[side].filter((f) => !placed.has(f.label)),
    ...pick(ORDER[side].health),
  ];
  return { left: arrange('left', 'Input'), right: arrange('right', 'Output') };
}

/** The bank order belongs to the Library. Only the worker can confirm standby rigs. */
export function rigContextFigures({
  source,
  native,
  lv2,
  bank,
  revision,
  prepared,
  loading,
}: {
  source?: 'Mine' | 'Oxidal' | 'TONE3000';
  native?: boolean;
  lv2?: boolean;
  bank?: readonly string[];
  revision?: string;
  prepared?: readonly { revision: string; error?: string | null }[];
  /** Leave out on a device that does not report it. */
  loading?: BankProgress;
}): EdgeFigure[] {
  const figures: EdgeFigure[] = [];
  const alert = bankAlert(loading);
  if (alert && loading) {
    figures.push({
      label: 'Gapless Bank',
      value: alert.value,
      mark: alert.mark,
      attention: alert.mark === 'warning',
      active: true,
      // Both are worth seeing while there is no sound yet.
      stays: true,
      title: bankSummary(loading),
    });
  } else if (bank) {
    const index = revision ? bank.indexOf(revision) : -1;
    const ready = new Set(
      prepared?.filter((p) => !p.error).map((p) => p.revision),
    );
    const count = bank.filter((id) => id !== revision && ready.has(id)).length;
    const position =
      index >= 0
        ? `${index + 1} of ${bank.length}`
        : `Outside · ${bank.length}`;
    figures.push({
      label: 'Gapless Bank',
      value: bank.length ? position : 'Empty',
      title: !bank.length
        ? 'Add presets in Library › Gapless Bank.'
        : (index >= 0
            ? `Playing slot ${index + 1} of ${bank.length}.`
            : `This rig is outside the bank of ${bank.length} presets.`) +
          ` ${count} ready to switch. The playing rig is counted separately.`,
    });
  }
  if (source) {
    const type = native && lv2 ? 'Hybrid' : native ? 'T3K' : lv2 ? 'LV2' : '';
    figures.push({
      label: 'Source',
      value:
        source === 'TONE3000' && type === 'T3K'
          ? source
          : [source, type].filter(Boolean).join(' · '),
      title:
        (source === 'Mine'
          ? 'Your own rig or working copy.'
          : source === 'Oxidal'
            ? 'Oxidal factory preset.'
            : 'TONE3000 preset.') +
        (type === 'Hybrid'
          ? ' Hybrid combines TONE3000 and LV2 blocks.'
          : native
            ? ' TONE3000 blocks only.'
            : lv2
              ? ' LV2 effects only.'
              : ''),
    });
  }
  return figures;
}

/** Compare the corrected reference phrase before manual boost or master volume.
 * @see docs/audio.md#even-out
 */
export function matchFigure({
  reading,
  target = -25,
  factory,
  modified,
  pending,
  unavailable,
}: {
  reading?: { lufs: number; offset_db: number };
  target?: number;
  factory?: boolean;
  modified?: boolean;
  pending?: boolean;
  unavailable?: boolean;
}): EdgeFigure {
  const level = (
    value: string,
    title: string,
    attention = false,
  ): EdgeFigure => ({
    label: 'Rig level',
    value,
    title,
    attention,
    active: true,
  });
  if (modified)
    return level(
      'Modified',
      'Live edits can change loudness. A saved reading may no longer describe this sound.',
    );
  if (pending)
    return level(
      'Pending',
      'The saved sound is queued or being measured. Playing takes priority.',
    );
  if (unavailable)
    return level(
      'Unavailable',
      'The device could not provide a current level reading.',
    );
  if (!reading)
    return level(
      'Unmeasured',
      'No verified loudness reading for this saved sound and output mode.',
    );
  const db = reading.lufs + reading.offset_db - target;
  const reference = minus(String(target)) + ' LUFS';
  if (!Number.isFinite(db) || reading.lufs <= -70)
    return level(
      'Review',
      'The reference phrase produced too little signal. Check the signal path.',
      true,
    );
  if (target - reading.lufs > 12 && db < -1)
    return level(
      'Review',
      'This sound is ' +
        Math.abs(db).toFixed(1) +
        ' dB below target. Even out limits boosts to 12 dB. Check the gate, linked models and signal path.',
      true,
    );
  if (Math.abs(db) > 1)
    return level(
      (db > 0 ? '↑ +' : '↓ −') + Math.abs(db).toFixed(1) + ' dB',
      'This sound is ' +
        Math.abs(db).toFixed(1) +
        ' dB ' +
        (db > 0 ? 'above' : 'below') +
        ' the ' +
        reference +
        ' target before manual boosts. Switching may change the volume.',
      true,
    );
  return factory
    ? level(
        'Reference',
        'This factory sound is within 1 dB of the ' +
          reference +
          ' target before manual boosts.',
      )
    : level(
        'Matched',
        'This sound is within 1 dB of the ' +
          reference +
          ' target before manual boosts.',
      );
}
