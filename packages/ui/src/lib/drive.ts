// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

/** What a capture's file and the interface say about how hard it is driven. */
export type Drive = {
  /** The preset turns this on for the capture. */
  on: boolean;
  /** The input level the capture was recorded at, in dBu. */
  recorded?: number;
  /** The interface level this preset uses, in dBu. */
  level: number;
  /** The player entered an interface level in Settings. */
  known: boolean;
  /** The level in Settings, when this preset still uses another one. */
  newer?: number;
  /** More than one capture is in the preset. */
  several: boolean;
  /** The guitar's own trim in dB, which adds to the change. */
  trim?: number;
};

/** With its sign, a real minus and no −0. */
export const signed = (value: number, digits = 1) => {
  const text = Math.abs(value).toFixed(digits);
  if (Number(text) === 0) return '0';
  return (value < 0 ? '−' : '+') + text;
};

/** The capture plays at the level it was recorded at. */
export const matched = ({ on, recorded }: Drive) => on && recorded != null;

/** One or two plain sentences: what it does now, or why it cannot. */
export function driveNote(drive: Drive): string {
  if (drive.recorded == null)
    return drive.on
      ? 'On, but this capture doesn’t say how hard it was driven, so nothing changes.'
      : 'This capture doesn’t say how hard it was driven.';
  if (!drive.on)
    return drive.several
      ? 'Off. Only for a preset with one capture.'
      : 'Drives the amp as hard as when it was captured.';
  return [
    `${signed(drive.level - drive.recorded)} dB into this capture.`,
    drive.trim && `Your guitar’s trim is on top: ${signed(drive.trim)} dB.`,
    !drive.known &&
      `Assumes ${signed(drive.level, 0)} dBu, because your interface’s level isn’t set.`,
  ]
    .filter(Boolean)
    .join(' ');
}
