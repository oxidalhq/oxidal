// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

/**
 * Plain-language help for native engine settings and device-default display.
 * These seven settings are unit/session scope on native rigs (kept across presets,
 * not saved in them); hybrid nodes carry them per rig.
 * @see docs/native-tone3000.md
 */
export const settingHelp: Record<string, string> = {
  targetLoudness:
    'Target loudness for normalized captures. The engine can adjust their gain by up to 24 dB in either direction.',
  calibrateInput:
    'Drives each capture at the level it was recorded at. Captures that don’t say are not changed. Match original drive in a capture’s block sets this.',
  inputCalibrationLevel:
    'Reference input level used when input calibration is on.',
  osEnabled:
    'Runs the models at a higher internal rate to reduce aliasing. Uses more DSP.',
  osFactor: 'How much higher the internal rate is. Higher costs more DSP.',
  pitchEnabled:
    'Enables pitch shifting. Use Pitch Mix in the rig to blend the time-aligned dry and shifted signals.',
  pitchWindow:
    'Analysis window for the pitch engine. Longer tracks low notes better but adds latency.',
};

/** Device-default values are normalized; show them in the units the engine reports. */
export function formatDefault(target: string, value: number): string | null {
  switch (target) {
    case 'targetLoudness':
      return `${(value * 60 - 60).toFixed(1)} LUFS`;
    case 'pitchWindow':
      return `${[20, 30, 40, 60][Math.round(value * 3)]} ms`;
    case 'calibrateInput':
    case 'osEnabled':
      return value === 1 ? 'On' : 'Off';
    case 'inputCalibrationLevel':
      return `${(value * 120 - 60).toFixed(2)} dB`;
    case 'osFactor':
      return value === 0
        ? '2x'
        : value === 0.5
          ? '4x'
          : value === 1
            ? '8x'
            : null;
    default:
      return null;
  }
}
