// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { PluginControl } from '@oxidal/design-system/patterns/plugin-panel';

import type { TapNote } from '../../generated/contract';

/** The tempo the device plays, and the note chosen for Tap. */
export type PlayedTempo = { bpm: number; tapNote?: TapNote | null } | null;

/** Quarter notes for each choice of the effects' Division control. */
const BEATS = [
  16,
  8,
  4,
  3,
  2,
  1.5,
  1,
  0.75,
  2 / 3,
  0.5,
  1 / 3,
  0.25,
  1 / 6,
] as const;
const TAP_DIVISION: Record<TapNote, number> = {
  quarter: 6,
  dotted_eighth: 7,
  eighth: 9,
  eighth_triplet: 10,
};

/**
 * While an Oxidal effect follows the tempo, its own Time or Rate setting is
 * not used. The knob then shows what the effect really plays.
 * @see docs/native-echo.md
 */
export function atTempo(
  uri: string | undefined,
  controls: PluginControl[],
  tempo: PlayedTempo,
): PluginControl[] {
  const echo = !!uri?.startsWith('urn:oxidal:plugin:echo#');
  const rate = /^urn:oxidal:plugin:(motion|wah)#/.test(uri ?? '');
  const read = (symbol: string) =>
    controls.find((control) => control.symbol === symbol)?.value;
  if ((!echo && !rate) || (read('sync') ?? 0) < 0.5) return controls;
  const bpm = tempo?.bpm ?? read('bpm');
  const division =
    echo && tempo?.tapNote ? TAP_DIVISION[tempo.tapNote] : read('division');
  const beats = BEATS[Math.round(division ?? -1)];
  if (!bpm || !beats) return controls;
  const seconds = (60 / bpm) * beats;
  return controls.map((control) =>
    control.symbol === (echo ? 'time' : 'rate')
      ? {
          ...control,
          name: `${control.name ?? (echo ? 'Time' : 'Rate')} · tempo`,
          value: Math.min(
            control.max,
            Math.max(control.min, echo ? seconds * 1000 : 1 / seconds),
          ),
          display: undefined,
        }
      : control.symbol === 'bpm'
        ? { ...control, value: bpm, display: undefined }
        : control,
  );
}
