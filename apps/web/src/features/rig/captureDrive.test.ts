// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, test } from 'vitest';

import type { RigAudioState } from '../../api';
import { captureCount, captureDrive, driveChanges } from './captureDrive';

type Block = { id: string; input_dbu?: number; ir_image?: string };
function control(rows: { node: string; blocks: Block[]; on?: number }[]) {
  return {
    authoring: rows.map(({ node, blocks, on = 0 }) => ({
      node,
      status: {
        layout: {
          stereo: false,
          left: blocks.map((b) => ({ insert: false, ...b })),
          right: [],
        },
        settings: [
          { target: 'calibrateInput', value: on },
          { target: 'inputCalibrationLevel', value: 0.6 },
        ],
      },
    })),
  } as unknown as RigAudioState['control'];
}
const amp = { id: 'a', input_dbu: 13.4 };

test('one capture with a stored level can be matched, and starts off', () => {
  const drive = captureDrive(control([{ node: 'n', blocks: [amp] }]), 'n', 'a');
  expect(drive).toMatchObject({ on: false, recorded: 13.4, known: false });
  expect(drive?.several).toBe(false);
  expect(drive?.level).toBeCloseTo(12);
});
test('a cabinet file is neither matched nor counted', () => {
  const rig = control([
    { node: 'n', blocks: [amp] },
    { node: 'c', blocks: [{ id: 'ir', ir_image: 'stereo' }] },
  ]);
  expect(captureCount(rig)).toBe(1);
  expect(captureDrive(rig, 'c', 'ir')).toBeUndefined();
  expect(captureDrive(rig, 'n', 'a')?.several).toBe(false);
});
test('captures in other blocks count', () => {
  const rig = control([
    { node: 'n', blocks: [amp] },
    { node: 'm', blocks: [{ id: 'b' }] },
  ]);
  expect(captureDrive(rig, 'n', 'a')?.several).toBe(true);
  expect(captureDrive(rig, 'm', 'b')?.recorded).toBeUndefined();
});
test('the interface level is set before the switch, and only when it differs', () => {
  const one = control([{ node: 'n', blocks: [amp] }]);
  const measured = captureDrive(one, 'n', 'a', 0.585)!;
  expect(driveChanges(measured, true, 0.585)).toEqual([
    { parameter: 'inputCalibrationLevel', value: 0.585 },
    { parameter: 'calibrateInput', value: 1 },
  ]);
  const same = captureDrive(one, 'n', 'a', 0.6)!;
  expect(driveChanges(same, true, 0.6)).toEqual([
    { parameter: 'calibrateInput', value: 1 },
  ]);
  expect(driveChanges(measured, false, 0.585)).toEqual([
    { parameter: 'calibrateInput', value: 0 },
  ]);
});
test('a newer interface level is offered to a preset that is already on', () => {
  const on = control([{ node: 'n', blocks: [amp], on: 1 }]);
  const drive = captureDrive(on, 'n', 'a', 0.585)!;
  expect(drive.newer).toBeCloseTo(10.2);
  expect(driveChanges(drive, true, 0.585)).toEqual([
    { parameter: 'inputCalibrationLevel', value: 0.585 },
  ]);
});
