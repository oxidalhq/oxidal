// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { GlyphKey } from './block-glyphs';

/** The kinds of gear drawn for a capture that has no photo. */
export const CAPTURE_PICTURES = [
  'amp',
  'rig',
  'cab',
  'pedal',
  'rack',
  'space',
] as const;
export type CapturePicture = (typeof CAPTURE_PICTURES)[number];

const PICTURES: Partial<Record<GlyphKey, CapturePicture>> = {
  rig: 'rig',
  cab: 'cab',
  ir: 'cab',
  rack: 'rack',
  space: 'space',
  reverb: 'space',
  pedal: 'pedal',
  boost: 'pedal',
  od: 'pedal',
  dist: 'pedal',
  fuzz: 'pedal',
  comp: 'pedal',
};

/** Most NAM files are amps, so a file that says nothing about itself shows one. */
export const capturePicture = (glyph?: GlyphKey): CapturePicture =>
  (glyph && PICTURES[glyph]) || 'amp';
