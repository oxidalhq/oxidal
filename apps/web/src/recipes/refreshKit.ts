// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type {
  FactoryComplexity,
  FactoryEngine,
  FactoryEra,
  FactoryGenre,
} from '../factoryMetadata.ts';
import {
  type Effect,
  type FactoryRecipe,
  fx,
  keyed,
  type RecipeScene,
  type SceneSettings,
  type Voice,
  voice,
} from '../factoryRecipes.ts';
import { factoryVoices } from '../factoryVoices.ts';

/**
 * Building blocks for the refreshed collection: plain rigs (one chain, no
 * scenes), rigs with scenes, and the effect settings they share. Every rig
 * names its captures by voice id and never carries a capture or impulse file.
 *
 * Effect mode numbers follow the order of each Oxidal effect's scale points.
 *
 * @see docs/factory-collection.md
 */

export const BLOOM = { room: 0, hall: 1, plate: 2, spring: 3, shimmer: 6 };
export const ECHO = { digital: 0, tape: 1, heads: 2, bucket: 3, duck: 5 };
export const MOTION = {
  chorus: 0,
  flanger: 1,
  phaser: 2,
  vibe: 3,
  rotary: 4,
  tremolo: 5,
  vibrato: 7,
};

type Controls = Record<string, number>;

/** Oxidal Bloom: a room, hall, plate, spring or shimmer tail. */
export const verb = (
  mode: number,
  decay: number,
  mix: number,
  more: Controls = {},
) => keyed('verb', fx('Oxidal Bloom (Stereo)', { mode, decay, mix, ...more }));
/** Oxidal Echo. Time is in milliseconds, feedback and mix in percent. */
export const echo = (
  mode: number,
  time: number,
  feedback: number,
  mix: number,
  more: Controls = {},
) =>
  keyed(
    'echo',
    fx('Oxidal Echo (Stereo)', { mode, time, feedback, mix, ...more }),
  );
/** Oxidal Motion: chorus, flanger, phaser, vibe, rotary, tremolo or vibrato. */
export const motion = (
  mode: number,
  rate: number,
  depth: number,
  mix: number,
) => keyed('motion', fx('Oxidal Motion (Stereo)', { mode, rate, depth, mix }));
/** Oxidal Wah: position 0 is heel down, 100 is toe down. */
export const wah = (
  position = 50,
  resonance = 45,
  range = 75,
  mix = 100,
  more: Controls = {},
) =>
  keyed(
    'wah',
    fx('Oxidal Wah (Stereo)', { position, resonance, range, mix, ...more }),
  );
/** The Vocal wah, opened by the picking: slow enough for a held lead note. */
export const wahLead = (depth: number, more: Controls = {}): Controls => ({
  movement: 1,
  voice: 1,
  depth,
  sensitivity: 60,
  attack: 15,
  release: 250,
  ...more,
});
/** The same, quick enough to answer every stroke of a muted rhythm. */
export const wahFunk = (depth: number, more: Controls = {}): Controls =>
  wahLead(depth, { sensitivity: 55, attack: 8, release: 140, ...more });
/** The Vocal wah rocking up and down by itself, `rate` times a second. */
export const wahSweep = (rate: number, depth: number): Controls => ({
  movement: 2,
  voice: 1,
  depth,
  rate,
});
/** Oxidal Fuzz. */
export const fuzz = (drive = 55, tone = 55, mix = 75, level = 0) =>
  keyed('fuzz', fx('Oxidal Fuzz (Stereo)', { drive, tone, mix, level }));
/** Oxidal Pitch: shifts what reaches it by semitones. It reports latency, so a
 * scene cannot switch it on or off: put it in its own path and blend that path
 * in with the scene's send. */
export const pitchFx = (semitones: number, mix = 1) =>
  fx('Oxidal Pitch (Stereo)', { semitones, window: 1, input_mode: 0, mix });
/** Oxidal Sustain: a long, even sustain. Scenes can set `on` and `drive`. */
export const sustainFx = (drive = 60, on = 1, mode = 0) =>
  keyed('sustain', fx('Oxidal Sustain (Stereo)', { on, mode, drive }));
/** Oxidal Swell: each note fades in, like a volume pedal. */
export const swellFx = (time = 900, mix = 100) =>
  keyed(
    'swell',
    fx('Oxidal Swell (Stereo)', {
      threshold: -45,
      sensitivity: 60,
      time,
      release: 500,
      curve: 60,
      mix,
    }),
  );
