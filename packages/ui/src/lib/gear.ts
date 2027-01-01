// SPDX-FileCopyrightText: 2027 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { GlyphKey } from './block-glyphs';
import type { OxidalEffectId } from './oxidal-art';

/**
 * What the gear is. A capture comes as an amp with its cab (rig), a head, a
 * cabinet, a pedal, rack gear, a room or an experiment. A wah has a treadle.
 */
export type GearKind =
  'amp' | 'cab' | 'rig' | 'pedal' | 'treadle' | 'rack' | 'room' | 'experiment';
/** Each metal oxidises in its own colour, so a rig never turns one brown. */
export type Metal = 'iron' | 'copper' | 'brass' | 'steel' | 'aluminium';
/** Whose sound it is. Its mark is on the gear. */
export type Maker = 'tone3000' | 'oxidal' | 'lv2';
/** Ways to draw the same gear. */
export type GearLook = 'real' | 'ink' | 'oxide' | 'plain';

/**
 * Each maker has a look of its own: a capture wears its author's artwork,
 * Oxidal's effects oxidise, and an LV2 plug-in is plain brushed metal.
 */
export const MAKER_LOOK: Record<Maker, GearLook> = {
  tone3000: 'real',
  oxidal: 'oxide',
  lv2: 'plain',
};

export type Gear = {
  kind: GearKind;
  name: string;
  /** Picture to put inside. Without one, Oxidal's own front is drawn. */
  art?: string;
  /** Knob positions, 0 to 1. */
  knobs?: number[];
  /** What each knob is and where it stands, such as "Gain 7.5". */
  readings?: string[];
  /** How hard it is driven, 0 to 1. Only the oxide look shows it. */
  drive?: number;
  on?: boolean;
  /** Without one, such as a NAM file of your own, it carries no mark. */
  maker?: Maker;
  /** What it is made of. Without one, its kind decides. */
  metal?: Metal;
};

/** Each shape's own size. The signal passes through the middle of its height. */
export const SIZE: Record<GearKind, { w: number; h: number }> = {
  amp: { w: 184, h: 104 },
  cab: { w: 156, h: 148 },
  rig: { w: 156, h: 180 },
  pedal: { w: 92, h: 144 },
  treadle: { w: 84, h: 152 },
  rack: { w: 196, h: 74 },
  room: { w: 150, h: 150 },
  experiment: { w: 124, h: 152 },
};

const CAPTURED: Partial<Record<GlyphKey, GearKind>> = {
  combo: 'rig',
  rig: 'rig',
  cab: 'cab',
  ir: 'cab',
  pedal: 'pedal',
  rack: 'rack',
  space: 'room',
};

/** Effects that sound alike share a metal, so a board reads in groups. */
const EFFECT_METAL: Record<OxidalEffectId, Metal> = {
  bloom: 'steel',
  echo: 'steel',
  hold: 'steel',
  motion: 'copper',
  moment: 'copper',
  wah: 'brass',
  filter: 'brass',
  eq: 'brass',
  hum: 'brass',
  swell: 'aluminium',
  gate: 'aluminium',
  pitch: 'aluminium',
  sustain: 'iron',
  fuzz: 'iron',
  overdrive: 'iron',
  compressor: 'iron',
};

/** The gear for a block on the Rig. A capture that says nothing is an amp. */
export function blockGear({
  brand,
  glyph,
  effect,
  category,
}: {
  brand?: Maker;
  /** What its maker calls it, such as Experimental. */
  category?: string;
  glyph?: GlyphKey;
  effect?: OxidalEffectId;
}): Pick<Gear, 'kind' | 'metal' | 'maker'> {
  if (brand === 'oxidal' || brand === 'lv2')
    return {
      maker: brand,
      kind: glyph === 'wah' || effect === 'wah' ? 'treadle' : 'pedal',
      metal: effect && EFFECT_METAL[effect],
    };
  if (category?.toLowerCase() === 'experimental')
    return { maker: brand, kind: 'experiment' };
  return { maker: brand, kind: (glyph && CAPTURED[glyph]) ?? 'amp' };
}

/**
 * The room one piece of gear takes on the Rig. The name goes below it, so the
 * signal still passes through the middle.
 */
export const gearCard = (phone = false) => {
  const scale = phone ? 0.8 : 1;
  return {
    /** A phone draws the same gear a little smaller. */
    scale,
    width: phone ? 180 : 224,
    height: Math.round(190 * scale),
    below: phone ? 72 : 80,
  };
};
/** A name's largest size, which it has while the whole rig is in view. */
const NAME_PX = 22;
/** A path's label above the next card, and the word Bypass. Bypass always has
 * its room, so a scene that turns a block off never moves the map. */
const NAME_EXTRA = 62;
const widths = new Map<string, number>();
function wide(text: string) {
  let width = widths.get(text);
  if (width === undefined) {
    const pen =
      typeof OffscreenCanvas === 'undefined'
        ? null
        : new OffscreenCanvas(1, 1).getContext('2d');
    if (pen)
      pen.font = `600 ${NAME_PX}px ${getComputedStyle(document.body).fontFamily}`;
    width = pen?.measureText(text).width ?? text.length * NAME_PX * 0.56;
    widths.set(text, width);
  }
  return width;
}
/** The room a name needs below its gear: one to three lines. */
export function gearNameRoom(name: string, cardWidth: number) {
  const room = cardWidth + 16;
  let lines = 1;
  let line = '';
  for (const word of name.replace(/^Oxidal /, '').split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && wide(next) > room) {
      lines += 1;
      line = word;
    } else line = next;
  }
  return Math.ceil(Math.min(3, lines) * NAME_PX * 1.15) + NAME_EXTRA;
}
/** From the middle of a piece of gear to where its cable plugs in. */
export const gearHalf = (kind: GearKind, scale: number) =>
  (SIZE[kind].w / 2 + 5) * scale;
