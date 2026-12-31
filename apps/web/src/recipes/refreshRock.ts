// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { type FactoryRecipe, nam, voice } from '../factoryRecipes.ts';
import {
  blends,
  BLOOM,
  ECHO,
  echo,
  LEAD,
  lowCutScene,
  MOTION,
  motion,
  pitchFx,
  plainRig,
  sceneRig,
  sends,
  softComp,
  sustainFx,
  verb,
  wah,
  wahLead,
} from './refreshKit.ts';

/**
 * Refreshed collection: 1980s and 1990s hard rock, shred, grunge, post-grunge,
 * Britpop, punk and glam. Every rig names its captures by voice id only.
 *
 * @see docs/factory-collection.md
 */
export const refreshRockRecipes: FactoryRecipe[] = [
  sceneRig({
    id: 'RK-01',
    name: 'Sunset Riff',
    genres: ['Hard rock', 'Classic rock'],
    era: '80s',
    showBand: true,
    description:
      'A hot master-volume stack for 1980s hard-rock riffs and singing leads, with an Oxidal Wah that opens with your picking for a vocal solo and a slow echo for the lead.',
    inspiration:
      'Raw, loud hard-rock guitar from late-1980s Los Angeles: a hot stack, a neck-pickup lead and a wah for the solo.',
    performance:
      'Riff is the tight rhythm sound. Crunch drives the stack harder for choruses. Lead lifts the level and adds a digital echo. Cry opens the wah on every note under the lead for the vocal solo sound. Documented for this era: a master-volume 100-watt head, a lot of wah and a digital delay, with the guitar tuned a half step down.',
    before: [wah(28, 45, 75, 0, wahLead(55)), lowCutScene(60)],
    voices: [voice('Stack', nam('jmp-2203-drive'))],
    after: [echo(ECHO.digital, 360, 22, 0), verb(BLOOM.room, 1.2, 10)],
    scenes: sends(
      1.25,
      ['Riff', 0.75, { cut: { freq: 125 } }],
      ['Crunch', 1],
      ['Lead', 1, { echo: { mix: 20 } }, LEAD],
      ['Cry', 1, { echo: { mix: 20 }, wah: { mix: 100 } }, LEAD],
    ),
  }),
  sceneRig({
    id: 'RK-02',
    name: 'Northern Lights',
    genres: ['Hard rock', 'Pop'],
    era: '80s',
    description:
      'A chorused rack clean for ballad chords and an 80s stack for riffs and leads, with a big hall for the chorus.',
    inspiration:
      'Late-1980s European hard rock and power ballads: a clean, chorused intro that breaks into a bright stack and a melodic lead.',
    performance:
      'Ballad is the chorused clean. Rock is the bright stack for riffs. Lead adds a short echo and the level lift. Anthem opens the hall for the big chorus.',
    voices: [
      voice('Clean', nam('rockman-clean')),
      voice('Stack', nam('jmp-2203-drive')),
    ],
    after: [
      motion(MOTION.chorus, 0.5, 45, 0),
      echo(ECHO.digital, 360, 22, 0),
      verb(BLOOM.hall, 1.8, 10),
    ],
    scenes: blends(
      ['Ballad', [1, 0], 1.3, { motion: { mix: 55 } }],
      ['Rock', [0, 0.85], 1.2],
      ['Lead', [0, 1], 1.12, { echo: { mix: 18 } }],
      ['Anthem', [0, 1], 1.1, { verb: { mix: 24 } }],
    ),
  }),
  sceneRig({
    id: 'RK-03',
    name: 'Starlit Lead',
    genres: ['Hard rock', 'Progressive'],
    era: '80s',
    description:
      'A solid-state clean amp and the same amp pushed by a bright distortion pedal, with an Oxidal Wah, a chorus and an echo you bring in by scene. Built around the gear documented for late-1980s melodic instrumental rock.',
    inspiration:
      'Sustaining, melodic instrumental rock guitar from the late 1980s: a clean-channel solid-state amp driven by a distortion pedal, with a wah, a chorus and a long echo.',
    performance:
      'Rhythm is the clean amp. Lead is the distortion pedal into the same amp with the level lift. Wah opens with your picking under the lead. Echo adds a long digital repeat and the chorus for slow melodies.',
    before: [wah(28, 45, 75, 0, wahLead(55))],
    voices: [
      voice('Rhythm', nam('jc-warm'), nam('ir-twin')),
      voice('Lead', nam('ds1-drive'), nam('jc-warm'), nam('ir-twin')),
    ],
    after: [
      motion(MOTION.chorus, 0.4, 40, 0),
      echo(ECHO.digital, 440, 30, 0),
      verb(BLOOM.plate, 1.6, 10),
    ],
    scenes: blends(
      ['Rhythm', [1, 0], 1.3],
      ['Lead', [0, 1], 1.12, { motion: { mix: 25 } }],
      ['Wah', [0, 1], 1.12, { motion: { mix: 25 }, wah: { mix: 100 } }],
      ['Echo', [0, 1], 1.12, { motion: { mix: 45 }, echo: { mix: 32 } }],
    ),
  }),
  sceneRig({
    id: 'RK-04',
    name: 'Vocal Lead',
    genres: ['Hard rock', 'Experimental'],
    era: '80s',
    description:
      'A dense, creamy lead stack with an Oxidal Sustain, an Oxidal Wah and a second path an octave down for thick, vocal lead lines.',
    inspiration:
      'Singing, wide-vibrato lead guitar from late-1980s virtuoso rock, with a long sustain and an octave below on the big notes.',
    performance:
      'Rhythm is the plain stack. Lead turns on the Sustain. Wah opens with your picking under the lead. Thick blends in a second path an octave down for the biggest single notes.',
    voices: [
      voice('Stack', nam('slo-drive')),
      voice('Octave down', nam('slo-drive'), pitchFx(-12, 1)),
    ],
    before: [sustainFx(55, 0), wah(28, 45, 75, 0, wahLead(55))],
    after: [echo(ECHO.digital, 400, 26, 0), verb(BLOOM.hall, 2, 12)],
    scenes: blends(
      ['Rhythm', [0.75, 0], 1.3],
      ['Lead', [1, 0], 1.12, { sustain: { on: 1 }, echo: { mix: 18 } }],
      [
        'Wah',
        [1, 0],
        1.12,
        {
          sustain: { on: 1 },
          echo: { mix: 18 },
          wah: { mix: 100 },
        },
      ],
      ['Thick', [1, 0.4], 1.05, { sustain: { on: 1 }, echo: { mix: 18 } }],
    ),
  }),
  sceneRig({
    id: 'RK-05',
    name: 'Brit Wall',
    genres: ['Indie', 'Classic rock'],
    era: '90s',
    description:
      'A thick, woolly British combo, from a loose verse to a wall of chords, with a tape echo for the lead. The gear follows what is documented for this style: a loud combo, the guitar turned up and a tape echo as the only effect.',
    inspiration:
      'Wall-of-sound guitar from 1990s British pop-rock: a loud, thick British combo, simple and direct, with a tape echo on the lead.',
    performance:
      'Verse is the loose, open combo. Wall drives it hard for big strummed chords. Lead lifts the level and adds a short tape echo, and Echo opens a longer repeat for a quiet moment.',
    voices: [voice('Combo', nam('bluesbreaker-crunch'))],
    after: [echo(ECHO.tape, 300, 26, 0), verb(BLOOM.room, 1.2, 10)],
    scenes: sends(
      1.25,
      ['Verse', 0.55],
      ['Wall', 0.95],
      ['Lead', 1, { echo: { mix: 18 } }, LEAD],
      ['Echo', 0.55, { echo: { mix: 30, time: 420, feedback: 36 } }],
    ),
  }),
  sceneRig({
    id: 'RK-06',
    name: 'Basement Tapes',
    genres: ['Grunge', 'Indie'],
    era: '90s',
    description:
      'A clean, chorused verse and a crushing fuzz-and-stack chorus, for the quiet-loud contrast of early-1990s alternative rock.',
    inspiration:
      'Quiet-loud alternative rock of the early 1990s: a clean chorused verse and a fuzzed, distorted chorus.',
    performance:
      'Verse is the clean chorused combo. Crush is the fuzz into a loud stack. Squeal pushes it harder with the level lift, and Break pulls back to the clean for a quiet bridge.',
    before: [lowCutScene(60)],
    voices: [
      voice('Verse', nam('deluxe-clean')),
      voice('Crush', nam('fuzz-muff'), nam('jcm-2204'), nam('ir-marshall-g12')),
    ],
    after: [motion(MOTION.chorus, 0.5, 40, 0), verb(BLOOM.room, 1.1, 9)],
    scenes: blends(
      ['Verse', [1, 0], 1.3, { motion: { mix: 40 } }],
      ['Crush', [0, 0.85], 1.1],
      ['Squeal', [0, 1], 1.12, { cut: { freq: 200 }, verb: { mix: 18 } }],
      ['Break', [1, 0], 1.3],
    ),
  }),
  sceneRig({
    id: 'RK-07',
    name: 'Wah Cellar',
    genres: ['Grunge', 'Heavy metal'],
    era: '90s',
    description:
      'A dark, heavy head through a separate impulse with an Oxidal Wah in front, for slow, heavy riffs that talk.',
    inspiration:
      'Dark, slow, heavy riffs from early-1990s Seattle rock, where a wah shapes the whole riff.',
    performance:
      'Heavy is the dark stack. Wah opens the Oxidal Wah with every note of the riff, so it talks. Open moves the same sweep toward the toe for the screaming bridge, and Soft backs off the drive for the verse.',
    before: [
      wah(10, 45, 75, 0, wahLead(60, { release: 220 })),
      lowCutScene(60),
    ],
    voices: [voice('Stack', nam('orange-dark'), nam('ir-orange-v30'))],
    after: [verb(BLOOM.room, 1.2, 8)],
    scenes: sends(
      1.25,
      ['Heavy', 0.95],
      ['Wah', 0.95, { wah: { mix: 100 } }, 0.9],
      ['Open', 1, { wah: { mix: 100, position: 45, depth: 45 } }, 0.95],
      ['Soft', 0.5, { cut: { freq: 180 }, verb: { mix: 18 } }],
    ),
  }),
  sceneRig({
    id: 'RK-08',
    name: 'Shimmer Arena',
    genres: ['Hard rock', 'Pop'],
    era: '2000s',
    description:
      'An edge-of-breakup verse, a big hot-rodded chorus and a lead, with a chorused clean for the ballad. For arena-rock radio songs.',
    inspiration:
      'Polished 2000s post-grunge and arena rock: a clean-edge verse, a big wall of crunch for the chorus and a chorused ballad.',
    performance:
      'Verse is the edge-of-breakup amp. Chorus is the big crunch. Lead adds the level lift and a slow echo, and Ballad pulls back to the verse amp with a wide chorus.',
    voices: [
      voice('Edge', nam('matchless-drive')),
      voice('Chorus', nam('tremonti-mt')),
    ],
    after: [
      motion(MOTION.chorus, 0.45, 40, 0),
      echo(ECHO.digital, 400, 24, 0),
      verb(BLOOM.hall, 1.8, 10),
    ],
    scenes: blends(
      ['Verse', [0.8, 0], 1.25],
      ['Chorus', [0, 1], 1.1],
      ['Lead', [0, 1], 1.12, { echo: { mix: 20 } }],
      ['Ballad', [0.6, 0], 1.35, { motion: { mix: 50 }, verb: { mix: 20 } }],
    ),
  }),
  plainRig({
    id: 'RK-09',
    name: 'Basement Show',
    genres: ['Punk', 'Hard rock'],
    era: '70s',
    description:
      'A loud, raw stack through a separate four-by-twelve impulse. No effects, no scenes: plug in and play fast.',
    inspiration:
      'Raw, loud, fast guitar from 1970s punk records: a cranked stack, no effects and nothing to set.',
    performance:
      'Turn the guitar all the way up and play downstrokes. Roll the guitar volume back slightly to cut through a drum kit in a small room.',
    tier: 'full',
    chain: [nam('bja-high'), nam('ir-greenback')],
  }),
  plainRig({
    id: 'RK-10',
    name: 'Skate Park',
    genres: ['Punk', 'Pop'],
    era: '2000s',
    description:
      'A loud, crunchy hundred-watt British stack with its cabinet and a light compressor in front, for fast power chords. Plain rig.',
    inspiration:
      'Tight, fast, bright power-chord guitar from 2000s pop-punk records, with a clean low end.',
    performance:
      'Play fast eighth-note power chords with palm mutes. Dig in for the choruses; the amp cleans up a little when you play softer or roll the guitar volume back.',
    chain: [softComp(-26), nam('bja-super-lead'), verb(BLOOM.room, 0.9, 7)],
  }),
  sceneRig({
    id: 'RK-11',
    name: 'Sunset Strip Glam',
    genres: ['Hard rock', 'Heavy metal'],
    era: '80s',
    description:
      'A dense, cutting 1980s stack with a wide chorus and a big echo, for glam-metal riffs, ballads and solos.',
    inspiration:
      'Bright, chorused glam metal of the late 1980s: a tight stack, a wide chorus on the ballad and a big echo on the solo.',
    performance:
      'Riff is the tight stack. Wide adds the chorus for the ballad verse. Solo lifts the level and adds a big echo, and Gang drives the amp harder for shout-along choruses.',
    before: [lowCutScene(60)],
    voices: [voice('Stack', nam('slo-ltd'), nam('ir-marshall-v30'))],
    after: [
      motion(MOTION.chorus, 0.55, 45, 0),
      echo(ECHO.digital, 380, 26, 0),
      verb(BLOOM.plate, 1.6, 12),
    ],
    scenes: sends(
      1.25,
      ['Riff', 0.8, { cut: { freq: 125 } }],
      ['Wide', 0.6, { motion: { mix: 55 } }],
      ['Solo', 1, { echo: { mix: 24 } }, LEAD],
      ['Gang', 1, { verb: { mix: 22 } }],
    ),
  }),
  sceneRig({
    id: 'RK-12',
    name: 'Arena Voice',
    genres: ['Pop', 'Hard rock'],
    era: '80s',
    description:
      'A clear, loud head for rhythm and a singing lead stack, with a slow chorus and a long hall. For arena-rock and AOR sets.',
    inspiration:
      'Open, melodic arena rock of the early 1980s: clear rhythm chords with a singing, sustained lead on top.',
    performance:
      'Chime is the clear, loud head for open chords. Drive pushes it for riffs. Lead switches to the singing lead stack with the level lift, and Ballad adds the chorus and hall.',
    voices: [
      voice('Rhythm', nam('hiwatt'), nam('ir-vox')),
      voice('Lead', nam('yjm-lead')),
    ],
    after: [
      motion(MOTION.chorus, 0.4, 35, 0),
      echo(ECHO.tape, 410, 26, 0),
      verb(BLOOM.hall, 1.9, 12),
    ],
    scenes: blends(
      ['Chime', [0.6, 0], 1.3],
      ['Drive', [1, 0], 1.15],
      ['Lead', [0, 1], 1.12, { echo: { mix: 18 } }],
      ['Ballad', [0.5, 0], 1.35, { motion: { mix: 50 }, verb: { mix: 22 } }],
    ),
  }),
  sceneRig({
    id: 'RK-13',
    name: 'Cathedral Riff',
    genres: ['Heavy metal', 'Hard rock'],
    era: '80s',
    description:
      'A hard-driven British stack and cabinet in one capture, with an Oxidal Sustain for long, dramatic leads. For slow, heavy riffs with a lot of space. The capture is a community profile made for this style.',
    inspiration:
      'Slow, dramatic heavy metal of the early 1980s: a fat stack on big, open riffs and a long, soaring lead.',
    performance:
      'Riff is the fat, open stack. Gallop picks up the pace with a tighter drive. Lead turns the Sustain on with the level lift, and Soar adds a big hall for the long final note.',
    voices: [voice('Stack', nam('holy-diver-stack'))],
    before: [sustainFx(55, 0), lowCutScene(60)],
    after: [echo(ECHO.tape, 430, 28, 0), verb(BLOOM.hall, 2, 10)],
    scenes: sends(
      1.25,
      ['Riff', 0.8, { cut: { freq: 125 } }],
      ['Gallop', 1, { cut: { freq: 45 } }],
      ['Lead', 1, { sustain: { on: 1 }, echo: { mix: 18 } }, LEAD],
      [
        'Soar',
        1,
        { sustain: { on: 1 }, echo: { mix: 26 }, verb: { mix: 26 } },
        LEAD,
      ],
    ),
  }),
];