/** Oxidal Hold: freezes the chord you are playing. Scenes set `hold` to 1. */
export const holdFx = (level = -9) =>
  keyed(
    'hold',
    fx('Oxidal Hold (Stereo)', {
      hold: 0,
      dry: 1,
      level,
      attack: 700,
      release: 3500,
      focus: 85,
      width: 70,
    }),
  );
/** A gentle studio compressor that evens out picking without squashing it. */
export const softComp = (threshold = -28) =>
  fx('x42 Compressor Stereo', {
    threshold,
    Ratio: 0.5,
    attack: 0.02,
    release: 0.4,
  });
/** A tighter compressor for chicken-pickin and funk. */
export const snapComp = () =>
  fx('x42 Compressor Stereo', {
    threshold: -34,
    Ratio: 0.7,
    attack: 0.004,
    release: 0.18,
  });
export const lowCut = (freq = 80) =>
  fx('Invada High Pass Filter (stereo)', { freq });
/** A low cut a scene can move: key `cut`, control `freq`. */
export const lowCutScene = (freq = 80) => keyed('cut', lowCut(freq));
/** A parametric EQ ahead of an amp. Low and high shelves in dB. */
export const preEq = (low = 0, high = 0) =>
  fx('ZamEQ2', {
    boost1: 0,
    bw1: 1,
    f1: 500,
    boost2: 0,
    bw2: 1,
    f2: 3000,
    boostl: low,
    fl: 100,
    boosth: high,
    fh: 5000,
  });
export const highCut = (freq = 6500) =>
  fx('Invada Low Pass Filter (stereo)', { freq });
/** A small room before the amp's own tail, for cleans that need air. */
export const earlyRoom = (early = 18, size = 12) =>
  fx('Dragonfly Early Reflections', {
    dry_level: 100,
    early_level: early,
    size,
    low_cut: 100,
    high_cut: 6500,
  });

/** What a scene does to the keyed effects. */
export type Settings = SceneSettings;

type Tier = 'lite' | 'full';

type Meta = {
  id: string;
  name: string;
  genres: FactoryGenre[];
  era: FactoryEra;
  techniques?: string[];
  /** A versatile all-rounder for a show band. */
  showBand?: boolean;
  description: string;
  /** Style and era only, never an artist, band or song. */
  inspiration: string;
  /** How to play it; for scene rigs, what each scene is for. */
  performance: string;
  /** Categories shown with the sound. */
  categories?: string[];
  /** Capture size when there are no LV2 effects; Full suits one or two. */
  tier?: Tier;
  complexity?: FactoryComplexity;
};

const isCapture = (effect: Effect) =>
  'native' in effect &&
  (factoryVoices as Record<string, { kind?: string }>)[effect.native]?.kind !==
    'ir';

function shape(
  effects: Effect[],
  tier: Tier | undefined,
  complexity: FactoryComplexity | undefined,
): { engine: FactoryEngine; complexity: FactoryComplexity } {
  const captures = effects.filter(isCapture).length;
  const plugins = effects.filter((effect) => 'plugin' in effect).length;
  const engine: FactoryEngine =
    captures === 0
      ? 'lv2'
      : plugins > 0
        ? 'hybrid'
        : tier === 'full'
          ? 'tone3000-a2-full'
          : 'tone3000-a2-lite';
  const layers = captures + plugins;
  return {
    engine,
    complexity:
      complexity ??
      (captures >= 3 || layers >= 7
        ? 'complex'
        : captures >= 2 || layers >= 4
          ? 'layered'
          : 'simple'),
  };
}

const techniquesOf = (meta: Meta, extra: string[]) => [
  ...(meta.showBand ? ['Show band'] : []),
  ...extra,
  ...(meta.techniques ?? []),
];

/** A plain rig: one chain in order, no scenes. */
/** Said by every plain rig that carries a Level block. */
const LEVEL_SENTENCE =
  'This amp capture is quiet, so the Level block after it brings the sound up to the other Oxidal sounds; lower it if you swap in a louder amp, or run Even out.';

export function plainRig(
  meta: Meta & { chain: Effect[]; voiceName?: string },
): FactoryRecipe {
  const { engine, complexity } = shape(meta.chain, meta.tier, meta.complexity);
  return {
    id: meta.id,
    name: meta.name,
    era: meta.era,
    description: meta.description,
    categories: meta.categories ?? ['Plain rig'],
    genres: meta.genres,
    techniques: techniquesOf(meta, ['Plain rig']),
    engine,
    complexity,
    inspiration: meta.inspiration,
    performance: meta.chain.some((e) => 'name' in e && e.name === 'Level')
      ? `${meta.performance} ${LEVEL_SENTENCE}`
      : meta.performance,
    topology: 'serial',
    before: [],
    voices: [voice(meta.voiceName ?? 'Rig', ...meta.chain)],
    after: [],
    scenes: [],
  };
}

