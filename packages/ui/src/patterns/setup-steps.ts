// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
/** The setup steps, in order. Packs install only while audio is stopped, so
 * effects come before audio; the foot controller is last because most players
 * can make a first sound without one. */
export const SETUP_STEPS = [
  { id: 'wifi', title: 'Wi-Fi' },
  { id: 'effects', title: 'Effects and stem splitting', note: 'Optional' },
  { id: 'audio', title: 'Audio interface', note: 'Needed for sound' },
  { id: 'level', title: 'Input level' },
  { id: 'tone', title: 'First tone' },
  { id: 'controller', title: 'Foot controller', note: 'Optional' },
] as const;

export type SetupStepId = (typeof SETUP_STEPS)[number]['id'];

/** How loud the loudest chord was, from its peak in dBFS. The hot zone is the
 * same last 6 dB that every Oxidal meter marks. */
export function levelVerdict(
  peak: number | null,
): 'waiting' | 'low' | 'good' | 'hot' {
  if (peak === null) return 'waiting';
  if (peak > -6) return 'hot';
  return peak < -24 ? 'low' : 'good';
}
