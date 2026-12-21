// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  type Effect,
  type FactoryRecipe,
  flyRoom,
  fx,
  keyed,
  nam,
  type SceneSettings,
  voice,
} from '../factoryRecipes.ts';

/**
 * Ten focused bass rigs. Each one has a different musical job and signal path;
 * none belongs to the Extreme collection. Captures are installed from the
 * player's own TONE3000 account.
 *
 * @see docs/factory-collection.md#bass-rigs
 */

const BASE_POWER = 0.64;
const LEAD_POWER = 0.8;
const scenes = (
  rows: [
    name: string,
    weights: number[],
    lead?: boolean,
    controls?: SceneSettings,
  ][],
) =>
  rows.map(([name, weights, lead, controls]) => {
    const scale = Math.sqrt(
      (lead ? LEAD_POWER : BASE_POWER) /
        weights.reduce((sum, weight) => sum + weight * weight, 0),
    );
    return {
      name,
      mix: weights.map((weight) => Math.round(weight * scale * 1000) / 1000),
      ...(controls ? { controls } : {}),
    };
  });

const path = (name: string, steps: Effect[] = [], level?: number) => ({
  name,
  steps,
  ...(level === undefined ? {} : { level }),
});

const comp = (threshold = -22) =>
  fx('x42 Compressor Stereo', {
    threshold,
    Ratio: 0.5,
    attack: 0.015,
    release: 0.25,
  });
const lowPass = (freq: number) =>
  fx('Invada Low Pass Filter (stereo)', { freq });
const highPass = (freq: number) =>
  fx('Invada High Pass Filter (stereo)', { freq });
const chorus = () =>
  fx('FOMP Chorus', {
    delay: 12,
    mod_freq_1: 0.23,
    mod_amp_1: 1.5,
    mod_freq_2: 0.71,
    mod_amp_2: 0.4,
  });
const phaser = () =>
  fx('FOMP Phaser', {
    in_gain: -3,
    sections: 4,
    lfo_freq: 0.4,
    mod_gain: 1.5,
    fb_gain: 0.35,
    out_mix: 0.5,
  });
const wah = () =>
  fx('FOMP Auto-wah', {
    drive: 3,
    decay: 0.22,
    range: 0.65,
    freq: 0.35,
    mix: 0.65,
  });
const tape = () =>
  fx('GxTape', {
    drive: 0.25,
    hiss: 0,
    wowdepth: 0.003,
    flutdepth: 0.002,
  });
const octave = () => fx('GxOC-2', { DIRECT: 0, OCTAVE1: 0.72, OCTAVE2: 0.08 });
const sub = () => fx('MDA SubSynth', { level: 0.4, dry_mix: 0, thresh: 0.35 });
const filter = () =>
  fx('MDA RezFilter', {
    freq: 0.45,
    res: 0.55,
    env_vcf: 0.7,
    lfo_vcf: 0.2,
    output: 0.55,
  });
const saturation = (drive = 3) =>
  fx('Calf Saturator', { drive, blend: 5, mix: 0.6 });
const fuzz = () =>
  fx('GxBigMuffPi', { SUSTAIN: 0.55, TONE: 0.38, VOLUME: 0.32 });
const dubEcho = () =>
  fx('MDA DubDelay', {
    delay: 0.42,
    feedback: 0.52,
    fb_tone: 0.22,
    lfo_depth: 0.02,
    fx_mix: 1,
  });

