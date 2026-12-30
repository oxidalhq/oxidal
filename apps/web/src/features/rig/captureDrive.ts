// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Drive } from '@oxidal/design-system/lib/drive';

import type { RigAudioState } from '../../api';
import { layoutBlocks } from '../../layoutBlocks';

const ON = 'calibrateInput';
const LEVEL = 'inputCalibrationLevel';
/** The engine's own assumption until an interface level is set. */
const USUAL = 0.6;

/** The engine keeps the interface level from 0 to 1, for −60 to +60 dBu. */
export const toDbu = (value: number) => value * 120 - 60;

type Control = RigAudioState['control'];

const row = (control: Control, node: string) =>
  control?.authoring?.find((a) => a.node === node)?.status;

/** NAM captures in the preset, on or off. Impulse responses are not driven. */
export function captureCount(control: Control): number {
  return (control?.authoring ?? [])
    .flatMap((a) => layoutBlocks(a.status.layout))
    .filter((b) => !b.insert && !b.ir_image).length;
}

/**
 * How a capture is driven, or undefined for a block that is not a NAM capture.
 * @param device The interface level in Settings, when the player entered one.
 */
export function captureDrive(
  control: Control,
  node: string,
  block: string | undefined,
  device?: number,
  trim?: number,
): Drive | undefined {
  const status = row(control, node);
  const capture = layoutBlocks(status?.layout).find((b) => b.id === block);
  const setting = (id: string) =>
    status?.settings?.find((s) => s.target === id)?.value;
  const on = setting(ON);
  if (!capture || capture.insert || capture.ir_image || on == null)
    return undefined;
  const level = setting(LEVEL) ?? USUAL;
  const newer =
    device != null && Math.abs(toDbu(device) - toDbu(level)) > 0.005;
  return {
    on: on === 1,
    recorded: capture.input_dbu ?? undefined,
    level: toDbu(level),
    known: device != null,
    newer: newer ? toDbu(device) : undefined,
    several: captureCount(control) > 1,
    trim: trim || undefined,
  };
}

/** The settings to change, in order, so the level is right before it is on. */
export function driveChanges(
  drive: Drive,
  on: boolean,
  device?: number,
): { parameter: string; value: number }[] {
  if (!on) return [{ parameter: ON, value: 0 }];
  return [
    ...(drive.newer != null && device != null
      ? [{ parameter: LEVEL, value: device }]
      : []),
    ...(drive.on ? [] : [{ parameter: ON, value: 1 }]),
  ];
}
