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
  ECHO,
  echo,
  fuzz,
  MOTION,
  motion,
  pitchFx,
  sceneRig,
  sends,
  snapComp,
  softComp,
  verb,
  wah,
  wahLead,
} from './refreshKit.ts';

/** Four playable scenes per style. Artist names live in the search index.
 * @see docs/factory-collection.md
 */
export const styleRecipes: FactoryRecipe[] = [
  sceneRig({
    id: 'ST-01',
    name: 'Amazon Groove',
    genres: ['Funk', 'Surf'],
    categories: ['Cumbia', 'Psychedelic'],
    era: '70s',
    description:
      'Amazonian cumbia with a touch-sensitive auto-wah, a clean combo and short spring reflections. Pick harder to open the filter.',
    inspiration:
      'The clipped rhythm and bright, swirling single-note lines of Peruvian chicha.',
    performance:
      'Quack follows pick accents. Dry takes out the filter. Fuzz adds grain behind it. Echo answers short phrases with a tape repeat.',
    before: [
      keyed(
        'filter',
        fx('FOMP Auto-wah', {
          drive: 5,
          decay: 0.22,
          range: 0.72,
          freq: 0.3,
          mix: 0.8,
        }),
      ),
      fuzz(32, 58, 0),
    ],
    voices: [voice('Combo', nam('super-reverb-65'))],
    after: [echo(ECHO.tape, 230, 22, 0), verb(BLOOM.spring, 1.1, 15)],
    scenes: sends(
      1,
      ['Quack', 0.88],
      ['Dry', 0.9, { filter: { mix: 0 }, verb: { mix: 5 } }],
      ['Fuzz', 0.8, { fuzz: { mix: 48 } }],
      ['Echo', 0.9, { echo: { mix: 28 }, filter: { mix: 0.45 } }],
    ),
  }),
  sceneRig({
    id: 'ST-02',
    name: 'Parade Echo',
    genres: ['Folk', 'Experimental'],
    categories: ['Psychedelic'],
    era: 'Modern',
    description:
      'A Thai electric phin-inspired guitar sound with light grit, a phaser and quick repeats. Play a high melody over a ringing open string.',
    inspiration:
      'Thai psychedelic folk and the repeated picking patterns of electric phin ensembles.',
    performance:
      'Parade adds a quick echo to the moving filter. Drone slows it down. Pick leaves the dry attack. Spinning pushes the fuzz and speeds up the sweep.',
    before: [fuzz(28, 65, 25), motion(MOTION.phaser, 0.82, 62, 58)],
    voices: [voice('Chime', nam('match-brave'))],
    after: [echo(ECHO.digital, 170, 20, 26)],
    scenes: sends(
      1,
      ['Parade', 0.8],
      [
        'Drone',
        0.82,
        {
          motion: { rate: 0.24, depth: 85 },
          echo: { time: 340, mix: 36, feedback: 38 },
        },
      ],
      ['Pick', 1, { motion: { mix: 0 }, fuzz: { mix: 0 }, echo: { mix: 0 } }],
      [
        'Spinning',
        0.8,
        { motion: { rate: 2.1 }, fuzz: { mix: 48 }, echo: { mix: 13 } },
      ],
    ),
  }),
  sceneRig({
    id: 'ST-03',
    name: 'Porch Run',
    genres: ['Country', 'Folk'],
    categories: ['Bluegrass'],
    era: '60s',
    techniques: ['Flatpicking'],
    description:
      'A dry bluegrass flatpicking sound for a pickup or acoustic guitar. A gentle low-mid cut leaves space between bass strokes and the melody.',
    inspiration:
      'Acoustic string bands with alternating bass notes and quick, even treble runs.',
    performance:
      'Flatpick keeps the initial attack. Boom Chick softens the top for rhythm. Room adds reflections for a solo instrument. Lead brings out the treble run.',
    voices: [
      voice(
        'Pickup',
        keyed(
          'wood',
          fx('ZamEQ2', {
            boost1: -2,
            bw1: 1,
            f1: 320,
            boost2: 1.5,
            bw2: 1,
            f2: 3100,
          }),
        ),
        softComp(-22),
      ),
    ],
    after: [verb(BLOOM.room, 0.55, 5)],
    scenes: sends(
      1,
      ['Flatpick', 1],
      [
        'Boom Chick',
        0.9,
        { wood: { boost1: 1, boost2: -2 }, verb: { mix: 0 } },
      ],
      ['Room', 1, { verb: { mix: 21, decay: 1.05 } }],
      ['Lead', 1, { wood: { boost1: -3, boost2: 3 }, verb: { mix: 9 } }],
    ),
  }),
  sceneRig({
    id: 'ST-04',
    name: 'Low Pocket',
    genres: ['Funk', 'Jazz'],
    categories: ['Jazz Fusion'],
    era: 'Modern',
    techniques: ['Baritone', 'Muted sixteenths'],
    description:
      'Baritone funk with the guitar shifted down five semitones. Short compression keeps muted sixteenths even through a clean amp.',
    inspiration:
      'Low-register instrumental funk with dry syncopated chords and clipped bass figures.',
    performance:
      'Baritone shifts the whole line down a fourth. Snap adds a clean octave above the low line. Grind blends in fuzz. Natural returns to concert pitch.',
    voices: [
      voice('Low', pitchFx(-5)),
      voice('Upper', pitchFx(7)),
      voice('Natural'),
    ],
    after: [snapComp(), fuzz(37, 52, 0), nam('studio-clean')],
    scenes: blends(
      ['Baritone', [1, 0, 0]],
      ['Snap', [0.85, 0.3, 0]],
      ['Grind', [1, 0, 0], 1, { fuzz: { mix: 43 } }],
      ['Natural', [0, 0, 1]],
    ),
  }),
  sceneRig({
    id: 'ST-05',
    name: 'Bare Wire',
    genres: ['Indie', 'Clean', 'Jazz'],
    categories: ['Alternative'],
    era: '80s',
    description:
      'A fast solid-state clean and a matching cabinet. Switch between an exposed pick attack and a round compressed jazz sound.',
    inspiration:
      'Sparse alternative guitar lines and the clear, long notes of electric jazz.',
    performance:
      'Wire is the uncompressed sound. Round puts the compressor before the amp. Repeat adds a single answering note. Ripple adds a shallow tremolo.',
    voices: [voice('Direct'), voice('Round', softComp(-33))],
    after: [
      nam('jc-glass'),
      nam('ir-jc'),
      motion(MOTION.tremolo, 3.8, 48, 0),
      echo(ECHO.digital, 285, 10, 0),
      verb(BLOOM.room, 0.75, 6),
    ],
    scenes: blends(
      ['Wire', [1, 0]],
      ['Round', [0, 0.9], 1, { verb: { mix: 14 } }],
      ['Repeat', [0, 1], 1, { echo: { mix: 26 } }],
      ['Ripple', [1, 0], 1, { motion: { mix: 70 } }],
    ),
  }),
  sceneRig({
    id: 'ST-06',
    name: 'Corner Lights',
    genres: ['Indie', 'Pop', 'Punk'],
    categories: ['Dance Rock', 'Emo', 'Power Pop'],
    era: '2000s',
    description:
      'Bright dance rock arpeggios and thick emo power chords through one crunchy stack. Two different drive paths share the same amp.',
    inspiration:
      'Early 2000s dance rock and power pop with ringing upper strings over tight downstrokes.',
    performance:
      'Arpeggio uses a mid-forward overdrive. Chords swaps in a harder distortion. Verse goes straight to the stack. Lead adds a 360 ms repeat.',
    voices: [
      voice('Boost', nam('drive-sd1')),
      voice('Distortion', fx('GxRat', { DRIVE: 0.46, LEVEL: -7, TONE: 0.53 })),
      voice('Direct'),
    ],
    after: [
      nam('bja-super-lead'),
      echo(ECHO.digital, 360, 23, 0),
      verb(BLOOM.room, 0.95, 9),
    ],
    scenes: blends(
      ['Arpeggio', [0.65, 0, 0]],
      ['Chords', [0, 1, 0], 1, { verb: { mix: 4 } }],
      ['Verse', [0, 0, 0.45]],
      ['Lead', [1, 0, 0], 1, { echo: { mix: 21 } }],
    ),
  }),
  sceneRig({
    id: 'ST-07',
    name: 'Blue Hammer · Half Step',
    genres: ['Blues', 'Hard rock', 'Modern metal'],
    categories: ['Blues Metal'],
    era: 'Modern',
    techniques: ['Guitar volume', 'Palm muting', 'Wide vibrato'],
    description:
      'Blues metal with a thick low-mid punch, a separate open blues combo and a tight metal head. The opening stack takes its gain from the amp.',
    inspiration:
      'High-gain blues with a half-step drop, wide bends and a focused four-by-twelve for heavy rhythm.',
    performance:
      'Pitch drops standard tuning one semitone in every scene. Thick starts on the hot stack. Roll the guitar volume back to clean it up. Blues switches to the warmer combo. Brutal tightens palm mutes. Lead mixes in a wah before the stack that opens as you pick. Hold a bend while it closes and let the 315 ms echo answer.',
    before: [
      keyed('gate', fx('Oxidal Gate (Stereo)', BLUES_METAL.gate)),
      pitchFx(-1),
      wah(20, 50, 75, 0, wahLead(70, { sensitivity: 65 })),
      keyed('input', fx('Oxidal Filter (Stereo)', { level: 0 })),
    ],
    voices: [
      voice('Stack', nam('mzero-high')),
      voice('Blues', nam('bluesbreaker-crunch')),
      voice(
        'Metal',
        fx('Oxidal Filter (Stereo)', { low_cut: 34, low_slope: 0 }),
        nam('diezel-rhythm'),
        nam('ir-marshall-v30'),
      ),
    ],
    after: [
      echo(ECHO.digital, 315, 21, 0),
      verb(BLOOM.room, 0.85, 5),
      keyed('eq', fx('Oxidal EQ (Stereo)', BLUES_METAL.flat)),
    ],
    // Provisional output gains keep the hotter full rigs below unity.
    scenes: blends(
      [
        'Thick',
        [1, 0, 0],
        0.45,
        {
          gate: { depth: 60 },
          input: { level: 8 },
          eq: {
            low: 3,
            low_freq: 160,
            low_mid: -4,
            low_mid_freq: 380,
            high_mid: 1,
            high_mid_freq: 1500,
            high: -2,
          },
        },
      ],
      ['Blues', [0, 0.7, 0], 0.47, { verb: { mix: 12 } }],
      ['Brutal', [0, 0, 1], 1.58, { verb: { mix: 0 } }],
      [
        'Lead',
        [1, 0, 0],
        0.42,
        {
          gate: { depth: 40 },
          input: { level: 10 },
          wah: { mix: 50 },
          eq: {
            low: 1.5,
            low_freq: 160,
            low_mid: -3.5,
            low_mid_freq: 290,
            high_mid: 3,
            high_mid_freq: 1800,
            high: -1,
          },
          echo: { mix: 18 },
          verb: { mix: 8 },
        },
      ],
    ),
  }),
];
