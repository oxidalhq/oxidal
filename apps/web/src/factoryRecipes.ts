// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import scalarLayouts from '../../../crates/oxidal-lv2/scalar-state.json' with { type: 'json' };
import type { Lv2Plugin, RigDocument } from './api';
import type {
  FactoryComplexity,
  FactoryEngine,
  FactoryEra,
  FactoryGenre,
} from './factoryMetadata.ts';
import type { FactoryVoiceId } from './factoryVoices.ts';
import type {
  NativeDefaultSettings,
  RigNativeSource,
  SceneControl,
} from './generated/contract';
import factoryLevels from './recipes/factoryLevels.json' with { type: 'json' };
import { type DraftEffect, rigBuilder } from './rigDraft.ts';
import { readScenes, sealScenes } from './sceneFormat.ts';

const pluginUris: Record<string, string> = {
  'x42 Compressor Stereo': 'http://gareus.org/oss/lv2/darc#stereo',
  'FOMP Chorus': 'http://drobilla.net/plugins/fomp/cs_chorus2',
  'FOMP Phaser': 'http://drobilla.net/plugins/fomp/cs_phaser1_lfo',
  'FOMP Auto-wah': 'http://drobilla.net/plugins/fomp/autowah',
  'Dragonfly Hall': 'https://github.com/michaelwillis/dragonfly-reverb',
  'Dragonfly Early Reflections': 'urn:dragonfly:early',
  'Oxidal Pitch (Stereo)': 'urn:oxidal:plugin:pitch#stereo',
  'Reverse Delay (5s max)': 'http://plugin.org.uk/swh-plugins/revdelay',
  'Simple amplifier': 'http://plugin.org.uk/swh-plugins/amp',
  'GxMXR Distortion':
    'http://guitarix.sourceforge.net/plugins/gx_mxrdist_#_mxrdist_',
  'MDA Leslie': 'http://drobilla.net/plugins/mda/Leslie',
  'MDA SubSynth': 'http://drobilla.net/plugins/mda/SubSynth',
  'MDA Degrade': 'http://drobilla.net/plugins/mda/Degrade',
  'MDA RingMod': 'http://drobilla.net/plugins/mda/RingMod',
  GxTape: 'http://guitarix.sourceforge.net/plugins/gxtape#tape',
  'GxZita_rev1-Stereo':
    'http://guitarix.sourceforge.net/plugins/gx_zita_rev1_stereo#_zita_rev1_stereo',
  'GxReverb-Stereo':
    'http://guitarix.sourceforge.net/plugins/gx_reverb_stereo#_reverb_stereo',
  GxAutoWah: 'http://guitarix.sourceforge.net/plugins/gxautowah#autowah',
  GxBigMuffPi: 'http://guitarix.sourceforge.net/plugins/gx_bmp_#_bmp_',
  'GxChorus-Stereo':
    'http://guitarix.sourceforge.net/plugins/gx_chorus_stereo#_chorus_stereo',
  GxCompressor:
    'http://guitarix.sourceforge.net/plugins/gx_compressor#_compressor',
  GxPhaser: 'http://guitarix.sourceforge.net/plugins/gx_phaser#_phaser',
  GxRat: 'http://guitarix.sourceforge.net/plugins/gx_aclipper_#_aclipper_',
  GxTremolo: 'http://guitarix.sourceforge.net/plugins/gx_tremolo#_tremolo',
  GxTubeScreamer: 'http://guitarix.sourceforge.net/plugins/gxts9#ts9sim',
  LittleFly: 'https://github.com/brummer10/LittleFly.lv2#_LittleFly_',
  'Invada High Pass Filter (stereo)':
    'http://invadarecords.com/plugins/lv2/filter/hpf/stereo',
  'Invada Low Pass Filter (stereo)':
    'http://invadarecords.com/plugins/lv2/filter/lpf/stereo',
  GxShimmizita:
    'http://guitarix.sourceforge.net/plugins/gx_shimmizita_#_shimmizita_',
  'GxDuckDelay-Stereo':
    'http://guitarix.sourceforge.net/plugins/gx_duck_delay_st_#_duck_delay_st_',
  'GxOC-2': 'http://guitarix.sourceforge.net/plugins/gx_oc_2_#_oc_2_',
  'Calf Vintage Delay': 'http://calf.sourceforge.net/plugins/VintageDelay',
  'Calf Reverse Delay': 'http://calf.sourceforge.net/plugins/ReverseDelay',
  'Calf Multi Chorus': 'http://calf.sourceforge.net/plugins/MultiChorus',
  'Calf Saturator': 'http://calf.sourceforge.net/plugins/Saturator',
  'MDA DubDelay': 'http://drobilla.net/plugins/mda/DubDelay',
  'MDA RezFilter': 'http://drobilla.net/plugins/mda/RezFilter',
  'MDA Tracker': 'http://drobilla.net/plugins/mda/Tracker',
  GxEchoCat: 'http://guitarix.sourceforge.net/plugins/gxechocat#echocat',
  GxTubeDelay: 'http://guitarix.sourceforge.net/plugins/gxtubedelay#tubedelay',
  GxTubeTremelo:
    'http://guitarix.sourceforge.net/plugins/gxtubetremelo#tubetremelo',
  GxSustainer: 'http://guitarix.sourceforge.net/plugins/gx_susta_#_susta_',
  // ZamAudio and DISTRHO Ports effects qualified on the Pi (docs/lv2.md).
  ZamVerb: 'urn:zamaudio:ZamVerb',
  ZamGrains: 'urn:zamaudio:ZamGrains',
  ZamTube: 'urn:zamaudio:ZamTube',
  ZamAutoSat: 'urn:zamaudio:ZamAutoSat',
  ZamEQ2: 'urn:zamaudio:ZamEQ2',
  ZamGEQ31: 'urn:zamaudio:ZamGEQ31',
  ZaMultiCompX2: 'urn:zamaudio:ZaMultiCompX2',
  MVerb: 'http://distrho.sf.net/plugins/MVerb',
  MaGigaverb: 'http://distrho.sf.net/plugins/MaGigaverb',
  MaFreeverb: 'http://distrho.sf.net/plugins/MaFreeverb',
  '3 Band EQ': 'http://distrho.sf.net/plugins/3BandEQ',
  'Ping Pong Pan': 'http://distrho.sf.net/plugins/PingPongPan',
  'Cycle Shifter': 'http://www.niallmoody.com/ndcplugs/cycleshifter.htm',
  'Soul Force': 'http://www.niallmoody.com/ndcplugs/soulforce.htm',
  'Oxidal Hold (Stereo)': 'urn:oxidal:plugin:hold#stereo',
  'Oxidal Swell (Stereo)': 'urn:oxidal:plugin:swell#stereo',
  'Oxidal Bloom (Stereo)': 'urn:oxidal:plugin:bloom#stereo',
  'Oxidal Sustain (Stereo)': 'urn:oxidal:plugin:sustain#stereo',
  'Oxidal Echo (Stereo)': 'urn:oxidal:plugin:echo#stereo',
  'Oxidal Motion (Stereo)': 'urn:oxidal:plugin:motion#stereo',
  'Oxidal Moment (Stereo)': 'urn:oxidal:plugin:moment#stereo',
  'Oxidal Fuzz (Stereo)': 'urn:oxidal:plugin:fuzz#stereo',
  'Oxidal Wah (Stereo)': 'urn:oxidal:plugin:wah#stereo',
  'Oxidal Filter (Stereo)': 'urn:oxidal:plugin:filter#stereo',
  'Oxidal Gate (Stereo)': 'urn:oxidal:plugin:gate#stereo',
  'Oxidal EQ (Stereo)': 'urn:oxidal:plugin:eq#stereo',
};

/** The original four shared roles, or one of the named factory voices. */
export type FactoryRole =
  'clean' | 'crunch' | 'heavy' | 'bass' | FactoryVoiceId;
export type Effect =
  | {
      plugin: string;
      controls?: Record<string, number>;
      /** Recipe-local name scenes use to set this block's controls. */
      key?: string;
      /** Name shown for the block instead of the plugin's own. */
      name?: string;
    }
  | { native: FactoryRole };
/** Effect settings one scene changes: block key, then control symbol. A scene
 * that leaves a setting out keeps the block's own value. */
export type SceneSettings = Record<string, Record<string, number>>;
export type RecipeScene = {
  name: string;
  mix: number[];
  level?: number;
  controls?: SceneSettings;
};

export type Voice = { name: string; effects: Effect[] };
/** One path of a routed recipe's split: its blocks and its level, pan and
 * polarity into the merge (7.26). An empty path is a dry path. */
export type RoutedPath = {
  name: string;
  level?: number;
  pan?: number;
  invert?: boolean;
  steps: RoutedStep[];
};
/** A routed recipe is a tree: blocks in order, and splits holding paths. */
export type RoutedStep = Effect | { paths: RoutedPath[] };
const isRoutedSplit = (step: RoutedStep): step is { paths: RoutedPath[] } =>
  'paths' in step;
/** Every block of a routed tree, in order. */
function routedEffects(steps: RoutedStep[]): Effect[] {
  return steps.flatMap((s) =>
    isRoutedSplit(s) ? s.paths.flatMap((p) => routedEffects(p.steps)) : [s],
  );
}
export type FactoryRecipe = {
  id: string;
  name: string;
  /** The period of music the sound draws on. Every sound may carry one. */
  era?: FactoryEra;
  /** Songbook presets use their own name without the "Oxidal ·" prefix. */
  songbook?: true;
  description: string;
  categories: string[];
  /** One to three entries from the fixed genre list. */
  genres: FactoryGenre[];
  /** Routing and effect techniques, such as Parallel routing or Hold. */
  techniques?: string[];
  /** Must agree with the NAM roles: no NAM roles means 'lv2'. */
  engine: FactoryEngine;
  complexity: FactoryComplexity;
  /** Style and era only; never an artist, band or song. */
  inspiration: string;
  /** How the four scenes are meant to be used live. */
  performance: string;
  /** Scene recipes split into voices; serial recipes run one ordered chain;
   * routed recipes are a tree of splits whose top-level paths scenes mix. */
  topology?: 'scenes' | 'serial' | 'routed';
  route?: RoutedStep[];
  before: Effect[];
  voices: Voice[];
  after: Effect[];
  scenes: RecipeScene[];
  /** Name of the opening scene when it differs from the first scene. */
  openingScene?: string;
};

/** Full A2 stays selected by the source preset. Dense graphs only reduce the
 * internal sample-rate multiplier so every resident scene meets its deadline. */
function applyNativeBudget(
  manifest: RigDocument['manifest'],
  engine: FactoryEngine,
  defaults?: NativeDefaultSettings,
) {
  const instances = manifest.tone3000.instances;
  // One capture is pinned too: a factory sound's drive and measured level
  // must not depend on the unit's own calibration default.
  // A reused preset can have a different saved size from this recipe.
  // Leave unlabelled rigs alone, including the sizes of user-selected tones.
  const size = engine.endsWith('-lite')
    ? 0
    : engine.endsWith('-full')
      ? 1
      : undefined;
  if ((!defaults && size === undefined) || instances.length < 1) return;
  // Three voices plus shared effects can pass steady playback at 4× yet miss a
  // deadline while exporting. Keep enough headroom for live save operations.
  const factor = instances.length >= 3 ? 0 : 0.5;
  // Captures form one shared rig. Hardware input calibration must not be
  // applied again at every pedal/amp, and absent settings are not zero gain.
  const parameters = {
    osEnabled: 1,
    osFactor: factor,
    pitchEnabled: 0,
    pitchWindow: 1 / 3,
    inputCalibrationLevel: 0.6,
    calibrateInput: 0,
    targetLoudness: 0.7,
  };
  manifest.extensions['urn:oxidal:native-settings:1'] = {
    instances: Object.fromEntries(
      instances.map((instance) => [
        instance.id,
        { input_mode: 'stereo', parameters, nam_size: size },
      ]),
    ),
  };
  manifest.requiredExtensions.push('urn:oxidal:native-settings:1');
}
export const fx = (
  plugin: string,
  controls: Record<string, number> = {},
): Effect => ({
  plugin,
  controls,
});
export const nam = (native: FactoryRole): Effect => ({ native });
/** A visible Level block: a plain gain in dB. A quiet clean amp without
 * scenes uses it to reach the Even out target, since Even out boosts by at
 * most 12 dB. One channel, so it sits straight after the amp capture, ahead
 * of any stereo effect. @see docs/factory-collection.md */
export const level = (db: number): Effect => ({
  plugin: 'Simple amplifier',
  controls: { gain: db },
  name: 'Level',
});
/** Names a block so scenes can set its controls. */
export const keyed = (key: string, effect: Effect): Effect => {
  if ('native' in effect) throw new Error('Only effects take scene settings.');
  return { ...effect, key };
};
export const room = () =>
  fx('GxReverb-Stereo', { dry_wet: 12, roomsize: 0.35, damp: 0.55 });
export const hall = (dry = 100, decay = 3) =>
  fx('GxZita_rev1-Stereo', {
    DRY_WET_MIX: dry ? -0.65 : 1,
    MID_RT60: decay,
    LOW_RT60: Math.min(8, decay * 0.8),
    HF_DAMPING: 6500,
    LF_X: 180,
    IN_DELAY: 25,
  });
export const compressor = () =>
  fx('GxCompressor', {
    THRESHOLD: -22,
    RATIO: 2.5,
    ATTACK: 0.012,
    RELEASE: 0.15,
  });
export const chorus = () =>
  fx('GxChorus-Stereo', { level: 0.25, depth: 0.012, freq: 0.7 });
export const drive = () =>
  fx('GxTubeScreamer', { fslider0_: -12, fslider2_: 0.2 });