/** A rig with scenes: voices mixed by sends, shared effects around them. */
export function sceneRig(
  meta: Meta & {
    before?: Effect[];
    voices: Voice[];
    after?: Effect[];
    scenes: RecipeScene[];
    topology?: FactoryRecipe['topology'];
    route?: FactoryRecipe['route'];
  },
): FactoryRecipe {
  const all = [
    ...(meta.before ?? []),
    ...meta.voices.flatMap((v) => v.effects),
    ...(meta.after ?? []),
  ];
  const { engine, complexity } = shape(all, meta.tier, meta.complexity);
  return {
    id: meta.id,
    name: meta.name,
    era: meta.era,
    description: meta.description,
    categories: meta.categories ?? ['Scenes'],
    genres: meta.genres,
    techniques: techniquesOf(meta, []),
    engine,
    complexity,
    inspiration: meta.inspiration,
    performance: meta.performance,
    ...(meta.topology ? { topology: meta.topology } : {}),
    ...(meta.route ? { route: meta.route } : {}),
    before: meta.before ?? [],
    voices: meta.voices,
    after: meta.after ?? [],
    scenes: meta.scenes,
  };
}

/** The level a scene needs so a softer send is not quieter: the amp is driven
 * less, so the scene is turned up. Provisional; Even out sets the real level. */
const levelFor = (send: number, trim = 1.3) =>
  Math.round(Math.min(2.6, trim * send ** -0.6) * 100) / 100;

/** The lead scene's one deliberate level lift, about 1 dB. */
export const LEAD = 1.12;

/** Scenes for a rig with one capture: a name, how hard it is driven (0 to 1)
 * and optional effect settings. A fourth value scales the level, for example
 * `LEAD` for the lead scene. */
export const sends = (
  trim: number,
  ...rows: [name: string, send: number, settings?: Settings, scale?: number][]
): RecipeScene[] =>
  rows.map(([name, send, controls, scale = 1]) => ({
    name,
    mix: [send],
    level: Math.round(levelFor(send, trim) * scale * 100) / 100,
    ...(controls ? { controls } : {}),
  }));

/** Scenes for a rig with several captures: the send into each, the level and
 * optional effect settings. */
export const blends = (
  ...rows: [name: string, mix: number[], level?: number, settings?: Settings][]
): RecipeScene[] =>
  rows.map(([name, mix, level, controls]) => ({
    name,
    mix,
    level: level ?? 1,
    ...(controls ? { controls } : {}),
  }));

/** NAM instances a rig of each size may keep loaded at 96 frames, measured on a
 * Raspberry Pi 5 (docs/capacity.md). A rig with LV2 effects keeps to the
 * tighter Full budget. */
export const tone3000CaptureBudget = {
  'tone3000-a2-lite': 4,
  'tone3000-a2-full': 3,
} as const;
/** Thick, clear blues-metal settings: lows kept, the mud around 300 Hz out and
 * the bite around 1.5 kHz up, in the EQ after the amps. */
export const BLUES_METAL = {
  gate: { threshold: -58, hold: 80, release: 220, depth: 0 },
  flat: {
    low: 0,
    low_freq: 160,
    low_mid: 0,
    low_mid_freq: 300,
    high_mid: 0,
    high_mid_freq: 1500,
    high: 0,
    high_freq: 4500,
  },
  clean: {
    low: -6,
    low_freq: 110,
    low_mid: 0,
    low_mid_freq: 260,
    high_mid: 0,
    high_mid_freq: 2000,
    high: 0,
    high_freq: 4500,
    level: 2.5,
  },
  rhythm: {
    low: 6,
    low_freq: 160,
    low_mid: -5,
    low_mid_freq: 430,
    high_mid: 3,
    high_mid_freq: 1400,
    high: -7,
    high_freq: 3800,
    level: 0,
  },
  lead: {
    low: 6,
    low_freq: 160,
    low_mid: -7.5,
    low_mid_freq: 300,
    high_mid: 6,
    high_mid_freq: 1500,
    high: 0,
    high_freq: 4500,
    level: 0,
  },
  wah: {
    low: 7.5,
    low_freq: 160,
    low_mid: -7.5,
    low_mid_freq: 310,
    high_mid: 5.5,
    high_mid_freq: 1550,
    high: -0.5,
    high_freq: 4500,
    level: 0,
  },
};
