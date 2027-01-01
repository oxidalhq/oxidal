// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

/** Oxidal's own effects, which each have an artwork. */
export const OXIDAL_EFFECT_IDS = [
  'bloom',
  'echo',
  'motion',
  'sustain',
  'moment',
  'wah',
  'fuzz',
  'filter',
  'gate',
  'compressor',
  'eq',
  'overdrive',
  'hum',
  'hold',
  'swell',
  'pitch',
] as const;
export type OxidalEffectId = (typeof OXIDAL_EFFECT_IDS)[number];

/** The effect in an LV2 URI, a source folder or a name, such as Oxidal Echo. */
export function oxidalEffectId(text: string): OxidalEffectId | undefined {
  const words = text.toLowerCase().split(/[^a-z]+/);
  if (!words.includes('oxidal') && !words.includes('native')) return undefined;
  return OXIDAL_EFFECT_IDS.find((id) => words.includes(id));
}