export const echo = (wet = 0.25) =>
  fx('MDA DubDelay', {
    delay: 0.32,
    feedback: 0.45,
    fx_mix: wet,
    lfo_depth: 0.03,
  });
export const echoAt = (delay: number) =>
  fx('MDA DubDelay', { delay, feedback: 0.3, fx_mix: 1, lfo_depth: 0 });
const reverse = (seconds: number) =>
  fx('Reverse Delay (5s max)', {
    delay_time: seconds,
    dry_level: -70,
    wet_level: -6,
    feedback: 0.2,
    xfade_samp: 1250,
  });
export const pitch = (semitones: number) =>
  fx('Oxidal Pitch (Stereo)', { semitones, window: 1, input_mode: 0 });
const rotary = (speed: number) =>
  fx('MDA Leslie', { speed, mode: speed < 0.5 ? 0.2 : 0.8 });
export const sub = (level: number) =>
  fx('MDA SubSynth', { level, dry_mix: 0, thresh: 0.35 });
const tape = () =>
  fx('GxTape', { drive: 0.25, hiss: 0, wowdepth: 0.006, flutdepth: 0.004 });
const studioComp = (threshold = -24) =>
  fx('x42 Compressor Stereo', {
    threshold,
    Ratio: 0.5,
    attack: 0.015,
    release: 0.25,
  });
export const silk = () =>
  fx('FOMP Chorus', {
    delay: 12,
    mod_freq_1: 0.23,
    mod_amp_1: 1.5,
    mod_freq_2: 0.71,
    mod_amp_2: 0.4,
  });
export const orbit = (rate = 0.3, sections = 6) =>
  fx('FOMP Phaser', {
    in_gain: -3,
    sections,
    lfo_freq: rate,
    mod_gain: 1.5,
    fb_gain: 0.35,
    out_mix: 0.5,
  });
export const flyHall = (decay = 4, wet = 24) =>
  fx('Dragonfly Hall', {
    dry_level: 100,
    early_level: 8,
    late_level: wet,
    decay,
    low_cut: 120,
    high_cut: 6500,
    low_mult: 0.7,
    delay: 22,
    spin: 1.8,
    wander: 10,
  });
export const flyRoom = () =>
  fx('Dragonfly Early Reflections', {
    dry_level: 100,
    early_level: 22,
    size: 14,
    low_cut: 100,
    high_cut: 6500,
  });
const held = () =>
  fx('Oxidal Hold (Stereo)', {
    dry: 0,
    level: -9,
    attack: 700,
    release: 3500,
    focus: 85,
    width: 70,
  });
export const voice = (name: string, ...effects: Effect[]): Voice => ({
  name,
  effects,
});
/** The lead's one deliberate level lift over the other scenes, about 1 dB. */
export const leadLift = 1.12;
/** Scenes in the collection's fixed core order: 1 clean or base, 2 rhythm,
 * 3 the lead with the level lift, 4 ambient or special. Each row is a name,
 * the send into each voice, an optional level and optional effect settings. */
export const coreScenes = (
  ...rows: [
    name: string,
    mix: number[],
    level?: number,
    controls?: SceneSettings,
  ][]
): RecipeScene[] =>
  rows.map(([name, mix, level, controls]) => ({
    name,
    mix,
    level: level ?? 1,
    ...(controls ? { controls } : {}),
  }));
const selections = (names: [string, string, string, string]) =>
  names.map((name, i) => ({
    name,
    mix: [i === 0 ? 1 : 0, i === 1 || i === 3 ? 1 : 0, i === 2 ? 1 : 0],
    level: i === 3 ? 1.12 : 1,
  }));

/** Original recipes contain settings and roles, never third-party model payloads.
 * @see docs/factory-collection.md */
