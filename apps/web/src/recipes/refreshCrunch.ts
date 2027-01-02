// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  type FactoryRecipe,
  fx,
  keyed,
  nam,
  voice,
} from '../factoryRecipes.ts';
import {
  blends,
  BLOOM,
  BLUES_METAL,
  earlyRoom,
  ECHO,
  echo,
  fuzz,
  LEAD,
  lowCutScene,
  MOTION,
  motion,
  pitchFx,
  plainRig,
  sceneRig,
  sends,
  softComp,
  verb,
  wah,
  wahLead,
  wahSweep,
} from './refreshKit.ts';

/**
 * Refreshed collection: blues, edge of breakup, British beat, psychedelic and
 * 1970s classic rock. Every rig names its captures by voice id only.
 *
 * @see docs/factory-collection.md
 */
export const refreshCrunchRecipes: FactoryRecipe[] = [
  plainRig({
    id: 'CR-01',
    name: 'Dirt Road',
    genres: ['Blues', 'Edge of breakup'],
    era: '60s',
    tier: 'full',
    description:
      'A woolly early-stack crunch that cleans up when you ease off the guitar. One capture and a small room; nothing to set up.',
    inspiration:
      'Warm, woolly British blues guitar from the mid-1960s, played loud enough to break up and still clear when you pick softly.',
    performance:
      'Use the guitar volume as the gain control: full up for crunch, rolled back to about six for a clean-ish rhythm.',
    chain: [nam('jtm45-crunch'), earlyRoom(16, 12)],
  }),
  sceneRig({
    id: 'CR-02',
    name: 'Beefy Blues Stack · Brutal',
    genres: ['Blues', 'Hard rock', 'Progressive'],
    categories: ['Scenes', 'Blues Metal'],
    era: '2000s',
    showBand: true,
    description:
      'Two high-gain amps for heavy blues riffs, a wide clean with a piezo-style attack and a wah lead that opens with your picking. Every scene drops one semitone.',
    inspiration:
      'The weight of a blues stack and the tight low strings of progressive metal, with a layered clean for picked chords.',
    performance:
      'Start on Glass Clean with the neck or middle pickup. It blends a chorused combo with a filtered copy of your guitar for a crisp attack. Push favours the stack. Brutal drives both amps hard with almost no room. Try the bridge pickup for palm mutes. Wah Lead adds Sustain, a wah that opens as you pick and echoes. Move Wah Position to start the sweep lower or higher. Pitch drops all four scenes one semitone. Set it to zero if already tuned down.',
    before: [
      keyed('gate', fx('Oxidal Gate (Stereo)', BLUES_METAL.gate)),
      pitchFx(-1),
      wah(20, 50, 75, 0, wahLead(70, { sensitivity: 65 })),
      keyed(
        'sustain',
        fx('Oxidal Sustain (Stereo)', {
          on: 0,
          mode: 0,
          drive: 42,
          sensitivity: 80,
        }),
      ),
      keyed(
        'input',
        fx('Oxidal Filter (Stereo)', { low_cut: 48, low_slope: 1, level: 0 }),
      ),
    ],
    // Sends drive the captures. Balance the stack against the
    // head and cabinet after amplification, before their shared tails.
    voices: [
      voice('Combo', nam('match-brave'), motion(MOTION.chorus, 0.45, 40, 36)),
      voice(
        'Pick',
        fx('Oxidal Filter (Stereo)', {
          low_cut: 320,
          low_slope: 1,
          high_cut: 9000,
          high_slope: 0,
        }),
      ),
      voice(
        'Stack',
        nam('mzero-high'),
        keyed(
          'stack',
          fx('Oxidal Filter (Stereo)', {
            high_cut: 8500,
            high_slope: 1,
            level: -10,
          }),
        ),
      ),
      voice(
        'Tight',
        nam('jp-2c'),
        nam('ir-mesa-os'),
        keyed(
          'tight',
          fx('Oxidal Filter (Stereo)', {
            low_cut: 72,
            low_slope: 1,
            high_cut: 20000,
            high_slope: 1,
            level: 7,
          }),
        ),
      ),
    ],
    after: [
      echo(ECHO.heads, 380, 18, 0, { age: 8, mod: 5, width: 75 }),
      verb(BLOOM.room, 1.4, 6),
      keyed('eq', fx('Oxidal EQ (Stereo)', BLUES_METAL.clean)),
    ],
    scenes: blends(
      [
        'Glass Clean',
        [1, 0.28, 0, 0],
        1.3,
        {
          echo: { mix: 14 },
          verb: { mix: 13 },
        },
      ],
      [
        'Push',
        [0, 0, 0.56, 0.36],
        1,
        {
          gate: { depth: 60 },
          input: { low_cut: 65, level: 12 },
          stack: { level: -8, high_cut: 5000 },
          tight: { level: 3, high_cut: 5000 },
          eq: BLUES_METAL.rhythm,
        },
      ],
      [
        'Brutal',
        [0, 0, 1, 1],
        0.9,
        {
          gate: { depth: 60 },
          input: { low_cut: 100, level: 12 },
          stack: { level: -11, high_cut: 7000 },
          tight: { level: 8, high_cut: 7000 },
          verb: { mix: 2 },
          eq: { ...BLUES_METAL.lead, level: 1.3 },
        },
      ],
      [
        'Wah Lead',
        [0, 0, 1, 0.85],
        1,
        {
          gate: { depth: 40 },
          input: { low_cut: 78, level: 12 },
          sustain: { on: 1 },
          wah: { mix: 50 },
          stack: { high_cut: 7000 },
          tight: { high_cut: 7000 },
          echo: { mix: 18 },
          eq: BLUES_METAL.wah,
        },
      ],
    ),
  }),
  sceneRig({
    id: 'CR-03',
    name: 'Singing Sustain',
    genres: ['Blues', 'Classic rock'],
    era: '70s',
    description:
      'Three levels of one smooth boutique amp, each with a separate cabinet impulse: clean, overdrive and a creamy, singing lead. Swap the impulse for your own to hear it in a new cabinet.',
    inspiration:
      'Liquid, sustaining lead guitar from 1970s blues-rock and Latin-rock records, where one note blooms for several seconds.',
    performance:
      'Clear is the clean amp for chords. Drive is a smooth overdrive for rhythm. Lead is the compressed, singing lead with the level lift, and Sing adds a long echo and a larger hall for slow melodies.',
    voices: [
      voice('Clear', nam('steel-clean'), nam('ir-twin')),
      voice('Drive', nam('steel-drive'), nam('ir-twin')),
      voice('Lead', nam('steel-lead'), nam('ir-twin')),
    ],
    after: [echo(ECHO.digital, 420, 32, 0), verb(BLOOM.hall, 2.2, 14)],
    scenes: blends(
      ['Clear', [1, 0, 0], 1.2],
      ['Drive', [0, 1, 0], 1.1],
      ['Lead', [0, 0, 1], 1.12],
      ['Sing', [0, 0, 1], 1.12, { echo: { mix: 30 }, verb: { mix: 24 } }],
    ),
  }),
  sceneRig({
    id: 'CR-04',
    name: 'Texas Heat',
    genres: ['Blues'],
    era: '80s',
    description:
      'A huge, sparkling clean amp with a glassy overdrive in front of a second copy of it. Both paths stay loaded between scenes.',
    inspiration:
      'Big, sparkling Texas blues of the 1980s: a loud clean amp pushed by an overdrive until it growls.',
    performance:
      'Clean is the bare amp. Shuffle adds the overdrive underneath for rhythm. Heat is the overdriven path alone, and Burn pushes it with the level lift for solos.',
    voices: [
      voice('Clean', nam('twin-srv')),
      voice('Pushed', nam('drive-glass'), nam('twin-srv')),
    ],
    after: [verb(BLOOM.spring, 1.6, 14)],
    scenes: blends(
      ['Clean', [1, 0], 1.2],
      ['Shuffle', [0.6, 0.5], 1.1],
      ['Heat', [0, 0.85], 1],
      ['Burn', [0, 1], 1.12, { verb: { mix: 24 } }],
    ),
  }),
  plainRig({
    id: 'CR-05',
    name: 'Tweed Stomp',
    genres: ['Blues', 'Classic rock'],
    era: '60s',
    tier: 'full',
    description:
      'A small tweed-style combo cranked into raw, dynamic breakup. One capture and nothing else.',
    inspiration:
      'Raw, cranked small-combo guitar from 1950s and 1960s rock and roll and blues records, where the amp is the distortion.',
    performance:
      'Play hard and it growls; play softly and it cleans up. Roll the tone knob back for a darker slide sound.',
    chain: [nam('tweed-crunch'), earlyRoom(14, 10)],
  }),
  plainRig({
    id: 'CR-06',
    name: 'Hollow Edge',
    genres: ['Edge of breakup', 'Indie'],
    era: '90s',
    tier: 'full',
    description:
      'A sparkling class-A combo at the edge of breakup with a big midrange. Plain rig.',
    inspiration:
      'Chiming, hollow, slightly breaking guitar from 1990s British and American alternative records.',
    performance:
      'Strum open chords for the shimmer and dig in for a little grit. It stays clear when you stop.',
    chain: [nam('matchless-ef86'), earlyRoom(18, 14)],
  }),
  plainRig({
    id: 'CR-07',
    name: 'Fifty Watts Of Thick',
    genres: ['Blues', 'Hard rock'],
    era: '2000s',
    description:
      'An overdrive pedal capture into a tight fifty-watt amp head and a separate vintage-voiced cabinet impulse. Swap the impulse to try your own cabinet.',
    inspiration:
      'Thick, forward, modern blues-rock guitar from the 2000s: a pedal pushing a fifty-watt head through a vintage-voiced cabinet.',
    performance:
      'Pick near the neck for warmth and the bridge for bite. The pedal capture adds the push; leave it on for a thick rhythm sound.',
    chain: [
      nam('drive-sd1'),
      nam('prs-archon'),
      nam('ir-greenback'),
      echo(ECHO.tape, 380, 26, 14),
    ],
  }),
  sceneRig({
    id: 'CR-08',
    name: 'Beat Group',
    genres: ['Pop', 'Classic rock'],
    era: '60s',
    description:
      'An early top-boost combo with bell-like highs and quick breakup, from open jangle to a pushed lead.',
    inspiration:
      'Chiming, jangly guitar from 1960s British beat records, bright and punchy with a little grit when played hard.',
    performance:
      'Jangle is the open, strummed sound. Chime drives the amp harder for rhythm. Push is full breakup for a riff, and Lift adds the level lift for a lead break.',
    before: [softComp(-30)],
    voices: [voice('Combo', nam('ac30-1965'))],
    after: [verb(BLOOM.spring, 1.3, 12)],
    scenes: sends(
      1.25,
      ['Jangle', 0.45],
      ['Chime', 0.7],
      ['Push', 1],
      ['Lift', 0.85, undefined, LEAD],
    ),
  }),
  sceneRig({
    id: 'CR-09',
    name: 'Ringing Hollow',
    genres: ['Indie', 'Pop'],
    era: '80s',
    description:
      'A flat, fast solid-state combo clean with a slow, deep tremolo, for chiming arpeggios and moody riffs.',
    inspiration:
      'Ringing, tremolo-washed guitar from 1980s British independent records, with a hollow, vocal midrange.',
    performance:
      'Ring is the plain amp for arpeggios. Tremble adds a deep tremolo. Hollow plays louder and fuller for riffs, and Wash opens a long echo for quiet passages.',
    voices: [voice('Combo', nam('jc-clean'))],
    after: [
      motion(MOTION.tremolo, 4.2, 65, 0),
      echo(ECHO.tape, 410, 36, 0),
      verb(BLOOM.plate, 1.6, 12),
    ],
    scenes: sends(
      1.2,
      ['Ring', 0.5],
      ['Tremble', 0.5, { motion: { mix: 100 } }],
      ['Hollow', 0.85, { motion: { mix: 100 } }, LEAD],
      ['Wash', 0.45, { echo: { mix: 34 }, verb: { mix: 22 } }],
    ),
  }),
  sceneRig({
    id: 'CR-10',
    name: 'Violet Fog',
    genres: ['Classic rock', 'Experimental'],
    era: '60s',
    description:
      'A loud, bright stack with an Oxidal Fuzz, an Oxidal Wah and a second path that adds an octave above, all chosen by scene.',
    inspiration:
      'Fuzzy, wah-sweeping guitar from late-1960s psychedelic rock, with an octave-up lead on top.',
    performance:
      'Stack is the clean-ish stack. Fuzz switches the fuzz on. Wah adds a wah that rocks up and down on its own; Rate sets how fast. Octave blends in a second path an octave up for the screaming lead.',
    voices: [
      voice('Stack', nam('plexi-super')),
      voice('Octave', nam('plexi-super'), pitchFx(12, 1)),
    ],
    before: [fuzz(70, 55, 0, -3), wah(15, 45, 75, 0, wahSweep(1.1, 65))],
    after: [verb(BLOOM.plate, 1.4, 10)],
    scenes: blends(
      ['Stack', [0.8, 0], 1.25],
      ['Fuzz', [0.8, 0], 1.25, { fuzz: { mix: 90 } }],
      ['Wah', [0.8, 0], 1.25, { fuzz: { mix: 90 }, wah: { mix: 100 } }],
      ['Octave', [0.8, 0.45], 1.12, { fuzz: { mix: 90 } }],
    ),
  }),
  plainRig({
    id: 'CR-11',
    name: 'Muff Sustain',
    genres: ['Classic rock', 'Grunge'],
    era: '70s',
    description:
      'A thick, sustaining fuzz pedal capture into a loud one-hundred-watt early stack. Two captures, one chain.',
    inspiration:
      'Thick, sustaining fuzz guitar from 1970s heavy-rock records, with a smooth top and a huge low end.',
    performance:
      'Play single notes and open fifths and let them ring. Roll the guitar volume back to clean up the fuzz.',
    chain: [nam('fuzz-muff'), nam('jtm45-100'), verb(BLOOM.room, 1.2, 10)],
  }),
  sceneRig({
    id: 'CR-12',
    name: 'Desert Highway',
    genres: ['Classic rock', 'Country'],
    era: '70s',
    description:
      'A chiming clean for 12-string-style arpeggios and a small cranked tweed combo for the lead, with a chorus, a tape echo and a second path that adds a harmony above for twin leads. Follows the small tweed and blackface-style combos documented for this record.',
    inspiration:
      'Chorused California country-rock of the 1970s: clean arpeggios under a slow, melodic twin lead.',
    performance:
      'Arpeggio is the chorused clean. Strum is the clean with less chorus. Solo is the lead stack with echo, and Twins blends in a second path a few semitones above for the slow twin-lead line.',
    voices: [
      voice('Clean', nam('blackface-clean')),
      voice('Lead', nam('tweed-crunch')),
      voice('Harmony', nam('tweed-crunch'), pitchFx(4, 1)),
    ],
    after: [
      motion(MOTION.chorus, 0.5, 45, 40),
      echo(ECHO.tape, 390, 26, 0),
      verb(BLOOM.hall, 1.8, 12),
    ],
    scenes: blends(
      ['Arpeggio', [1, 0, 0], 1.25],
      ['Strum', [1, 0, 0], 1.25, { motion: { mix: 15 } }],
      ['Solo', [0, 1, 0], 1.12, { motion: { mix: 15 }, echo: { mix: 24 } }],
      ['Twins', [0, 1, 0.6], 1.05, { motion: { mix: 15 }, echo: { mix: 24 } }],
    ),
  }),
  sceneRig({
    id: 'CR-13',
    name: 'Twin Gallop',
    genres: ['Heavy metal', 'Hard rock'],
    era: '80s',
    description:
      'A mid-forward master-volume amp head through a separate four-by-twelve impulse, with a second path that adds a harmony above for the twin-lead sound.',
    inspiration:
      'Galloping rhythm guitar and harmonised twin leads from early-1980s British heavy metal.',
    performance:
      'Gallop is the tight rhythm sound. Chug drives the amp harder for palm mutes. Lead lifts the level, and Harmony blends in a second path a few semitones above for the twin-lead melody.',
    before: [lowCutScene(60)],
    voices: [
      voice('Stack', nam('jcm-2204'), nam('ir-marshall-v30')),
      voice('Harmony', nam('jcm-2204'), nam('ir-marshall-v30'), pitchFx(4, 1)),
    ],
    after: [echo(ECHO.digital, 380, 22, 0), verb(BLOOM.room, 1.2, 9)],
    scenes: blends(
      ['Gallop', [0.7, 0], 1.3, { cut: { freq: 130 } }],
      ['Chug', [0.95, 0], 1.1, { cut: { freq: 45 } }],
      ['Lead', [1, 0], 1.12, { echo: { mix: 14 } }],
      ['Harmony', [1, 0.55], 1.05, { echo: { mix: 14 } }],
    ),
  }),
  plainRig({
    id: 'CR-14',
    name: 'Three Chords Loud',
    genres: ['Hard rock', 'Classic rock'],
    era: '70s',
    tier: 'full',
    description:
      'A loose, dynamic three-quarter-volume crunch with a lively top end. One capture, one chain, no scenes.',
    inspiration:
      'Loose, open power-chord rock guitar from the late 1970s: a loud amp breaking up with the guitar turned all the way up.',
    performance:
      'Play open chords and power chords with a loose right hand. The amp compresses naturally, so let the chords ring.',
    chain: [nam('plexi-slp-crunch'), earlyRoom(14, 10)],
  }),
];
