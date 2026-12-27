// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

const gearLabels: Record<string, string> = {
  amp: 'Amp head',
  combo: 'Combo amp',
  'amp-cab': 'Full rig (amp + cab)',
  'full-rig': 'Full rig',
  cab: 'Cabinet',
  pedal: 'Pedal',
  outboard: 'Outboard',
  space: 'Space',
  experimental: 'Experimental',
  ir: 'Impulse response',
};
export function gearLabel(gear: string) {
  return gearLabels[gear] ?? (gear || 'Model');
}

const gearTypes: Record<string, string> = {
  amp: 'Amp',
  combo: 'Combo',
  'amp-cab': 'Full rig',
  cab: 'Cab',
  ir: 'IR',
};
/** The same gear in one or two words, for a block on the Rig. */
export function gearType(gear: string) {
  return gearTypes[gear] ?? gearLabels[gear];
}