export const factoryRecipes: FactoryRecipe[] = [
  {
    id: 'C01',
    name: 'Clear Current',
    description:
      'Inspired by articulate studio cleans. A shared clean NAM voice with compression, gentle width and an intentional lead lift.',
    categories: ['Clean', 'Pop', 'Country'],
    genres: ['Clean', 'Pop', 'Country'],
    engine: 'hybrid',
    complexity: 'simple',
    inspiration:
      'Articulate studio cleans from 1980s and 1990s pop and country sessions: an even, compressed clean combo with a little chorus width.',
    performance:
      'Dry is the bare amp for strummed parts. Soft compression evens out picked lines, Lead is the compressed voice with the level lift and a little more room for fills and solos, and Wide adds chorus in a larger room for arpeggios and ringing chords.',
    before: [nam('clean')],
    voices: [
      voice('Dry'),
      voice('Soft compression', compressor()),
      voice('Wide', chorus()),
    ],
    after: [keyed('room', room())],
    scenes: coreScenes(
      ['Dry', [1, 0, 0]],
      ['Soft compression', [0, 1, 0], 2],
      ['Lead', [0, 1, 0], 2 * leadLift, { room: { dry_wet: 20 } }],
      ['Wide', [0, 0, 1], 1, { room: { dry_wet: 22, roomsize: 0.6 } }],
    ),
  },
  {
    id: 'C02',
    name: 'Velvet Room',
    description:
      'Inspired by intimate jazz and neo-soul chord sounds. Warm top end, gentle movement and a small shared room.',
    categories: ['Jazz', 'Neo-soul', 'Clean'],
    genres: ['Jazz', 'Clean'],
    engine: 'hybrid',
    complexity: 'layered',
    inspiration:
      'Intimate jazz and neo-soul chord playing from the 1970s onward: a dark, warm clean combo in a small room.',
    performance:
      'Intimate is the dark comping sound. Open adds a light chorus for wider chords, Solo is the chorused voice with the level lift and a little more room for melody lines, and Gentle motion brings in a slow tremolo for ballads.',
    before: [
      nam('clean'),
      fx('Invada Low Pass Filter (stereo)', { freq: 6200 }),
    ],
    voices: [
      voice('Intimate'),
      voice('Open', chorus()),
      voice('Motion', fx('GxTremolo', { depth: 0.25, freq: 2.4, dry_wet: 60 })),
    ],
    after: [keyed('room', room())],
    scenes: coreScenes(
      ['Intimate', [1, 0, 0]],
      ['Open', [0, 1, 0]],
      ['Solo', [0, 1, 0], leadLift, { room: { dry_wet: 18 } }],
      ['Gentle motion', [0, 0, 1], 1.55],
    ),
  },
  {
    id: 'C03',
    name: 'Pocket Wire',
    description:
      'Inspired by percussive funk and disco rhythm. Play short muted strokes; the envelope responds to your picking level.',
    categories: ['Funk', 'Disco', 'Pop'],
    genres: ['Funk', 'Pop'],
    engine: 'hybrid',
    complexity: 'layered',
    inspiration:
      'Percussive funk and disco rhythm guitar of the 1970s: a squeezed clean combo, an envelope filter and a slow phaser.',
    performance:
      'Tight is the compressed chop for muted sixteenths. Envelope answers your picking with a filter sweep, Phaser adds a slow swirl for held chords, and Accent is the envelope voice a little louder for breaks.',
    before: [nam('clean')],
    voices: [
      voice('Tight', compressor()),
      voice('Envelope', fx('GxAutoWah')),
      voice('Phaser', fx('GxPhaser', { dry_wet: 35, speed: 0.7 })),
    ],
    after: [room()],
    scenes: selections(['Tight', 'Envelope', 'Phaser', 'Accent']),
  },
  {
    id: 'R01',
    name: 'Copper Edge',
    description:
      'Inspired by roots and blues touch response. Drives feed one shared crunch NAM voice; echo history remains downstream.',
    categories: ['Blues', 'Roots', 'Indie'],
    genres: ['Blues', 'Edge of breakup'],
    engine: 'hybrid',
    complexity: 'layered',
    inspiration:
      'Roots and electric blues from the 1950s to the 1970s: a small crunch amp that follows the pick, with overdrive pedals in front and a short echo behind.',
    performance:
      'Touch is the amp alone; play softly for clean and dig in for grit. Push adds a mid-forward overdrive for rhythm, Lead is the overdrive with the level lift and more of the echo for solos, and Grain swaps in a rougher distortion for a raw verse.',
    before: [],
    voices: [
      voice('Touch'),
      voice('Push', drive()),
      voice('Grain', fx('GxRat')),
    ],
    after: [nam('crunch'), keyed('echo', echo(0.12)), room()],
    scenes: coreScenes(
      ['Touch', [1, 0, 0]],
      ['Push', [0, 1, 0]],
      ['Lead', [0, 1, 0], leadLift, { echo: { fx_mix: 0.24 } }],
      ['Grain', [0, 0, 1]],
    ),
  },
  {
    id: 'R04',
    name: 'Offbeat',
    description:
      'Inspired by clean offbeat chops and dub echoes. Scene sends leave the old repeats ringing; feedback is deliberately restrained.',
    categories: ['Reggae', 'Ska', 'Dub'],
    genres: ['Clean', 'Pop'],
    engine: 'hybrid',
    complexity: 'simple',
    inspiration:
      'Offbeat chops and dub echoes from 1970s roots records: a clean amp, a dark repeating echo and a long hall.',
    performance:
      'Dry chop is the bare skank. Short echo adds a quiet repeat, Dub opens the echo and a little hall for breaks, and Space leans on the hall for sustained chords. Repeats keep ringing when you change scene.',
    before: [nam('clean')],
    voices: [
      voice('Chop'),
      voice('Echo', echo(1)),
      voice('Space', hall(0, 3.5)),
    ],
    after: [],
    scenes: [
      { name: 'Dry chop', mix: [0.8, 0, 0] },
      { name: 'Short echo', mix: [0.8, 0.16, 0] },
      { name: 'Dub', mix: [0.8, 0.3, 0.08] },
      { name: 'Space', mix: [0.8, 0.12, 0.25] },
    ],
  },
  {
    id: 'K01',
    name: 'Open Circuit',
    description:
      'Inspired by open classic-rock crunch. Three drive colours feed the same NAM chain and shared room.',
    categories: ['Classic rock', 'Garage', 'Power pop'],
    genres: ['Classic rock', 'Edge of breakup'],
    engine: 'hybrid',
    complexity: 'simple',
    inspiration:
      'Open classic-rock crunch of the late 1960s and 1970s: one loud amp at the edge, pushed by an overdrive or a rougher distortion.',
    performance:
      'Edge is the amp alone for open chords. Rhythm adds the overdrive for riffs, Lead is the overdrive with the level lift and a larger room for solos, and Grain swaps in the rougher distortion for a rawer verse.',
    before: [],
    voices: [
      voice('Edge'),
      voice('Rhythm', drive()),
      voice('Grain', fx('GxRat')),
    ],
    after: [nam('crunch'), keyed('room', room())],
    scenes: coreScenes(
      ['Edge', [1, 0, 0]],
      ['Rhythm', [0, 1, 0]],
      ['Lead', [0, 1, 0], leadLift, { room: { dry_wet: 20, roomsize: 0.5 } }],
      ['Grain', [0, 0, 1]],
    ),
  },
  {
    id: 'H01',
    name: 'Iron Pulse',
    description:
      'Inspired by articulate modern-metal rhythm. Tightening happens before the shared high-gain NAM voice; use its lead scene for a small level lift.',
    categories: ['Modern metal', 'Progressive metal'],
    genres: ['Modern metal', 'Progressive'],
    engine: 'hybrid',
    complexity: 'layered',
    inspiration:
      'Articulate modern-metal rhythm of the 2000s and 2010s: a high-gain amp with the low end trimmed and a boost in front.',
    performance:
      'Rhythm is the amp alone. Tight trims the lows and adds the boost for fast palm mutes, Lead is the Tight voice with the level lift and more echo, and Attack trims further without the boost for the clearest picking.',
    before: [],
    voices: [
      voice('Rhythm'),
      voice(
        'Tight',
        fx('Invada High Pass Filter (stereo)', { freq: 90 }),
        drive(),
      ),
      voice('Attack', fx('Invada High Pass Filter (stereo)', { freq: 130 })),
    ],
    after: [nam('heavy'), keyed('echo', echo(0.09))],
    scenes: coreScenes(
      ['Rhythm', [1, 0, 0]],
      ['Tight', [0, 1, 0]],
      ['Lead', [0, 1, 0], leadLift, { echo: { fx_mix: 0.2 } }],
      ['Attack', [0, 0, 1]],
    ),
  },
  {
    id: 'B02',
    name: 'Split Rail',
    description:
      'Inspired by split-band bass production: compressed lows under an independently driven upper voice. Check the crossover with your bass in mono.',
    categories: ['Bass', 'Rock', 'Metal'],
    genres: ['Bass', 'Hard rock'],
    engine: 'hybrid',
    complexity: 'layered',
    inspiration:
      'Split-band bass production from 1990s and 2000s rock records: compressed lows that stay clean under a separately driven upper band.',
    performance:
      'Foundation is mostly the clean, compressed low band. Edge brings up the upper band through the bass amp for rock parts, Grind pushes it further for heavy choruses, and Fuzz adds the fuzz voice for a broken, wide top.',
    before: [],
    voices: [
      voice(
        'Foundation',
        fx('Invada Low Pass Filter (stereo)', { freq: 180 }),
        compressor(),
      ),
      voice(
        'Grit',
        fx('Invada High Pass Filter (stereo)', { freq: 180 }),
        nam('bass'),
      ),
      voice(
        'Fuzz',
        fx('Invada High Pass Filter (stereo)', { freq: 220 }),
        fx('GxBigMuffPi'),
      ),
    ],
    after: [],
    scenes: [
      { name: 'Foundation', mix: [0.8, 0.22, 0] },
      { name: 'Edge', mix: [0.8, 0.35, 0] },
      { name: 'Grind', mix: [0.8, 0.5, 0] },
      { name: 'Fuzz', mix: [0.8, 0.2, 0.2] },
    ],
  },
  {
    id: 'A01',
    name: 'Afterlight',
    description:
      'Inspired by post-rock and ambient clean textures. Effect-only: clear dry attack, a rhythmic echo send and a persistent long hall.',
    categories: ['Ambient', 'Post-rock', 'Worship'],
    genres: ['Ambient', 'Post-rock'],
    engine: 'lv2',
    complexity: 'simple',
    inspiration:
      'Clean post-rock and ambient guitar of the 2000s: a clear picked note, a rhythmic echo and a long hall that never quite stops.',
    performance:
      'Near keeps the attack close with a trace of space. Echo raises the repeats for picked patterns, Bloom leans into the hall for swelling chords, and Wide opens both for the loudest part of a build.',
    before: [compressor()],
    voices: [
      voice('Near'),
      voice('Echo', echo(1)),
      voice('Bloom', hall(0, 5.5)),
    ],
    after: [],
    scenes: [
      { name: 'Near', mix: [0.85, 0.05, 0.08] },
      { name: 'Echo', mix: [0.85, 0.25, 0.12] },
      { name: 'Bloom', mix: [0.85, 0.1, 0.45] },
      { name: 'Wide', mix: [0.75, 0.3, 0.55] },
    ],
  },
  {
    id: 'A04',
    name: 'Slow Weather',
    description:
      'Inspired by an accompaniment you can play over. Open the Hold block and turn Hold on while a chord rings, then off to release. Scenes mix that captured layer; they do not capture automatically.',
    categories: ['Ambient', 'Hold', 'Soundtrack'],
    genres: ['Ambient', 'Experimental'],
    techniques: ['Hold'],
    engine: 'lv2',
    complexity: 'simple',
    inspiration:
      'Drone accompaniment in the manner of 1970s ambient records: a held chord under live playing.',
    performance:
      'Live is the guitar and hall. Companion mixes the held layer quietly underneath, Wide brings it level with the guitar, and Held foreground puts the held chord in front. Switch Hold on in the Hold block while a chord rings to capture it.',
    before: [],
    voices: [
      voice('Live'),
      voice(
        'Held layer',
        fx('Oxidal Hold (Stereo)', {
          dry: 0,
          level: -6,
          attack: 600,
          release: 3000,
          focus: 85,
          width: 70,
        }),
        chorus(),
      ),
    ],
    after: [hall(100, 4)],
    scenes: [
      { name: 'Live', mix: [0.8, 0] },
      { name: 'Companion', mix: [0.8, 0.45] },
      { name: 'Wide', mix: [0.8, 0.8] },
      { name: 'Held foreground', mix: [0.4, 1] },
    ],
  },
  {
    id: 'S01',
    name: 'Reed Circuit',
    description:
      'Inspired by monophonic electronic lead instruments. Play one clean note at a time; Tracker does not track chords. The dry blend preserves some pick articulation.',
    categories: ['Guitar synth', 'Electronic', 'Fusion'],
    genres: ['Synth', 'Experimental'],
    techniques: ['Guitar synth'],
    engine: 'lv2',
    complexity: 'layered',
    inspiration:
      'Monophonic electronic lead instruments of the 1970s: one tracked note at a time with a resonant filter and an echo.',
    performance:
      'Rounded is the soft tracked voice with a little guitar under it. Articulate brings back more pick attack, Filtered moves to the resonant filter voice, and Lead is the rounded voice a little louder. Play single notes.',
    before: [],
    voices: [
      voice('Dry'),
      voice('Reed', fx('MDA Tracker', { mix: 1, glide: 0.85 })),
      voice(
        'Filter',
        fx('MDA Tracker', { mix: 1, glide: 0.92 }),
        fx('MDA RezFilter', {
          freq: 0.65,
          res: 0.4,
          lfo_vcf: 0.5,
          env_vcf: 0.5,
          output: 0.6,
        }),
      ),
    ],
    after: [echo(0.15), room()],
    scenes: [
      { name: 'Rounded', mix: [0.2, 0.65, 0] },
      { name: 'Articulate', mix: [0.45, 0.5, 0] },
      { name: 'Filtered', mix: [0.3, 0, 0.65] },
      { name: 'Lead', mix: [0.2, 0.65, 0], level: 1.12 },
    ],
  },
  {
    id: 'X03',
    name: 'Two Horizons',
    description:
      'Inspired by complementary studio amp blends. Two NAM voices share one wet chain. This blends audio, not model weights; check phase and mono compatibility with your chosen captures.',
    categories: ['Experimental', 'Alternative rock', 'Dual amp'],
    genres: ['Experimental', 'Edge of breakup'],
    techniques: ['Dual amp'],
    engine: 'hybrid',
    complexity: 'simple',
    inspiration:
      'Studio amp blending from 1990s and 2000s rock sessions: a clear amp and an edgier amp recorded together and balanced afterwards.',
    performance:
      'Clear is the clean amp alone. Edge is the crunch amp alone, Blend sets both level for thick rhythm, and Lead leans on the crunch amp with some of the clean amp left in for note definition.',
    before: [],
    voices: [voice('Clear', nam('clean')), voice('Edge', nam('crunch'))],
    after: [echo(0.12), hall(100, 1.8)],
    scenes: [
      { name: 'Clear', mix: [0.8, 0] },
      { name: 'Edge', mix: [0, 0.8], level: 1.65 },
      { name: 'Blend', mix: [0.45, 0.45] },
      { name: 'Lead', mix: [0.3, 0.65] },
    ],
  },
  {
    id: 'C04',
    name: 'Interlace',
    description:
      'Inspired by bright interlocking guitar lines in highlife, soukous and Latin pop. A clean voice feeds separate short and offset echoes; leave space between phrases.',
    categories: ['Clean', 'Highlife', 'Latin pop'],
    genres: ['Clean', 'Pop'],
    engine: 'hybrid',
    complexity: 'layered',
    inspiration:
      'Bright interlocking guitar lines from 1970s and 1980s highlife, soukous and Latin pop: a clean amp and two short echoes that answer each other.',
    performance:
      'Dry is the bare line. Interlock adds the short echo so the repeats fall between your notes, Width brings in the offset chorused echo, and Lead uses both echoes with the level lift.',
    before: [nam('clean')],
    voices: [
      voice('Dry'),
      voice('Short', echoAt(0.12)),
      voice('Offset', echoAt(0.23), chorus()),
    ],
    after: [room()],
    scenes: [
      { name: 'Dry', mix: [0.8, 0, 0] },
      { name: 'Interlock', mix: [0.8, 0.2, 0] },
      { name: 'Width', mix: [0.75, 0.1, 0.2] },
      { name: 'Lead', mix: [0.8, 0.15, 0.2], level: 1.12 },
    ],
  },
  {
    id: 'R02',
    name: 'Dust Road',
    description:
      'Inspired by repeating desert-blues lines and raw roots guitar. Filtered grit precedes one crunch voice, with a dark echo for sustained phrases.',
    categories: ['Roots', 'Desert blues', 'Blues'],
    genres: ['Blues', 'Edge of breakup'],
    engine: 'hybrid',
    complexity: 'layered',
    inspiration:
      'Repeating desert-blues lines and raw roots guitar: a small crunch amp, filtered grit and a dark echo.',
    performance:
      'Touch is a light overdrive into the amp. Grit darkens the signal into a fuzz for drones, Sustain adds the echo for long phrases, and Forward is the grit voice a little louder.',
    before: [],
    voices: [
      voice('Touch'),
      voice(
        'Grit',
        drive(),
        fx('Invada Low Pass Filter (stereo)', { freq: 4200 }),
      ),
      voice('Sustain', fx('GxBigMuffPi')),
    ],
    after: [nam('crunch'), echo(0.18)],
    scenes: selections(['Touch', 'Grit', 'Sustain', 'Forward']),
  },
  {
    id: 'R03',
    name: 'Coastline',
    description:
      'Inspired by rockabilly slap and country tremolo. The splash uses a short room, not a spring-reverb emulation; choose a bright clean capture.',
    categories: ['Country', 'Rockabilly', 'Surf'],
    genres: ['Country', 'Clean'],
    engine: 'hybrid',
    complexity: 'simple',
    inspiration:
      'Rockabilly slap and country tremolo of the 1950s and early 1960s: a bright clean amp with a short echo and a splashy room.',
    performance:
      'Twang is the bare clean amp. Slap adds one short repeat for picked runs, Tremolo moves to a throbbing voice for ballads, and Splash mixes the slap and the room for surf-style chords.',
    before: [nam('clean')],
    voices: [
      voice('Twang'),
      voice('Slap', echoAt(0.1)),
      voice(
        'Tremolo',
        fx('GxTremolo', { depth: 0.55, freq: 4.2, dry_wet: 60 }),
      ),
    ],
    after: [fx('GxReverb-Stereo', { dry_wet: 20, roomsize: 0.3, damp: 0.3 })],
    scenes: [
      { name: 'Twang', mix: [0.8, 0, 0] },
      { name: 'Slap', mix: [0.8, 0.18, 0] },
      { name: 'Tremolo', mix: [0.15, 0.1, 0.8] },
      { name: 'Splash', mix: [0.6, 0.3, 0.35] },
    ],
  },
  {
    id: 'K02',
    name: 'Short Fuse',
    description:
      'Tight punk and hard-rock rhythm with no echo. An overdrive and a filtered distortion feed one shared crunch amp, alone or stacked for the lead.',
    categories: ['Hard rock', 'Punk', 'Alternative rock'],
    genres: ['Hard rock', 'Classic rock'],
    engine: 'hybrid',
    complexity: 'simple',
    inspiration:
      'Tight punk and hard-rock rhythm of the late 1970s and 1980s: one crunch amp hit by an overdrive or a filtered distortion, with no echo.',
    performance:
      'Crunch is the amp alone for open chords. Drive adds the overdrive for riffs, Lead stacks the overdrive and the filtered distortion into the amp with the level lift, and Attack is the filtered distortion alone for sharp, cutting downstrokes.',
    before: [],
    voices: [
      voice('Crunch'),
      voice('Drive', drive()),
      voice(
        'Attack',
        fx('Invada High Pass Filter (stereo)', { freq: 110 }),
        fx('GxRat'),
      ),
    ],
    after: [nam('crunch')],
    scenes: [
      { name: 'Crunch', mix: [1, 0, 0] },
      { name: 'Drive', mix: [0, 1, 0] },
      { name: 'Lead', mix: [0, 0.7, 0.6], level: 1.2 },
      { name: 'Attack', mix: [0, 0, 1] },
    ],
  },
  {
    id: 'K03',
    name: 'Chrome Night',
    description:
      'Inspired by wide eighties clean and lead contrasts. Clean chorus and a driven NAM voice share an echo; check the chosen captures together in mono.',
    categories: ['Pop', 'Fusion', 'Progressive rock'],
    genres: ['Pop', 'Progressive'],
    engine: 'hybrid',
    complexity: 'layered',
    inspiration:
      'Wide 1980s pop-rock contrasts: a chorused clean amp for verses and a driven amp with echo for choruses and solos.',
    performance:
      'Clean is the dry clean amp. Chorus widens it for arpeggios, Rhythm switches to the driven amp, and Wide lead keeps the driven amp in front with a little chorused clean under it and the level lift.',
    before: [],
    voices: [
      voice('Clean', nam('clean')),
      voice('Chorus', nam('clean'), chorus()),
      voice('Rhythm', drive(), nam('crunch')),
    ],
    after: [echo(0.2), room()],
    scenes: [
      { name: 'Clean', mix: [0.8, 0, 0] },
      { name: 'Chorus', mix: [0, 0.8, 0] },
      { name: 'Rhythm', mix: [0, 0, 0.8] },
      { name: 'Wide lead', mix: [0, 0.2, 0.7], level: 1.12 },
    ],
  },
  {
    id: 'K04',
    name: 'Long Arc',
    description:
      'Inspired by psychedelic sustained leads. Fuzz feeds a shared crunch voice; a separate rotary-coloured branch offers movement without changing the echo history.',
    categories: ['Psychedelic rock', 'Blues rock', 'Fusion'],
    genres: ['Classic rock', 'Blues'],
    engine: 'hybrid',
    complexity: 'layered',
    inspiration:
      'Psychedelic sustained leads of the late 1960s and 1970s: fuzz into a cranked amp, a rotary speaker and a long echo.',
    performance:
      'Edge is the amp alone. Fuzz is the long-sustain voice with a short echo, Echo lead is the fuzz with the level lift and long repeats, and Rotary puts a driven sound through a slow rotary speaker for chords.',
    before: [],
    voices: [
      voice('Edge'),
      voice('Fuzz', fx('GxBigMuffPi')),
      voice('Rotary', drive(), rotary(0.18)),
    ],
    after: [nam('crunch'), keyed('echo', echo(0.15)), room()],
    scenes: coreScenes(
      ['Edge', [1, 0, 0]],
      ['Fuzz', [0, 1, 0]],
      [
        'Echo lead',
        [0, 1, 0],
        leadLift,
        { echo: { fx_mix: 0.38, feedback: 0.55 } },
      ],
      ['Rotary', [0, 0, 1], 1, { echo: { fx_mix: 0.22 } }],
    ),
  },
  {
    id: 'H02',
    name: 'Low Gravity',
    description:
      'Inspired by low-tuned modern heavy rhythm. Downshift is minus two semitones before a shared high-gain voice; it adds processing delay and does not physically retune the strings.',
    categories: ['Detuned', 'Djent', 'Modern metal'],
    genres: ['Modern metal'],
    techniques: ['Detuned'],
    engine: 'hybrid',
    complexity: 'layered',
    inspiration:
      'Low-tuned heavy rhythm of the 2000s and 2010s: a high-gain amp fed by a pitch block that drops the guitar two semitones.',
    performance:
      'Native tuning is the amp at pitch. Downshift plays the same amp two semitones lower with a boost, Lead pushes that boost harder with the level lift, and Atmosphere puts a long hall before the amp for a washed, downshifted break.',
    before: [],
    voices: [
      voice('Native tuning'),
      voice(
        'Downshift',
        pitch(-2),
        fx('Invada High Pass Filter (stereo)', { freq: 75 }),
        keyed('boost', drive()),
      ),
      voice('Atmosphere', pitch(-2), hall(100, 4)),
    ],
    after: [nam('heavy')],
    scenes: coreScenes(
      ['Native tuning', [1, 0, 0]],
      ['Downshift', [0, 1, 0]],
      ['Lead', [0, 1, 0], leadLift, { boost: { fslider2_: 0.5 } }],
      ['Atmosphere', [0, 0, 1]],
    ),
  },
  {
    id: 'H03',
    name: 'Ash Field',
    description:
      'Inspired by doom and stoner-rock fuzz. A sub-octave branch and a restrained long space sit around one heavy capture; watch low-frequency headroom.',
    categories: ['Doom', 'Stoner', 'Sludge'],
    genres: ['Modern metal', 'Hard rock'],
    engine: 'hybrid',
    complexity: 'layered',
    inspiration:
      'Doom and stoner-rock fuzz of the 1990s: a slow, heavy amp with a fuzz in front, an octave below and a long dark space.',
    performance:
      'Grit is the driven amp for open riffs. Fuzz is the full wall, Low texture adds the octave-down branch under it, and Drone leans further on the low branch and the hall for sustained notes.',
    before: [],
    voices: [
      voice('Grit', drive()),
      voice('Fuzz', fx('GxBigMuffPi')),
      voice(
        'Low texture',
        pitch(-12),
        fx('GxBigMuffPi'),
        fx('Invada High Pass Filter (stereo)', { freq: 45 }),
      ),
    ],
    after: [nam('heavy'), hall(100, 3)],
    scenes: [
      { name: 'Grit', mix: [0.8, 0, 0] },
      { name: 'Fuzz', mix: [0, 0.7, 0] },
      { name: 'Low texture', mix: [0, 0.55, 0.15] },
      { name: 'Drone', mix: [0, 0.4, 0.3] },
    ],
  },
  {
    id: 'H04',
    name: 'Glass and Teeth',
    description:
      'Inspired by post-hardcore clean-to-heavy contrasts. Three independently prepared NAM voices feed a common room. This is a demanding preset: match the selected captures before playing.',
    categories: ['Post-hardcore', 'Progressive metal', 'Alternative rock'],
    genres: ['Modern metal', 'Progressive'],
    engine: 'hybrid',
    complexity: 'layered',
    inspiration:
      'Post-hardcore clean-to-heavy contrasts of the 2000s: a chorused clean amp, a crunch amp and a high-gain amp kept ready together.',
    performance:
      'Glass is the chorused clean for verses. Crunch is the mid-gain amp for the lift, Teeth is the high-gain amp for the chorus, and Lead keeps the high-gain amp with a trace of clean for clarity and the level lift.',
    before: [],
    voices: [
      voice('Glass', nam('clean'), chorus()),
      voice('Crunch', nam('crunch')),
      voice('Teeth', nam('heavy')),
    ],
    after: [room()],
    scenes: [
      { name: 'Glass', mix: [0.8, 0, 0] },
      { name: 'Crunch', mix: [0, 0.8, 0] },
      { name: 'Teeth', mix: [0, 0, 0.8] },
      { name: 'Lead', mix: [0.12, 0, 0.8], level: 1.12 },
    ],
  },
  {
    id: 'B01',
    name: 'Foundation',
    description:
      'Inspired by supportive soul, jazz and pop bass. One bass NAM voice feeds rounded, clear and compressed branches. Set levels with an actual bass before relying on the pick scene.',
    categories: ['Bass', 'Soul', 'Jazz'],
    genres: ['Bass', 'Jazz'],
    engine: 'hybrid',
    complexity: 'layered',
    inspiration:
      'Supportive soul, jazz and pop bass from the 1960s to the 1980s: one warm bass amp shaped three ways.',
    performance:
      'Round is the darkest voice for ballads. Finger is the plain amp for everyday fingerstyle, Forward is the compressed pick voice with the level lift for picked lines and fills, and Muted closes the filter right down for a thumb-muted, dub-style part.',
    before: [nam('bass')],
    voices: [
      voice(
        'Round',
        keyed('round', fx('Invada Low Pass Filter (stereo)', { freq: 1800 })),
      ),
      voice('Finger'),
      voice(
        'Pick',
        compressor(),
        fx('Invada Low Pass Filter (stereo)', { freq: 4200 }),
      ),
    ],
    after: [fx('Invada High Pass Filter (stereo)', { freq: 30 })],
    scenes: coreScenes(
      ['Round', [1, 0, 0]],
      ['Finger', [0, 1, 0]],
      ['Forward', [0, 0, 1], leadLift],
      // A darker filter sounds quieter: a small trim keeps it level.
      ['Muted', [1, 0, 0], 1.06, { round: { freq: 900 } }],
    ),
  },
  {
    id: 'B03',
    name: 'Elastic',
    description:
      'Inspired by percussive funk and disco bass. Envelope and octave voices respond to single-note playing; preserve a clean foundation when adding the octave.',
    categories: ['Bass', 'Funk', 'Disco'],
    genres: ['Bass', 'Funk'],
    engine: 'hybrid',
    complexity: 'simple',
    inspiration:
      'Percussive funk and disco bass of the 1970s: a punchy bass amp, an envelope filter and a sub octave.',
    performance:
      'Punch is the clean bass amp. Envelope blends in the filter for bouncing lines, Octave adds the sub under single notes, and Lead mixes filter and sub with the level lift.',
    before: [nam('bass')],
    voices: [
      voice('Punch'),
      voice('Envelope', fx('GxAutoWah')),
      voice('Octave', sub(0.45)),
    ],
    after: [],
    scenes: [
      { name: 'Punch', mix: [0.8, 0, 0] },
      { name: 'Envelope', mix: [0.25, 0.6, 0] },
      { name: 'Octave', mix: [0.65, 0, 0.25] },
      { name: 'Lead', mix: [0.2, 0.6, 0.15], level: 1.12 },
    ],
  },
  {
    id: 'B04',
    name: 'Substation',
    description:
      'Inspired by dub and electronic bass production. Clean lows, a generated sub and filtered grit share a protective high-pass. Sub tracking needs clear single notes.',
    categories: ['Bass', 'Dub', 'Electronic'],
    genres: ['Bass', 'Experimental'],
    engine: 'hybrid',
    complexity: 'layered',
    inspiration:
      'Dub and electronic bass production from the 1970s to the 1990s: clean lows, a generated sub and a filtered, gritty layer.',
    performance:
      'Deep clean is the darkened bass amp. Sub adds the generated octave below, Filtered swaps the sub for a gritty layer, and Grit keeps a little of both for the heaviest sections. Play clear single notes for the sub.',
    before: [nam('bass')],
    voices: [
      voice(
        'Deep clean',
        fx('Invada Low Pass Filter (stereo)', { freq: 1400 }),
      ),
      voice('Sub', sub(0.5)),
      voice(
        'Grit',
        fx('GxRat'),
        fx('Invada Low Pass Filter (stereo)', { freq: 900 }),
      ),
    ],
    after: [fx('Invada High Pass Filter (stereo)', { freq: 30 })],
    scenes: [
      { name: 'Deep clean', mix: [0.8, 0, 0] },
      { name: 'Sub', mix: [0.7, 0.2, 0] },
      { name: 'Filtered', mix: [0.5, 0, 0.25] },
      { name: 'Grit', mix: [0.5, 0.1, 0.3] },
    ],
  },
  {
    id: 'A02',
    name: 'Soft Ruin',
    description:
      'Inspired by shoegaze reverb-before-drive textures. The reverse branch and a long hall feed fuzz independently; their returns keep ringing when a scene send closes.',
    categories: ['Shoegaze', 'Noise rock', 'Ambient'],
    genres: ['Ambient', 'Post-rock'],
    engine: 'lv2',
    complexity: 'layered',
    inspiration:
      'Shoegaze textures of the early 1990s: reverb and reversed echoes fed into fuzz rather than after it.',
    performance:
      'Dry edge is a light overdrive. Haze adds the hall-into-fuzz branch, Reverse swaps it for the reversed branch, and Wall opens both under the dry sound.',
    before: [],
    voices: [
      voice('Dry edge', drive()),
      voice('Haze', hall(0, 4), fx('GxBigMuffPi')),
      voice('Reverse', reverse(0.75), fx('GxRat')),
    ],
    after: [fx('Invada Low Pass Filter (stereo)', { freq: 5200 })],
    scenes: [
      { name: 'Dry edge', mix: [0.7, 0, 0] },
      { name: 'Haze', mix: [0.5, 0.2, 0] },
      { name: 'Reverse', mix: [0.45, 0, 0.25] },
      { name: 'Wall', mix: [0.4, 0.18, 0.2] },
    ],
  },
  {
    id: 'A03',
    name: 'Orbit',
    description:
      'Inspired by interlocking art-rock and ambient echoes. Two distinct echo times create a pattern; times are fixed, not host-tempo synchronized.',
    categories: ['Art rock', 'Math rock', 'Ambient'],
    genres: ['Progressive', 'Ambient'],
    engine: 'lv2',
    complexity: 'simple',
    inspiration:
      'Interlocking art-rock and ambient echoes of the late 1970s and 1980s: two fixed echo times that build a pattern from single notes.',
    performance:
      'Single tap is the guitar with one echo. Interlock adds the second echo time so the repeats weave, Wide leans on the chorused second echo, and Wash drops the dry guitar back behind both echoes and the hall.',
    before: [],
    voices: [
      voice('Direct'),
      voice('Tap A', echoAt(0.28)),
      voice('Tap B', echoAt(0.42), chorus()),
    ],
    after: [hall(100, 2.5)],
    scenes: [
      { name: 'Single tap', mix: [0.8, 0.22, 0] },
      { name: 'Interlock', mix: [0.8, 0.2, 0.18] },
      { name: 'Wide', mix: [0.65, 0.12, 0.35] },
      { name: 'Wash', mix: [0.35, 0.3, 0.35] },
    ],
  },
  {
    id: 'S02',
    name: 'Rotor Choir',
    description:
      'Inspired by organ-like octave and rotary textures. Octave voices remain separate from your dry attack. Pitch processing adds delay; this does not generate a tracked polyphonic synthesizer.',
    categories: ['Guitar synth', 'Psychedelic', 'Gospel'],
    genres: ['Synth', 'Experimental'],
    techniques: ['Guitar synth'],
    engine: 'lv2',
    complexity: 'layered',
    inspiration:
      'Organ-like octave and rotary textures from 1960s and 1970s rock: octave voices through a spinning speaker.',
    performance:
      'Dry blend is mostly guitar with a hint of the octave-up rotor. Octave brings that voice level with the guitar, Slow rotor puts it in front at the slow speed for chords, and Fast rotor switches to the fast speed for lifts.',
    before: [],
    voices: [
      voice('Dry'),
      voice('Slow rotor', pitch(12), rotary(0.15)),
      voice('Fast rotor', pitch(12), rotary(0.85)),
    ],
    after: [room()],
    scenes: [
      { name: 'Dry blend', mix: [0.8, 0.1, 0] },
      { name: 'Octave', mix: [0.45, 0.4, 0] },
      { name: 'Slow rotor', mix: [0.25, 0.65, 0] },
      { name: 'Fast rotor', mix: [0.25, 0, 0.65] },
    ],
  },
  {
    id: 'S03',
    name: 'Glass Steps',
    description:
      'Inspired by percussive electronic sound design. An octave-up reverse branch and a metallic ring branch contrast with the clear attack; let the reverse buffer fill before judging its onset.',
    categories: ['Electronic', 'Experimental', 'Guitar synth'],
    genres: ['Synth', 'Experimental'],
    techniques: ['Guitar synth'],
    engine: 'lv2',
    complexity: 'simple',
    inspiration:
      'Percussive electronic sound design of the 1980s and 1990s: an octave-up reversed layer and a metallic ring-modulated layer around a clear attack.',
    performance:
      'Dry is the plain guitar in a room. Octave wash adds the reversed octave quietly, Reverse puts it in front for backwards phrases, and Metal mixes in the ring-modulated layer for clangorous hits.',
    before: [],
    voices: [
      voice('Dry'),
      voice('Reverse octave', pitch(12), reverse(0.4)),
      voice('Ring', fx('MDA RingMod', { freq: 0.04, feedback: 0.1 })),
    ],
    after: [room()],
    scenes: [
      { name: 'Dry', mix: [0.8, 0, 0] },
      { name: 'Octave wash', mix: [0.6, 0.25, 0] },
      { name: 'Reverse', mix: [0.2, 0.6, 0] },
      { name: 'Metal', mix: [0.4, 0.15, 0.3] },
    ],
  },
  {
    id: 'S04',
    name: 'Low Lantern',
    description:
      'Inspired by guitar-to-bass and electronic low voices. Play clear single notes for the sub generator. Dry attack, filtered sub and dirty sub can be mixed independently.',
    categories: ['Guitar synth', 'Electronic', 'Bass'],
    genres: ['Synth', 'Bass'],
    techniques: ['Guitar synth'],
    engine: 'lv2',
    complexity: 'layered',
    inspiration:
      'Guitar-as-bass and electronic low voices: a tracked sub, a filtered sub and a dirty sub under the dry attack.',
    performance:
      'Dry mix is the guitar with a little sub. Sub puts the generated low voice in front, Filtered darkens it further, and Dirty adds the driven sub for a growl. Play clear single notes.',
    before: [],
    voices: [
      voice('Dry'),
      voice(
        'Sub',
        sub(0.6),
        fx('Invada Low Pass Filter (stereo)', { freq: 650 }),
      ),
      voice(
        'Dirty',
        sub(0.5),
        drive(),
        fx('Invada Low Pass Filter (stereo)', { freq: 1800 }),
      ),
    ],
    after: [fx('Invada High Pass Filter (stereo)', { freq: 35 })],
    scenes: [
      { name: 'Dry mix', mix: [0.7, 0.15, 0] },
      { name: 'Sub', mix: [0.25, 0.6, 0] },
      { name: 'Filtered', mix: [0.1, 0.75, 0] },
      { name: 'Dirty', mix: [0.2, 0.3, 0.3] },
    ],
  },
  {
    id: 'X01',
    name: 'Small Hours',
    description:
      'Inspired by worn tape and bedroom-pop guitar. Tape movement and bandwidth change the texture without adding deliberate hiss. One clean NAM voice remains shared.',
    categories: ['Lo-fi', 'Bedroom pop', 'Alternative'],
    genres: ['Lo-fi', 'Pop'],
    engine: 'hybrid',
    complexity: 'layered',
    inspiration:
      'Worn-tape bedroom pop and lo-fi guitar of the 2000s and 2010s: a clean amp through tape wobble and a narrowed band.',
    performance:
      'Clear is the clean amp with its echo. Worn adds tape movement and saturation, Forward is the worn voice with the level lift and more echo for a melody, and Narrow cuts the lows and highs for a small-speaker sound.',
    before: [nam('clean')],
    voices: [
      voice('Clear'),
      voice('Worn', tape()),
      voice(
        'Narrow',
        tape(),
        fx('Invada High Pass Filter (stereo)', { freq: 350 }),
        fx('Invada Low Pass Filter (stereo)', { freq: 2400 }),
      ),
    ],
    after: [keyed('echo', echo(0.12))],
    scenes: coreScenes(
      ['Clear', [1, 0, 0]],
      ['Worn', [0, 1, 0]],
      ['Forward', [0, 1, 0], leadLift, { echo: { fx_mix: 0.24 } }],
      ['Narrow', [0, 0, 1]],
    ),
  },
  {
    id: 'X02',
    name: 'Broken Radio',
    description:
      'Inspired by band-limited industrial textures. Degradation and ring modulation sit beside a narrow dry voice. The Clear scene stops new effect sends while existing returns drain.',
    categories: ['Industrial', 'Experimental', 'Lo-fi'],
    genres: ['Experimental', 'Lo-fi'],
    engine: 'lv2',
    complexity: 'simple',
    inspiration:
      'Band-limited industrial textures of the 1980s and 1990s: a narrow voice, bit reduction and ring modulation.',
    performance:
      'Narrow is the band-limited dry sound. Crush adds bit reduction, Ring adds the ring modulator, and Clear returns to the narrow voice while the effect tails drain.',
    before: [
      fx('Invada High Pass Filter (stereo)', { freq: 300 }),
      fx('Invada Low Pass Filter (stereo)', { freq: 3200 }),
    ],
    voices: [
      voice('Narrow'),
      voice(
        'Crush',
        fx('MDA Degrade', {
          quant: 0.35,
          rate: 0.4,
          headroom: 0.85,
          output: 0.4,
        }),
      ),
      voice('Ring', fx('MDA RingMod', { freq: 0.11, feedback: 0.15 })),
    ],
    after: [],
    scenes: [
      { name: 'Narrow', mix: [0.8, 0, 0] },
      { name: 'Crush', mix: [0.3, 0.5, 0] },
      { name: 'Ring', mix: [0.3, 0, 0.45] },
      { name: 'Clear', mix: [0.8, 0, 0] },
    ],
  },
  {
    id: 'X04',
    name: 'Held Light',
    description:
      'A held cinematic harmony above clear live notes. Choosing a scene freezes the chord you are playing in one of two held voices: one rises an octave, one stays dark.',
    categories: ['Hold', 'Ambient', 'Cinematic'],
    genres: ['Ambient', 'Experimental'],
    techniques: ['Hold', 'Parallel routing', 'Scene settings'],
    engine: 'lv2',
    complexity: 'layered',
    inspiration:
      'Cinematic held harmonies from film scores and 1980s ambient records: a chord frozen above clear live notes.',
    performance:
      'Live is the guitar alone. Play a chord, then choose Rise to hold it an octave up in a long hall, or Dark to hold it low and filtered; keep playing over it. Both holds the chord in both voices. Going back to Live lets the hold go.',
    // Routed, so both Hold blocks always hear the guitar and a scene can
    // freeze what was just played.
    topology: 'routed',
    before: [],
    voices: [],
    after: [],
    route: [
      {
        paths: [
          { name: 'Live', steps: [] },
          {
            name: 'Rise',
            steps: [keyed('rise', held()), pitch(12), hall(0, 5)],
          },
          {
            name: 'Dark',
            steps: [
              keyed('dark', held()),
              fx('Invada Low Pass Filter (stereo)', { freq: 1800 }),
              hall(0, 5),
            ],
          },
        ],
      },
    ],
    scenes: [
      { name: 'Live', mix: [0.8, 0, 0] },
      { name: 'Rise', mix: [0.8, 0.45, 0], controls: { rise: { hold: 1 } } },
      { name: 'Dark', mix: [0.8, 0, 0.45], controls: { dark: { hold: 1 } } },
      {
        name: 'Both',
        mix: [0.6, 0.3, 0.3],
        controls: { rise: { hold: 1 }, dark: { hold: 1 } },
      },
    ],
  },
  {
    id: 'C05',
    name: 'Studio Glass',
    description:
      'Inspired by polished pop and fingerstyle sessions. x42 compression keeps the shared clean NAM voice even; FOMP chorus and Dragonfly reflections add space without a long wash.',
    categories: ['Clean', 'Pop', 'Fingerstyle'],
    genres: ['Clean', 'Pop'],
    techniques: ['Fingerstyle'],
    engine: 'hybrid',
    complexity: 'layered',
    inspiration:
      'Polished pop and fingerstyle sessions of the 1980s and 1990s: an even, compressed clean amp with a soft chorus and short reflections.',
    performance:
      'Close is the compressed clean amp. Silk adds a slow chorus for arpeggios, Pulse adds a slow phaser for held chords, and Lead is the chorus voice a little louder.',
    before: [nam('clean'), studioComp()],
    voices: [
      voice('Close'),
      voice('Silk', silk()),
      voice('Pulse', orbit(0.22, 4)),
    ],
    after: [
      fx('Dragonfly Early Reflections', {
        dry_level: 100,
        early_level: 15,
        size: 16,
        low_cut: 120,
        high_cut: 7000,
      }),
    ],
    scenes: selections(['Close', 'Silk', 'Pulse', 'Lead']),
  },
  {
    id: 'B05',
    name: 'Rubber Pocket',
    description:
      'Inspired by elastic funk bass. x42 catches peaks before FOMP auto-wah; a shared bass NAM voice gives the dry, envelope and phaser scenes the same foundation. Start with single notes and adjust wah drive to your pickups.',
    categories: ['Bass', 'Funk', 'Envelope'],
    genres: ['Bass', 'Funk'],
    techniques: ['Envelope'],
    engine: 'hybrid',
    complexity: 'simple',
    inspiration:
      'Elastic funk bass of the 1970s: peak-controlled bass into an auto-wah or a phaser, then one bass amp.',
    performance:
      'Pocket is the compressed bass into the amp. Envelope adds the auto-wah for bouncing single-note lines, Accent opens the wah wider with the level lift for fills, and Motion swaps it for a slow phaser.',
    before: [studioComp(-22)],
    voices: [
      voice('Pocket'),
      voice(
        'Envelope',
        keyed(
          'wah',
          fx('FOMP Auto-wah', {
            drive: 3,
            decay: 0.22,
            range: 0.65,
            freq: 0.35,
            mix: 0.6,
          }),
        ),
      ),
      voice('Motion', orbit(0.4, 4)),
    ],
    after: [nam('bass')],
    scenes: coreScenes(
      ['Pocket', [1, 0, 0]],
      ['Envelope', [0, 1, 0]],
      ['Accent', [0, 1, 0], leadLift, { wah: { range: 0.85, mix: 0.75 } }],
      ['Motion', [0, 0, 1]],
    ),
  },
  {
    id: 'K05',
    name: 'Liquid Chrome',
    description:
      'Inspired by psychedelic rock and new-wave rhythm. A shared crunch NAM voice feeds FOMP chorus or its six-stage LFO phaser, with a short Dragonfly reflection pattern behind the whole instrument.',
    categories: ['Rock', 'Psychedelic', 'New wave'],
    genres: ['Classic rock', 'Pop'],
    engine: 'hybrid',
    complexity: 'simple',
    inspiration:
      'Psychedelic rock and new-wave rhythm from the late 1960s to the early 1980s: a crunch amp through a liquid chorus or a six-stage phaser.',
    performance:
      'Crunch is the amp with short reflections. Liquid adds the chorus for arpeggios, Lead is the chorus voice with the level lift and stronger reflections, and Chrome swaps it for the phaser on held chords.',
    before: [nam('crunch')],
    voices: [
      voice('Crunch'),
      voice('Liquid', silk()),
      voice('Chrome', orbit(0.32, 6)),
    ],
    after: [keyed('room', flyRoom())],
    scenes: coreScenes(
      ['Crunch', [1, 0, 0]],
      ['Liquid', [0, 1, 0]],
      ['Lead', [0, 1, 0], leadLift, { room: { early_level: 32 } }],
      ['Chrome', [0, 0, 1]],
    ),
  },
  {
    id: 'A05',
    name: 'Glass Atrium',
    description:
      'Inspired by spacious post-rock. Effect-only: keep the direct attack, add a rhythmic delay or a soft FOMP chorus, and let the shared Dragonfly Hall ring through scene changes.',
    categories: ['Ambient', 'Post-rock', 'Hall'],
    genres: ['Ambient', 'Post-rock'],
    techniques: ['Hall'],
    engine: 'lv2',
    complexity: 'simple',
    inspiration:
      'Spacious post-rock of the 2000s: a direct guitar, a rhythmic echo, a soft chorus and one long hall.',
    performance:
      'Direct is the guitar and hall. Echo adds rhythmic repeats, Drift adds a slow chorus, and Lift is the echo voice a little louder.',
    before: [],
    voices: [
      voice('Direct'),
      voice('Echo', echo(0.28)),
      voice('Drift', silk()),
    ],
    after: [flyHall(5, 27)],
    scenes: selections(['Direct', 'Echo', 'Drift', 'Lift']),
  },
  {
    id: 'A06',
    name: 'Blue Hour',
    description:
      'Inspired by close, late-night neo-soul. Effect-only: x42 compression, a soft FOMP chorus or a slow tremolo, and compact Dragonfly early reflections. Use your own amp voice before this preset if desired.',
    categories: ['Neo-soul', 'Ambient', 'Room'],
    genres: ['Ambient', 'Clean'],
    techniques: ['Room'],
    engine: 'lv2',
    complexity: 'simple',
    inspiration:
      'Close, late-night neo-soul guitar of the 1990s and 2000s: an even, compressed sound with a soft chorus or a slow tremolo in a small room.',
    performance:
      'Close is the compressed dry sound. Silk adds the chorus for chords, Lift is the chorus voice with the level lift and stronger reflections for melody lines, and Pulse moves to the slow tremolo in a larger room for sparse parts.',
    before: [studioComp(-26)],
    voices: [
      voice('Close'),
      voice('Silk', silk()),
      voice('Pulse', fx('GxTremolo', { depth: 0.2, freq: 1.7, dry_wet: 60 })),
    ],
    after: [keyed('room', flyRoom())],
    scenes: coreScenes(
      ['Close', [1, 0, 0]],
      ['Silk', [0, 1, 0]],
      ['Lift', [0, 1, 0], leadLift, { room: { early_level: 32 } }],
      ['Pulse', [0, 0, 1], 1.55, { room: { early_level: 30, size: 24 } }],
    ),
  },
  {
    id: 'X05',
    name: 'Prism Orbit',
    description:
      'Experimental effect-only sound: FOMP phasing, an octave-up voice and a long Dragonfly Hall. Move between slow orbit, bright shards and a blended cloud; sparse notes leave room for the tails.',
    categories: ['Experimental', 'Ambient', 'Pitch'],
    genres: ['Experimental', 'Ambient'],
    techniques: ['Pitch'],
    engine: 'lv2',
    complexity: 'simple',
    inspiration:
      'Slow, phased space-rock textures of the 1970s: a phaser, an octave-up voice and a very long hall.',
    performance:
      'Anchor is the dry guitar in the hall. Orbit blends in the slow phaser, Shards adds the bright octave above, and Cloud mixes all three for sparse, sustained notes.',
    before: [],
    voices: [
      voice('Anchor'),
      voice('Orbit', orbit(0.15, 12)),
      voice('Shards', pitch(12), orbit(0.7, 8)),
    ],
    after: [flyHall(7, 30)],
    scenes: [
      { name: 'Anchor', mix: [0.8, 0, 0] },
      { name: 'Orbit', mix: [0.45, 0.45, 0] },
      { name: 'Shards', mix: [0.5, 0, 0.25] },
      { name: 'Cloud', mix: [0.35, 0.3, 0.2] },
    ],
  },
  {
    id: 'X06',
    name: 'Rubber Bloom',
    description:
      'Experimental effect-only instrument: FOMP auto-wah follows your attack while a Hold voice blooms through chorus. Play a chord, choose Bloom or Both to freeze it, then play short notes over it.',
    categories: ['Experimental', 'Hold', 'Envelope'],
    genres: ['Experimental', 'Ambient'],
    techniques: ['Hold', 'Envelope', 'Parallel routing', 'Scene settings'],
    engine: 'lv2',
    complexity: 'simple',
    inspiration:
      'Experimental studio guitar of the 1970s and 1980s: an auto-wah that follows the pick, played over a frozen, chorused chord.',
    performance:
      'Live is the plain guitar. Rubber is the auto-wah voice for short notes. Play a chord and choose Bloom to hold it under the dry guitar, or Both to hold it under the auto-wah. Going back to Live or Rubber lets the hold go.',
    topology: 'routed',
    before: [],
    voices: [],
    after: [flyRoom()],
    route: [
      {
        paths: [
          { name: 'Live', steps: [] },
          {
            name: 'Rubber',
            steps: [
              fx('FOMP Auto-wah', {
                drive: 6,
                decay: 0.4,
                range: 0.8,
                freq: 0.45,
                mix: 0.8,
              }),
            ],
          },
          { name: 'Bloom', steps: [keyed('bloom', held()), silk()] },
        ],
      },
    ],
    scenes: [
      { name: 'Live', mix: [0.8, 0, 0] },
      { name: 'Rubber', mix: [0, 0.8, 0] },
      { name: 'Bloom', mix: [0.65, 0, 0.4], controls: { bloom: { hold: 1 } } },
      { name: 'Both', mix: [0, 0.65, 0.35], controls: { bloom: { hold: 1 } } },
    ],
  },
  {
    id: 'S05',
    name: 'Velvet Ensemble',
    description:
      'Inspired by string-machine ensembles. Effect-only: FOMP chorus softens an octave-down or unshifted voice before a shared Dragonfly early-reflection space. For the low scene, play single notes and let the attack settle.',
    categories: ['Synth', 'Ensemble', 'Pitch'],
    genres: ['Synth', 'Ambient'],
    techniques: ['Pitch', 'Ensemble'],
    engine: 'lv2',
    complexity: 'layered',
    inspiration:
      'String-machine ensembles of the 1970s: a soft, chorused pad with an octave below.',
    performance:
      'Plain is the compressed guitar. Velvet is the chorused ensemble voice for chords, Low adds the octave-down layer under single notes, and Ensemble mixes all three for the widest pad.',
    before: [studioComp(-24)],
    voices: [
      voice('Plain'),
      voice('Velvet', silk()),
      voice('Low', pitch(-12), silk()),
    ],
    after: [flyRoom()],
    scenes: [
      { name: 'Plain', mix: [0.8, 0, 0] },
      { name: 'Velvet', mix: [0, 0.8, 0] },
      { name: 'Low', mix: [0.5, 0, 0.3] },
      { name: 'Ensemble', mix: [0.2, 0.4, 0.25] },
    ],
  },
  {
    id: 'X07',
    name: 'Cascade Engine',
    description:
      'Experimental long serial chain: compression and a clean whole-rig NAM feed drive, a second crunch whole-rig NAM, modulation, echo and hall. This deliberately stacks complete captures; it is not a separate amp/cab/IR claim. Start quietly and use Levels before raising Master Level.',
    categories: ['Experimental', 'Dual NAM', 'Serial chain'],
    genres: ['Experimental', 'Edge of breakup'],
    techniques: ['Serial chain', 'Dual amp'],
    engine: 'hybrid',
    complexity: 'complex',
    inspiration:
      'Studio experiments with one amp recorded through another: a clean rig feeding a drive and a second, dirtier rig.',
    performance:
      'One ordered chain with no scenes: compression, a clean rig, drive, a crunch rig, chorus, phaser, echo and hall. Start quietly and set levels before turning up.',
    topology: 'serial',
    before: [studioComp(-26), nam('clean')],
    voices: [
      voice('Serial chain', drive(), nam('crunch'), silk(), orbit(0.2, 6)),
    ],
    after: [echo(0.14), flyHall(3.5, 18)],
    scenes: [],
  },
  {
    id: 'H06',
    name: 'Pressure Vessel',
    description:
      'Experimental high-gain serial stack: a tight filter, overdrive and fuzz push one heavy whole-rig NAM, followed by phasing, bandwidth control and compact reflections. This is intentionally demanding and should be level-matched before audition.',
    categories: ['Experimental', 'Heavy', 'Serial chain'],
    genres: ['Modern metal', 'Experimental'],
    techniques: ['Serial chain'],
    engine: 'hybrid',
    complexity: 'complex',
    inspiration:
      'Stacked-gain experiments from 1990s and 2000s heavy records: a filter, an overdrive and a fuzz in front of a high-gain rig.',
    performance:
      'One ordered chain with no scenes: low cut, overdrive, fuzz, a heavy rig, phaser, top cut and short reflections. Match its level against your other presets before using it.',
    topology: 'serial',
    before: [
      fx('Invada High Pass Filter (stereo)', { freq: 85 }),
      drive(),
      fx('GxBigMuffPi'),
      nam('heavy'),
    ],
    voices: [voice('Serial chain', orbit(0.18, 4))],
    after: [fx('Invada Low Pass Filter (stereo)', { freq: 6800 }), flyRoom()],
    scenes: [],
  },
  {
    id: 'X08',
    name: 'Night Conveyor',
    description:
      'Experimental effect-only chain: compression, phasing, a fifth-up pitch voice, reverse delay, chorus, dub echo and a long hall process the same path in order. Scenes change the settings of the reverse delay, the echo and the hall. Sparse single notes work best.',
    categories: ['Experimental', 'Ambient', 'Serial chain'],
    genres: ['Ambient', 'Experimental'],
    techniques: ['Serial chain', 'Scene settings'],
    engine: 'lv2',
    complexity: 'complex',
    inspiration:
      'Tape-loop and studio process music of the 1970s: one signal passed through a line of effects, each changing what the next one hears.',
    performance:
      'Conveyor is the whole chain: phaser, a fifth above, reversed notes, chorus, echo and a long hall. Forward lets the notes through the right way round with the reversed layer behind. Lead is the forward sound with more echo and the level lift. Flood stretches the hall and the repeats for a long fade. Play sparse single notes.',
    // One chain: scenes change effect settings, not a mix of voices.
    before: [studioComp(-28), keyed('phase', orbit(0.16, 8))],
    voices: [voice('Chain', pitch(7), keyed('reverse', reverse(0.42)), silk())],
    after: [keyed('echo', echo(0.18)), keyed('hall', flyHall(6, 24))],
    scenes: [
      { name: 'Conveyor', mix: [1] },
      {
        name: 'Forward',
        mix: [1],
        controls: {
          reverse: { dry_level: -3, wet_level: -18 },
          echo: { fx_mix: 0.24 },
          hall: { late_level: 18 },
        },
      },
      {
        name: 'Lead',
        mix: [1],
        level: 1.3,
        controls: {
          phase: { out_mix: 0.15 },
          reverse: { dry_level: -3, wet_level: -70 },
          echo: { fx_mix: 0.32, feedback: 0.5 },
          hall: { late_level: 16 },
        },
      },
      {
        name: 'Flood',
        mix: [1],
        controls: {
          echo: { fx_mix: 0.35, feedback: 0.62 },
          hall: { late_level: 55, decay: 9 },
        },
      },
    ],
  },
  {
    id: 'B06',
    name: 'Subcurrent',
    description:
      'Bass chain: a bass amp is peak-controlled, reinforced by a tracked sub, driven, filtered, widened and placed in a compact reflection space. Scenes change the sub level, the drive and the filter. Play clean single notes and check low-frequency headroom in Levels.',
    categories: ['Bass', 'Experimental', 'Serial chain'],
    genres: ['Bass', 'Experimental'],
    techniques: ['Serial chain', 'Scene settings'],
    engine: 'hybrid',
    complexity: 'complex',
    inspiration:
      'Dub and synth-bass production from the 1980s and 1990s: a bass amp reinforced by a tracked sub, then driven and filtered.',
    performance:
      'Clean low is the bass amp with a touch of sub and the filter open. Sub raises the tracked octave and darkens the top for held notes. Grit turns up the drive, opens the filter and adds the level lift for lines that need to cut. Dub closes the filter right down for a deep, round pulse. Play clean single notes.',
    // One chain: scenes change effect settings, not a mix of voices. The sub
    // keeps its dry signal, because the whole bass passes through it.
    before: [
      nam('bass'),
      studioComp(-24),
      keyed(
        'sub',
        fx('MDA SubSynth', { level: 0.15, dry_mix: 1, thresh: 0.35 }),
      ),
    ],
    voices: [
      voice(
        'Chain',
        keyed(
          'drive',
          fx('GxTubeScreamer', { fslider0_: -12, fslider2_: 0.1 }),
        ),
        keyed('filter', fx('Invada Low Pass Filter (stereo)', { freq: 3200 })),
        silk(),
      ),
    ],
    after: [flyRoom()],
    scenes: [
      { name: 'Clean low', mix: [1] },
      {
        name: 'Sub',
        mix: [1],
        controls: { sub: { level: 0.45 }, filter: { freq: 1800 } },
      },
      {
        name: 'Grit',
        mix: [1],
        level: 1.25,
        controls: {
          drive: { fslider0_: -15, fslider2_: 0.6 },
          filter: { freq: 4500 },
        },
      },
      {
        name: 'Dub',
        mix: [1],
        controls: { sub: { level: 0.5 }, filter: { freq: 700 } },
      },
    ],
  },
  // Parallel routing (7.26): one per genre plus synth, each with scenes that
  // mix its top-level paths. Pan, polarity and nested splits are deliberate.
  {
    id: 'P01',
    name: 'Double Parlour',
    description:
      'Blues: a clean amp panned left and a crunch amp panned right play in parallel, with a little dry signal under both. Scenes move between the two amps.',
    categories: ['Blues', 'Parallel routing'],
    genres: ['Blues', 'Clean'],
    techniques: ['Parallel routing'],
    engine: 'hybrid',
    complexity: 'complex',
    inspiration:
      'Two-amp blues recording from the 1960s onward: a clean combo and a crunch combo set either side of the room, with a little direct signal for definition.',
    performance:
      'Clean is the chorused clean amp on the left with the direct signal. Rhythm brings in the crunch amp on the right, Lead leans on the crunch amp with the level lift and no direct signal, and Wide sets both amps level for the biggest chords.',
    topology: 'routed',
    before: [],
    voices: [],
    after: [echo(0.18), flyRoom()],
    route: [
      studioComp(-24),
      {
        paths: [
          { name: 'Clean', pan: -0.5, steps: [nam('clean'), silk()] },
          { name: 'Crunch', pan: 0.5, steps: [nam('crunch')] },
          { name: 'Dry', level: 0.3, steps: [] },
        ],
      },
    ],
    scenes: [
      { name: 'Clean', mix: [1, 0, 1] },
      { name: 'Rhythm', mix: [1, 0.6, 1] },
      { name: 'Lead', mix: [0.5, 1, 0], level: 1.2 },
      { name: 'Wide', mix: [1, 1, 0.6] },
    ],
  },
  {
    id: 'P02',
    name: 'Octave Stack',
    description:
      'Rock: a driven amp in parallel with an octave path that splits again into an octave up and an inverted octave down, so the low voice tightens rather than doubles the amp.',
    categories: ['Rock', 'Parallel routing'],
    genres: ['Classic rock', 'Hard rock'],
    techniques: ['Parallel routing', 'Pitch'],
    engine: 'hybrid',
    complexity: 'complex',
    inspiration:
      'Octave-fuzz rock of the late 1960s and 1970s: a driven amp with octaves above and below running alongside it.',
    performance:
      'Verse is the driven amp alone. Chorus brings the octave path in underneath, Solo sets it level with the amp, and Octave haze pulls the amp back so the octaves lead for a strange, organ-like break.',
    topology: 'routed',
    before: [],
    voices: [],
    after: [flyHall(3, 16)],
    route: [
      drive(),
      {
        paths: [
          { name: 'Amp', steps: [nam('crunch')] },
          {
            name: 'Octaves',
            level: 0.7,
            steps: [
              {
                paths: [
                  { name: 'Up', level: 0.4, steps: [pitch(12)] },
                  {
                    name: 'Down',
                    level: 0.6,
                    invert: true,
                    steps: [pitch(-12)],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
    scenes: [
      { name: 'Verse', mix: [1, 0] },
      { name: 'Chorus', mix: [1, 0.6] },
      { name: 'Solo', mix: [1, 1] },
      { name: 'Octave haze', mix: [0.45, 1] },
    ],
  },
  {
    id: 'P03',
    name: 'Wide Wall',
    description:
      'Metal: a heavy amp panned hard left and a crunch amp panned hard right for a double-tracked width, plus a tracked sub path for weight. Scenes narrow it, widen it or lean on one side.',
    categories: ['Metal', 'Parallel routing'],
    genres: ['Modern metal', 'Hard rock'],
    techniques: ['Parallel routing'],
    engine: 'hybrid',
    complexity: 'complex',
    inspiration:
      'Double-tracked metal rhythm of the 1990s and 2000s: a different amp on each side and a tracked sub for weight.',
    performance:
      'Edge is mostly the crunch amp on the right for verses. Tight plays both amps wide with no sub for fast riffs, Left lead leans on the heavy amp with the level lift and some sub, and Huge opens both amps and the sub for the slowest, biggest parts.',
    topology: 'routed',
    before: [fx('Invada High Pass Filter (stereo)', { freq: 85 })],
    voices: [],
    after: [flyRoom()],
    route: [
      studioComp(-28),
      {
        paths: [
          { name: 'Left amp', pan: -0.8, steps: [nam('heavy')] },
          { name: 'Right amp', pan: 0.8, steps: [nam('crunch')] },
          { name: 'Sub', level: 0.5, steps: [sub(0.3)] },
        ],
      },
    ],
    scenes: [
      { name: 'Edge', mix: [0.25, 1, 0] },
      { name: 'Tight', mix: [1, 1, 0] },
      { name: 'Left lead', mix: [1, 0.35, 0.5], level: 1.15 },
      { name: 'Huge', mix: [1, 1, 1] },
    ],
  },
  {
    id: 'P04',
    name: 'Three Skies',
    description:
      'Ambient: a dry path, a reverse-delay wash panned left and an octave-up shimmer panned right. No amp captures needed. Scenes fade between dry, wash and shimmer.',
    categories: ['Ambient', 'Parallel routing'],
    genres: ['Ambient', 'Post-rock'],
    techniques: ['Parallel routing'],
    engine: 'lv2',
    complexity: 'complex',
    inspiration:
      'Layered atmospheric guitar from 2000s post-rock: a dry path, a reversed wash and an octave shimmer.',
    performance:
      'Dry is the guitar alone. Wash brings in the reversed path, and Shimmer leans on the octave path.',
    topology: 'routed',
    before: [],
    voices: [],
    after: [echo(0.2)],
    route: [
      {
        paths: [
          { name: 'Dry', steps: [] },
          {
            name: 'Reverse',
            pan: -0.6,
            steps: [reverse(0.6), flyHall(6, 30)],
          },
          { name: 'Shimmer', pan: 0.6, steps: [pitch(12), flyHall(8, 40)] },
        ],
      },
    ],
    scenes: [
      { name: 'Dry', mix: [1, 0, 0] },
      { name: 'Wash', mix: [0.8, 0.7, 0.3] },
      { name: 'Shimmer', mix: [0.6, 0.3, 0.9] },
    ],
  },
  {
    id: 'P05',
    name: 'Pocket Split',
    description:
      'Funk: a clean amp in the middle with an envelope-filter path on the right and a phaser path on the left. Scenes add quack or swirl without losing the clean pocket.',
    categories: ['Funk', 'Parallel routing'],
    genres: ['Funk', 'Clean'],
    techniques: ['Parallel routing'],
    engine: 'hybrid',
    complexity: 'complex',
    inspiration:
      'Funk rhythm guitar of the 1970s: a clean amp in the middle with an envelope filter on one side and a phaser on the other.',
    performance:
      'Pocket is the clean amp alone for tight chops. Quack adds the envelope filter on the right, Swirl swaps it for the phaser on the left, and Both runs the two effects around the clean centre for breaks.',
    topology: 'routed',
    before: [compressor()],
    voices: [],
    after: [flyRoom()],
    route: [
      {
        paths: [
          { name: 'Clean', steps: [nam('clean')] },
          {
            name: 'Quack',
            pan: 0.5,
            steps: [
              fx('FOMP Auto-wah', {
                drive: 3,
                decay: 0.22,
                range: 0.65,
                freq: 0.35,
                mix: 0.6,
              }),
            ],
          },
          { name: 'Swirl', pan: -0.5, steps: [orbit(0.6, 4)] },
        ],
      },
    ],
    scenes: [
      { name: 'Pocket', mix: [1, 0, 0] },
      { name: 'Quack', mix: [0.6, 1, 0] },
      { name: 'Swirl', mix: [0.7, 0, 1] },
      { name: 'Both', mix: [0.6, 0.7, 0.7] },
    ],
  },
  {
    id: 'P06',
    name: 'Synth Lanes',
    description:
      'Synth: four parallel lanes from one guitar: a tracked sub synth, a ring modulator panned left, a bit-crusher panned right and an inverted octave down. No amp captures needed. Scenes pick a synth voice.',
    categories: ['Synth', 'Parallel routing'],
    genres: ['Synth', 'Experimental'],
    techniques: ['Parallel routing', 'Pitch'],
    engine: 'lv2',
    complexity: 'complex',
    inspiration:
      'Guitar-synth experiments of the late 1970s and 1980s: four electronic voices derived from one guitar.',
    performance:
      'Bass synth is the tracked sub with the octave below. Ring moves to the ring modulator on the left, Lo-fi to the bit-crusher on the right, and All mixes the four voices. Play single notes.',
    topology: 'routed',
    before: [],
    voices: [],
    after: [silk(), flyHall(3, 20)],
    route: [
      {
        paths: [
          { name: 'Sub synth', steps: [sub(0.6)] },
          {
            name: 'Ring',
            pan: -0.5,
            steps: [fx('MDA RingMod', { freq: 0.11, feedback: 0.15 })],
          },
          {
            name: 'Crush',
            pan: 0.5,
            steps: [
              fx('MDA Degrade', {
                quant: 0.35,
                rate: 0.4,
                headroom: 0.85,
                output: 0.4,
              }),
            ],
          },
          { name: 'Octave down', invert: true, steps: [pitch(-12)] },
        ],
      },
    ],
    scenes: [
      { name: 'Bass synth', mix: [1, 0, 0, 0.8] },
      { name: 'Ring', mix: [0.3, 1, 0, 0] },
      { name: 'Lo-fi', mix: [0.3, 0, 1, 0.4] },
      { name: 'All', mix: [0.6, 0.5, 0.5, 0.5] },
    ],
  },
];

/** Every block a recipe uses, whatever its topology. */
export function recipeEffects(recipe: FactoryRecipe): Effect[] {
  return [
    ...recipe.before,
    ...recipe.voices.flatMap((v) => v.effects),
    ...routedEffects(recipe.route ?? []),
    ...recipe.after,
  ];
}

export function factoryRoles(recipe: FactoryRecipe): FactoryRole[] {
  return [
    ...new Set(
      recipeEffects(recipe).flatMap((e) => ('native' in e ? [e.native] : [])),
    ),
  ];
}

export function factoryTopologySummary(recipe: FactoryRecipe) {
  if (recipe.topology === 'routed') {
    const splits = (steps: RoutedStep[]): number =>
      steps.reduce(
        (n, s) =>
          isRoutedSplit(s)
            ? n + 1 + s.paths.reduce((m, p) => m + splits(p.steps), 0)
            : n,
        0,
      );
    const top = (recipe.route ?? []).find(isRoutedSplit)?.paths.length ?? 1;
    const nested = splits(recipe.route ?? []) - 1;
    return `${recipe.scenes.length} scenes · ${top} parallel paths${nested > 0 ? ` · ${nested} nested ${nested === 1 ? 'split' : 'splits'}` : ''} · ${recipeEffects(recipe).length} blocks`;
  }
  const blocks =
    recipe.before.length +
    recipe.voices.reduce((count, item) => count + item.effects.length, 0) +
    recipe.after.length;
  return recipe.topology === 'serial'
    ? `${blocks} serial blocks · ${factoryRoles(recipe).length} NAM ${factoryRoles(recipe).length === 1 ? 'stage' : 'stages'}`
    : recipe.voices.length === 1
      ? `${recipe.scenes.length} scenes · one chain · ${blocks} processing blocks`
      : `${recipe.scenes.length} scenes · ${recipe.voices.length} parallel voices · ${blocks} processing blocks`;
}

// Shared with the native loader. These exact layouts need no non-scalar audio
// state; arbitrary Atom plugins remain outside factory scalar authoring.
function factoryScalar(plugin: Lv2Plugin) {
  if (plugin.unsupported) return false;
  if (!plugin.ports.some((p) => p.atom)) return true;
  const layouts: Record<string, { controls: string[]; atoms: string[] }> =
    scalarLayouts;
  const layout = layouts[plugin.uri];
  return (
    !!layout &&
    JSON.stringify(
      plugin.ports
        .filter((p) => p.control && p.input)
        .map((p) => p.symbol)
        .sort(),
    ) === JSON.stringify(layout.controls) &&
    JSON.stringify(
      plugin.ports
        .filter((p) => p.atom)
        .map((p) => p.symbol)
        .sort(),
    ) === JSON.stringify(layout.atoms)
  );
}

/** Every block setting the recipe's scenes change, once each, in order. */
function sceneSettingKeys(recipe: FactoryRecipe) {
  const seen = new Map<string, { key: string; symbol: string }>();
  for (const scene of recipe.scenes)
    for (const [key, values] of Object.entries(scene.controls ?? {}))
      for (const symbol of Object.keys(values))
        seen.set(`${key}\n${symbol}`, { key, symbol });
  return [...seen.values()];
}

/** The engine prepares at most this many scene-set controls per preset. */
const maxSceneControls = 32;

/**
 * Problems with the effect settings a recipe's scenes change; empty when the
 * engine will admit all of them. A setting must name a keyed block and one of
 * its input controls; the control needs a finite range, no logarithmic scale
 * that reaches zero, and a plugin that reports no latency. Whole-number and
 * on/off controls take only their own values.
 * @see docs/lv2.md
 */
export function sceneControlProblems(
  recipe: FactoryRecipe,
  plugins: Lv2Plugin[],
): string[] {
  const problems: string[] = [];
  const blocks = new Map<string, Extract<Effect, { plugin: string }>>();
  for (const e of recipeEffects(recipe))
    if ('plugin' in e && e.key) {
      if (blocks.has(e.key)) problems.push(`Block key ${e.key} repeats`);
      blocks.set(e.key, e);
    }
  const settings = sceneSettingKeys(recipe);
  if (!settings.length) return problems;
  if (recipe.topology === 'serial')
    problems.push('A serial recipe has no scenes to set controls');
  if (settings.length > maxSceneControls)
    problems.push(`Scenes set more than ${maxSceneControls} controls`);
  for (const { key, symbol } of settings) {
    const where = `${key}.${symbol}`;
    const block = blocks.get(key);
    if (!block) {
      problems.push(`${where}: no block has this key`);
      continue;
    }
    const plugin = plugins.find((p) => p.uri === pluginUris[block.plugin]);
    if (!plugin) continue; // Reported as a missing plugin instead.
    const port = plugin.ports.find(
      (p) => p.symbol === symbol && p.control && p.input && !p.atom,
    );
    if (!port) {
      problems.push(`${where}: ${block.plugin} has no such control`);
      continue;
    }
    if (plugin.ports.some((p) => p.latency))
      problems.push(`${where}: ${block.plugin} reports latency`);
    const { minimum, maximum } = port;
    if (
      minimum == null ||
      maximum == null ||
      !Number.isFinite(minimum) ||
      !Number.isFinite(maximum) ||
      minimum >= maximum
    ) {
      problems.push(`${where}: the control has no range`);
      continue;
    }
    if (port.logarithmic && minimum <= 0)
      problems.push(`${where}: logarithmic control reaches zero`);
    const values = [
      block.controls?.[symbol] ?? port.default,
      ...recipe.scenes.flatMap((scene) => {
        const value = scene.controls?.[key]?.[symbol];
        return value === undefined ? [] : [value];
      }),
    ];
    for (const value of values)
      if (
        value == null ||
        !Number.isFinite(value) ||
        value < minimum ||
        value > maximum ||
        (port.integer && !Number.isInteger(value)) ||
        (port.toggled && value !== minimum && value !== maximum)
      )
        problems.push(`${where}: ${value} is not a value this control takes`);
  }
  return problems;
}

/** Writes each scene's effect settings into the built scene list. Every scene
 * carries the same controls, as the preset format requires. */
function applySceneControls(
  manifest: RigDocument['manifest'],
  recipe: FactoryRecipe,
  ids: Map<string, string>,
  openingIndex: number,
) {
  const settings = sceneSettingKeys(recipe);
  if (!settings.length) return;
  const lv2 = manifest.oxidal!.lv2;
  const controlsOf = (node: string) => lv2.find((l) => l.id === node)!.controls;
  const scenes = readScenes<{ scenes: { controls?: SceneControl[] }[] }>(
    manifest,
  )!.scenes;
  const base = settings.map(({ key, symbol }) => {
    const node = ids.get(key)!;
    return { node, symbol, value: controlsOf(node)[symbol]! };
  });
  recipe.scenes.forEach((scene, index) => {
    scenes[index]!.controls = base.map((control, at) => ({
      ...control,
      value:
        scene.controls?.[settings[at]!.key]?.[settings[at]!.symbol] ??
        control.value,
    }));
  });
  for (const control of scenes[openingIndex]!.controls!)
    controlsOf(control.node)[control.symbol] = control.value;
}

/** Missing dependencies are reported before publication. */
export function factoryMissingPlugins(
  recipe: FactoryRecipe,
  plugins: Lv2Plugin[],
) {
  return [
    ...new Set(
      recipeEffects(recipe)
        .filter((e): e is Extract<Effect, { plugin: string }> => 'plugin' in e)
        .filter(
          (e) =>
            !plugins.some(
              (p) => p.uri === pluginUris[e.plugin] && factoryScalar(p),
            ),
        )
        .map((e) => e.plugin),
    ),
  ];
}

type FactoryLevel = {
  trim?: Record<string, number>;
  loudness?: Record<string, number[]>;
};
const measuredLevels: Record<string, FactoryLevel> = factoryLevels.levels;

/** A scene's level with the trim measured for the factory collection, so the
 * scenes of one sound and all sounds play at the Even out target.
 * @see docs/factory-collection.md */
function sceneLevel(recipe: FactoryRecipe, scene: RecipeScene) {
  const trim = measuredLevels[recipe.id]?.trim?.[scene.name] ?? 0;
  // Scene gains may not exceed 4 (+12 dB); Even out covers anything beyond.
  return Math.min(4, (scene.level ?? 1) * 10 ** (trim / 20));
}

/** Loudness measured for each scene as built, as [stereo, mono] LUFS keyed by
 * scene id ("" for a sound without scenes). The device uses it as the Even
 * out reading of the freshly saved sound. */
function factoryLoudness(recipe: FactoryRecipe) {
  const measured = measuredLevels[recipe.id]?.loudness;
  if (!measured) return {};
  const byId: [string, number[]][] = [];
  for (const [name, lufs] of Object.entries(measured)) {
    const index = recipe.scenes.findIndex((scene) => scene.name === name);
    if (name === '*') byId.push(['', lufs]);
    else if (index !== -1) byId.push([`scene-${index + 1}`, lufs]);
  }
  return byId.length
    ? { factory_loudness: Object.fromEntries(byId), factory_wah_version: 2 }
    : {};
}

/** Left and right merge gains for a path: panning only lowers one side, and
 * an inverted path is negative on both (7.26). Matches the editor's mixGains. */
function routedGains(level: number, pan: number, invert: boolean) {
  const sign = invert ? -1 : 1;
  return [
    level * (pan > 0 ? 1 - pan : 1) * sign || 0,
    level * (pan < 0 ? 1 + pan : 1) * sign || 0,
  ];
}

/**
 * A routed recipe (7.26): the same routing tree the editor writes, with each
 * path's level, pan and polarity, and scenes as mixes of the top-level paths
 * written to that split's merges.
 */
function buildRouted(
  recipe: FactoryRecipe,
  effect: (e: Effect) => DraftEffect,
  profile: string,
  id: string,
  keys: Map<string, string>,
  scenesFit: () => void,
  openingIndex: number,
  defaults?: NativeDefaultSettings,
) {
  const name = recipe.era ? recipe.name : `Oxidal · ${recipe.name}`;
  const rig = rigBuilder(id, name, profile, false);
  type At = Parameters<typeof rig.chain>[1];
  // A scene's level scales its whole mix: a routed preset has no output trim.
  const opening = recipe.scenes[openingIndex];
  const openingMix = opening?.mix.map(
    (value) => value * sceneLevel(recipe, opening),
  );
  let splits = 0;
  // Same node shapes as the routing editor (C9): `-left`/`-right` split and
  // merge twins, so the preset opens in the editor like any routed preset.
  function place(steps: RoutedStep[], from: At, top: boolean): At {
    let run: DraftEffect[] = [];
    let at = from;
    for (const step of steps) {
      if (!isRoutedSplit(step)) {
        run.push(effect(step));
        continue;
      }
      at = rig.chain(run, at);
      run = [];
      const tag = `r${++splits}`;
      const n = step.paths.length;
      const gains = step.paths.map((path, index) =>
        routedGains(
          (path.level ?? 1) *
            (top && openingMix ? (openingMix[index] ?? 1) : 1),
          path.pan ?? 0,
          !!path.invert,
        ),
      );
      const splitNodes = (['left', 'right'] as const).map((side, port) => {
        const node = `split-${tag}-${side}`;
        rig.host.graph.nodes.push({
          id: node,
          kind: 'split',
          audioInputs: 1,
          audioOutputs: n,
        });
        rig.host.graph.edges.push({ from: at[port]!, to: { node, port: 0 } });
        rig.labels[node] = `Split · ${side === 'left' ? 'L' : 'R'}`;
        return node;
      });
      const ends = step.paths.map((path, index) =>
        place(
          path.steps,
          [
            { node: splitNodes[0]!, port: index },
            { node: splitNodes[1]!, port: index },
          ],
          false,
        ),
      );
      const merges = (['left', 'right'] as const).map((side, port) => {
        const node = `merge-${tag}-${side}`;
        rig.host.graph.nodes.push({
          id: node,
          kind: 'merge',
          audioInputs: n,
          audioOutputs: 1,
          inputGains: gains.map((g) => g[port]!),
        });
        ends.forEach((end, index) =>
          rig.host.graph.edges.push({
            from: end[port]!,
            to: { node, port: index },
          }),
        );
        rig.labels[node] = `Merge · ${side === 'left' ? 'L' : 'R'}`;
        return { node, port: 0 };
      });
      at = [merges[0]!, merges[1]!];
    }
    return rig.chain(run, at);
  }
  const result = rig.finish(
    place(
      [...recipe.before, ...(recipe.route ?? []), ...recipe.after],
      rig.input,
      true,
    ),
  );
  const manifest: RigDocument['manifest'] = JSON.parse(result.manifest_json);
  manifest.oxidal!.recall.tails = 'preserve';
  applyNativeBudget(manifest, recipe.engine, defaults);
  const outer = (recipe.route ?? []).find(isRoutedSplit);
  if (recipe.scenes.length && outer) {
    if (recipe.scenes.some((scene) => scene.mix.length !== outer.paths.length))
      throw new Error(`${recipe.name}: each scene mixes every top-level path.`);
    manifest.requiredExtensions.push('urn:oxidal:scenes:1');
    manifest.extensions['urn:oxidal:scenes:1'] = {
      fade_ms: 15,
      ...(recipe.openingScene && {
        initial_scene: `scene-${openingIndex + 1}`,
      }),
      scenes: recipe.scenes.map((scene, index) => ({
        id: `scene-${index + 1}`,
        name: scene.name,
        gains: (['left', 'right'] as const).flatMap((side, s) =>
          outer.paths.map((path, port) => ({
            node: `merge-r1-${side}`,
            port,
            value: routedGains(
              Math.min(
                4,
                (path.level ?? 1) *
                  (scene.mix[port] ?? 0) *
                  sceneLevel(recipe, scene),
              ),
              path.pan ?? 0,
              !!path.invert,
            )[s]!,
          })),
        ),
      })),
    };
    scenesFit();
    applySceneControls(manifest, recipe, keys, openingIndex);
  }
  Object.assign(manifest.extensions['urn:oxidal:authoring']!, {
    origin: 'oxidal_example',
    scene_tails: 'preserve',
    factory_recipe: recipe.id,
    factory_version: 1,
    factory_topology: 'routed',
    ...factoryLoudness(recipe),
  });
  return { ...result, manifest_json: JSON.stringify(sealScenes(manifest)) };
}

/** Build from explicit local bindings; never match captures by a guessed name.
 * Input gates retain branch histories; shared NAM and wet blocks are instantiated once.
 * @see docs/factory-collection.md */
export function buildFactoryRecipe(
  recipe: FactoryRecipe,
  plugins: Lv2Plugin[],
  bindings: Partial<Record<FactoryRole, RigNativeSource>>,
  profile: string,
  id = crypto.randomUUID(),
  defaults?: NativeDefaultSettings,
) {
  const rig = rigBuilder(
    id,
    recipe.songbook ? recipe.name : `Oxidal · ${recipe.name}`,
    profile,
    false,
  );
  // Checked once every block is built, so a missing or incompatible effect
  // is reported as itself first.
  const scenesFit = () => {
    const unfit = sceneControlProblems(recipe, plugins);
    if (unfit.length) throw new Error(`${recipe.name}: ${unfit.join('; ')}.`);
  };
  let sequence = 0;
  const keys = new Map<string, string>();
  const effect = (e: Effect): DraftEffect => {
    const id = `fx-${++sequence}`;
    if ('native' in e) {
      const source = bindings[e.native];
      if (!source)
        throw new Error(`Choose a ${e.native} NAM preset for ${recipe.name}.`);
      return {
        id,
        kind: 'native',
        name: `${e.native} · ${source.preset.name}`,
        ...source,
      };
    }
    const plugin = plugins.find((p) => p.uri === pluginUris[e.plugin]);
    if (!plugin || !factoryScalar(plugin))
      throw new Error(`Install ${e.plugin} before building ${recipe.name}.`);
    const controls = Object.fromEntries(
      plugin.ports
        .filter((p) => p.control && p.input)
        .map((p) => [p.symbol, p.default]),
    );
    for (const [key, value] of Object.entries(e.controls ?? {})) {
      const port = plugin.ports.find(
        (p) => p.symbol === key && p.control && p.input,
      );
      if (
        !port ||
        !Number.isFinite(value) ||
        (port.minimum != null && value < port.minimum) ||
        (port.maximum != null && value > port.maximum)
      )
        throw new Error(`${plugin.name}: incompatible control ${key}.`);
      controls[key] = value;
    }
    if (Object.values(controls).some((v) => v == null || !Number.isFinite(v)))
      throw new Error(`${plugin.name}: missing control defaults.`);
    if (e.key) keys.set(e.key, id);
    return {
      id,
      kind: 'lv2',
      name: e.name ?? plugin.name,
      plugin,
      mono: 'sum',
      controls: controls as Record<string, number>,
    };
  };
  const openingIndex = recipe.openingScene
    ? recipe.scenes.findIndex((scene) => scene.name === recipe.openingScene)
    : 0;
  if (openingIndex === -1)
    throw new Error(`${recipe.name}: choose an opening scene from the recipe.`);
  if (recipe.topology === 'routed')
    return buildRouted(
      recipe,
      effect,
      profile,
      id,
      keys,
      scenesFit,
      openingIndex,
      defaults,
    );
  if (recipe.topology === 'serial') {
    if (recipe.voices.length !== 1 || recipe.scenes.length !== 0)
      throw new Error(
        'A serial factory recipe needs one ordered chain and no scenes.',
      );
    const chain = [
      ...recipe.before,
      ...recipe.voices[0]!.effects,
      ...recipe.after,
    ].map(effect);
    if (chain.length < 2)
      throw new Error('A serial factory recipe needs at least two blocks.');
    const result = rig.finish(rig.chain(chain, rig.input));
    const manifest: RigDocument['manifest'] = JSON.parse(result.manifest_json);
    manifest.oxidal!.recall.tails = 'preserve';
    applyNativeBudget(manifest, recipe.engine, defaults);
    Object.assign(manifest.extensions['urn:oxidal:authoring']!, {
      origin: 'oxidal_example',
      factory_recipe: recipe.id,
      factory_version: 1,
      factory_topology: 'serial',
      ...factoryLoudness(recipe),
    });
    return { ...result, manifest_json: JSON.stringify(manifest) };
  }
  const common = rig.chain(recipe.before.map(effect), rig.input);
  const opening = recipe.scenes[openingIndex]!;
  // One voice needs no split or merge: its send sits straight on the chain.
  const single = recipe.voices.length === 1;
  const split = common.map((from, side) => {
    if (single) return from.node;
    const id = `scene-input-${side}`;
    rig.host.graph.nodes.push({
      id,
      kind: 'split',
      audioInputs: 1,
      audioOutputs: recipe.voices.length,
    });
    rig.host.graph.edges.push({ from, to: { node: id, port: 0 } });
    return id;
  });
  const ends = recipe.voices.map((v, index) => {
    const feed = split.map((node, side) => {
      const id = `scene-feed-${index}-${side}`;
      rig.host.graph.nodes.push({
        id,
        kind: 'gain',
        audioInputs: 1,
        audioOutputs: 1,
        inputGains: [opening.mix[index]!],
      });
      rig.host.graph.edges.push({
        from: single ? common[side]! : { node, port: index },
        to: { node: id, port: 0 },
      });
      rig.labels[id] = `${v.name} send`;
      return { node: id, port: 0 };
    });
    return rig.chain(v.effects.map(effect), [feed[0]!, feed[1]!]);
  });
  const sum = [0, 1].map((side) => {
    if (single) return ends[0]![side]!;
    const id = `scene-return-${side}`;
    rig.host.graph.nodes.push({
      id,
      kind: 'merge',
      audioInputs: ends.length,
      audioOutputs: 1,
      inputGains: ends.map(() => 1),
    });
    ends.forEach((ports, index) =>
      rig.host.graph.edges.push({
        from: ports[side]!,
        to: { node: id, port: index },
      }),
    );
    return { node: id, port: 0 };
  });
  const wet = rig.chain(recipe.after.map(effect), [sum[0]!, sum[1]!]);
  const output = wet.map((from, side) => {
    const id = `scene-level-${side}`;
    rig.host.graph.nodes.push({
      id,
      kind: 'gain',
      audioInputs: 1,
      audioOutputs: 1,
      inputGains: [sceneLevel(recipe, opening)],
    });
    rig.host.graph.edges.push({ from, to: { node: id, port: 0 } });
    return { node: id, port: 0 };
  });
  const result = rig.finish([output[0]!, output[1]!]);
  const manifest: RigDocument['manifest'] = JSON.parse(result.manifest_json);
  manifest.oxidal!.recall.tails = 'preserve';
  applyNativeBudget(manifest, recipe.engine, defaults);
  manifest.requiredExtensions.push('urn:oxidal:gain:1', 'urn:oxidal:scenes:1');
  manifest.extensions['urn:oxidal:gain:1'] = {};
  manifest.extensions['urn:oxidal:scenes:1'] = {
    fade_ms: 15,
    ...(recipe.openingScene && { initial_scene: `scene-${openingIndex + 1}` }),
    scenes: recipe.scenes.map((scene, index) => ({
      id: `scene-${index + 1}`,
      name: scene.name,
      gains: [
        ...scene.mix.flatMap((value, voice) =>
          [0, 1].map((side) => ({
            node: `scene-feed-${voice}-${side}`,
            port: 0,
            value,
          })),
        ),
        ...[0, 1].map((side) => ({
          node: `scene-level-${side}`,
          port: 0,
          value: sceneLevel(recipe, scene),
        })),
      ],
    })),
  };
  scenesFit();
  applySceneControls(manifest, recipe, keys, openingIndex);
  Object.assign(manifest.extensions['urn:oxidal:authoring']!, {
    origin: 'oxidal_example',
    scene_tails: 'preserve',
    factory_recipe: recipe.id,
    factory_version: 1,
    internal_nodes: rig.host.graph.nodes
      .filter((n) => n.id.startsWith('scene-'))
      .map((n) => n.id),
    ...factoryLoudness(recipe),
  });
  return { ...result, manifest_json: JSON.stringify(sealScenes(manifest)) };
}