export const bassShowcaseRecipes: FactoryRecipe[] = [
  {
    id: 'BS01',
    name: 'Session Foundation',
    description:
      'A round tube bass path beside a clean direct path, ready for pop, country, soul and general stage work.',
    categories: ['Bass', 'Pop', 'Country'],
    genres: ['Bass', 'Pop', 'Country'],
    techniques: ['Parallel routing', 'Clean blend'],
    engine: 'hybrid',
    complexity: 'simple',
    inspiration:
      'Studio and stage bass from the 1960s onward: a full amp sound reinforced by a clear direct signal.',
    performance:
      'Round is the full amp. Balanced adds direct definition. Pick brings the direct attack forward. Warm leans back into the amp for softer songs.',
    topology: 'routed',
    before: [comp(-22)],
    voices: [],
    after: [],
    route: [
      {
        paths: [
          path('Round amp', [nam('svt-head'), nam('ir-ampeg-810')]),
          path('Direct'),
        ],
      },
    ],
    scenes: scenes([
      ['Round', [1, 0]],
      ['Balanced', [0.9, 0.35]],
      ['Pick', [0.55, 0.8], true],
      ['Warm', [1, 0.15]],
    ]),
  },
  {
    id: 'BS02',
    name: 'Motown Pocket',
    description:
      'A compressed vintage bass amp through tape colour and a controlled top end for short, warm pocket playing.',
    categories: ['Bass', 'Soul', 'R&B'],
    genres: ['Bass', 'Pop'],
    techniques: ['Serial chain', 'Scene settings'],
    engine: 'hybrid',
    complexity: 'simple',
    inspiration:
      'Warm soul and rhythm-and-blues bass from the 1960s and 1970s: rounded highs, firm compression and short notes.',
    performance:
      'Pocket is the main sound. Deep darkens it for sparse verses. Open keeps more finger detail. Lift is the louder open sound for a bass fill or exposed line.',
    before: [
      comp(-25),
      nam('bass-vintage'),
      keyed('tape', tape()),
      keyed('tone', lowPass(2800)),
    ],
    voices: [voice('Pocket')],
    after: [],
    scenes: scenes([
      ['Pocket', [1], false, { tone: { freq: 2800 } }],
      ['Deep', [1], false, { tone: { freq: 1500 } }],
      ['Open', [1], false, { tone: { freq: 4200 } }],
      ['Lift', [1], true, { tone: { freq: 4800 }, tape: { drive: 0.34 } }],
    ]),
  },
  {
    id: 'BS03',
    name: 'Disco Pulse',
    description:
      'A clean bass amp with separate octave and chorus lanes for tight disco, dance-pop and octave hooks.',
    categories: ['Bass', 'Disco', 'Pop'],
    genres: ['Bass', 'Funk', 'Pop'],
    techniques: ['Parallel routing', 'Octave', 'Chorus'],
    engine: 'hybrid',
    complexity: 'layered',
    inspiration:
      'Disco and dance-pop bass from the late 1970s onward: an even clean pulse, octave accents and a controlled chorus.',
    performance:
      'Pulse is the clean amp. Octave adds the lower octave for simple single-note hooks. Chorus widens melodic lines. Dance blends all three for the chorus.',
    topology: 'routed',
    before: [comp(-24), nam('bass-vintage')],
    voices: [],
    after: [],
    route: [
      {
        paths: [
          path('Pulse'),
          path('Octave', [octave()]),
          path('Chorus', [highPass(180), chorus()]),
        ],
      },
    ],
    scenes: scenes([
      ['Pulse', [1, 0, 0]],
      ['Octave', [0.85, 0.5, 0]],
      ['Chorus', [0.85, 0, 0.45], true],
      ['Dance', [0.8, 0.4, 0.3]],
    ]),
  },
  {
    id: 'BS04',
    name: 'Funk Machine',
    description:
      'A clean bass amp with envelope, phaser and light grit lanes that keep the dry pocket in the middle.',
    categories: ['Bass', 'Funk'],
    genres: ['Bass', 'Funk'],
    techniques: ['Parallel routing', 'Envelope', 'Phaser'],
    engine: 'hybrid',
    complexity: 'layered',
    inspiration:
      'Funk bass from the 1970s onward: compressed dry notes, an envelope sweep, slow phase and a little edge for fills.',
    performance:
      'Pocket is dry and tight. Quack adds the envelope. Swirl uses the phaser for held notes. Bite blends light saturation into an exposed fill.',
    topology: 'routed',
    before: [comp(-21), nam('bass-vintage')],
    voices: [],
    after: [flyRoom()],
    route: [
      {
        paths: [
          path('Pocket'),
          path('Envelope', [wah()]),
          path('Phaser', [phaser()]),
          path('Bite', [highPass(160), saturation(2.5)]),
        ],
      },
    ],
    scenes: scenes([
      ['Pocket', [1, 0, 0, 0]],
      ['Quack', [0.7, 0.75, 0, 0]],
      ['Swirl', [0.75, 0, 0.55, 0]],
      ['Bite', [0.65, 0, 0, 0.7], true],
    ]),
  },
  {
    id: 'BS05',
    name: 'Dub Depth',
    description:
      'A dark bass amp with a tracked sub and a filtered echo lane for reggae, dub and sparse electronic parts.',
    categories: ['Bass', 'Reggae', 'Dub'],
    genres: ['Bass', 'Lo-fi'],
    techniques: ['Parallel routing', 'Sub synth', 'Delay'],
    engine: 'hybrid',
    complexity: 'layered',
    inspiration:
      'Reggae and dub bass from the 1970s onward: a dark fundamental, occasional sub reinforcement and echoes used as an arrangement move.',
    performance:
      'Root is the dark amp. Sub reinforces held single notes. Echo adds one filtered repeat lane. Space combines restrained sub and echo for a breakdown.',
    topology: 'routed',
    before: [comp(-24), nam('svt-head'), nam('ir-ampeg-810')],
    voices: [],
    after: [],
    route: [
      {
        paths: [
          path('Root', [lowPass(1800)]),
          path('Sub', [sub(), lowPass(700)]),
          path('Echo', [highPass(120), dubEcho(), lowPass(2200)]),
        ],
      },
    ],
    scenes: scenes([
      ['Root', [1, 0, 0]],
      ['Sub', [0.85, 0.45, 0]],
      ['Echo', [0.9, 0, 0.25]],
      ['Space', [0.75, 0.35, 0.35], true],
    ]),
  },
  {
    id: 'BS06',
    name: 'Fretless Air',
    description:
      'A round bass amp with high-passed chorus and room lanes that widen melody without smearing the low end.',
    categories: ['Bass', 'Jazz', 'Fusion'],
    genres: ['Bass', 'Jazz'],
    techniques: ['Parallel routing', 'Split-frequency chorus'],
    engine: 'hybrid',
    complexity: 'layered',
    inspiration:
      'Fretless and melodic bass from late-1970s jazz fusion through 1980s ballads: a stable centre with movement above the fundamental.',
    performance:
      'Round is the centred amp. Air adds high-band chorus. Room adds only high-passed reflections. Singing combines both and lifts the melodic line.',
    topology: 'routed',
    before: [comp(-23), nam('svt-head'), nam('ir-ampeg-810')],
    voices: [],
    after: [],
    route: [
      {
        paths: [
          path('Round'),
          path('Air', [highPass(220), chorus()]),
          path('Room', [highPass(260), flyRoom()]),
        ],
      },
    ],
    scenes: scenes([
      ['Round', [1, 0, 0]],
      ['Air', [0.85, 0.5, 0]],
      ['Singing', [0.75, 0.55, 0.3], true],
      ['Room', [0.9, 0, 0.35]],
    ]),
  },
  {
    id: 'BS07',
    name: 'Punk Pick',
    description:
      'A fast clean bass path beside a driven bass capture and a high-passed fuzz for punk and alternative rock.',
    categories: ['Bass', 'Punk', 'Alternative rock'],
    genres: ['Bass', 'Hard rock'],
    techniques: ['Parallel routing', 'Clean blend', 'Fuzz'],
    engine: 'hybrid',
    complexity: 'complex',
    inspiration:
      'Picked punk and alternative-rock bass from the late 1970s onward: a clear low foundation under a rough midrange voice.',
    performance:
      'Verse is the fast clean path. Chorus adds the driven capture. Pick puts more attack on top. Fuzz is the broken edge for an intro or final chorus.',
    topology: 'routed',
    before: [comp(-20)],
    voices: [],
    after: [],
    route: [
      {
        paths: [
          path('Clean', [nam('bass-vintage')]),
          path('Drive', [highPass(150), nam('bass-grit')]),
          path('Fuzz', [highPass(190), fuzz()]),
        ],
      },
    ],
    scenes: scenes([
      ['Verse', [1, 0.2, 0]],
      ['Chorus', [0.8, 0.65, 0]],
      ['Pick', [0.65, 0.8, 0], true],
      ['Fuzz', [0.75, 0.25, 0.5]],
    ]),
  },
  {
    id: 'BS08',
    name: 'Modern Split',
    description:
      'A frequency-split bass rig with compressed clean lows, driven upper mids and a separate attack lane.',
    categories: ['Bass', 'Modern rock', 'Metal'],
    genres: ['Bass', 'Modern metal'],
    techniques: ['Parallel routing', 'Split-band processing'],
    engine: 'hybrid',
    complexity: 'complex',
    inspiration:
      'Modern rock and metal bass from the 1990s onward: clean compressed lows under independently driven mids and highs.',
    performance:
      'Foundation favours the clean low band. Modern adds the driven upper band. Heavy raises the grind. Clank adds the direct high-passed attack for fast riffs.',
    topology: 'routed',
    before: [comp(-21)],
    voices: [],
    after: [],
    route: [
      {
        paths: [
          path('Low band', [
            lowPass(220),
            nam('svt-head'),
            nam('ir-ampeg-810'),
          ]),
          path('Driven band', [highPass(180), nam('darkglass-rig')]),
          path('Attack', [highPass(900), saturation(2)]),
        ],
      },
    ],
    scenes: scenes([
      ['Foundation', [1, 0.25, 0]],
      ['Modern', [0.85, 0.6, 0]],
      ['Heavy', [0.7, 0.85, 0.15], true],
      ['Clank', [0.75, 0.55, 0.4]],
    ]),
  },
  {
    id: 'BS09',
    name: 'Synth Club',
    description:
      'A clean bass amp with separate sub, resonant-filter and fuzz lanes for synth-pop, dance and electronic parts.',
    categories: ['Bass', 'Synth', 'Electronic'],
    genres: ['Bass', 'Synth'],
    techniques: ['Parallel routing', 'Sub synth', 'Envelope'],
    engine: 'hybrid',
    complexity: 'layered',
    inspiration:
      'Synth-pop and electronic bass from the late 1970s onward: a real bass attack layered with sub, resonant movement and square-edged fuzz.',
    performance:
      'Analogue is the clean amp and a little sub. Deep raises the sub. Squelch adds the moving filter. Fuzz Hook supplies the aggressive electronic line. Club blends all four carefully.',
    topology: 'routed',
    before: [comp(-24), nam('bass-vintage')],
    voices: [],
    after: [],
    route: [
      {
        paths: [
          path('Clean'),
          path('Sub', [sub()]),
          path('Filter', [filter()]),
          path('Fuzz', [highPass(140), fuzz()]),
        ],
      },
    ],
    scenes: scenes([
      ['Analogue', [0.9, 0.25, 0, 0]],
      ['Deep', [0.75, 0.55, 0, 0]],
      ['Squelch', [0.55, 0.2, 0.75, 0], true],
      ['Fuzz Hook', [0.65, 0, 0, 0.65]],
      ['Club', [0.55, 0.3, 0.35, 0.25]],
    ]),
  },
  {
    id: 'BS10',
    name: 'Downshift Stage',
    description:
      'One stage bass rig that changes the whole instrument from standard pitch down to D, C-sharp or C before its clean and driven amp paths.',
    categories: ['Bass', 'Low tuning', 'Modern rock'],
    genres: ['Bass', 'Hard rock', 'Modern metal'],
    techniques: ['Pitch', 'Parallel routing', 'Scene settings'],
    engine: 'hybrid',
    complexity: 'complex',
    inspiration:
      'Modern show sets that move between standard and lower bass tunings without changing instrument: the pitch block feeds the entire amp rig.',
    performance:
      'Standard leaves the bass at pitch. Drop D lowers two semitones, C-sharp lowers three and C lowers four. Low Drive uses a separate saturated C lane. Keep the bass itself in standard tuning and check tracking with clean single notes.',
    topology: 'routed',
    before: [comp(-22)],
    voices: [],
    after: [],
    route: [
      {
        paths: [
          path('Standard'),
          path('Drop D', [
            fx('Oxidal Pitch (Stereo)', {
              semitones: -2,
              step: 0,
              window: 1,
              input_mode: 0,
            }),
          ]),
          path('C-sharp', [
            fx('Oxidal Pitch (Stereo)', {
              semitones: -3,
              step: 0,
              window: 1,
              input_mode: 0,
            }),
          ]),
          path('C', [
            fx('Oxidal Pitch (Stereo)', {
              semitones: -4,
              step: 0,
              window: 1,
              input_mode: 0,
            }),
          ]),
          path('Low drive', [
            fx('Oxidal Pitch (Stereo)', {
              semitones: -4,
              step: 0,
              window: 1,
              input_mode: 0,
            }),
            saturation(3.5),
          ]),
        ],
      },
      {
        paths: [
          path('Round amp', [nam('svt-head'), nam('ir-ampeg-810')], 1),
          path('Driven amp', [highPass(140), nam('darkglass-rig')], 0.35),
        ],
      },
    ],
    scenes: scenes([
      ['Standard', [1, 0, 0, 0, 0]],
      ['Drop D', [0, 1, 0, 0, 0]],
      ['C-sharp', [0, 0, 1, 0, 0]],
      ['C', [0, 0, 0, 1, 0]],
      ['Low Drive', [0, 0, 0, 0, 1], true],
    ]),
  },
];
