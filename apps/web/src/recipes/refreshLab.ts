// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { type FactoryRecipe, fx, nam, voice } from '../factoryRecipes.ts';
import {
  blends,
  BLOOM,
  ECHO,
  echo,
  lowCutScene,
  MOTION,
  motion,
  sceneRig,
  snapComp,
  verb,
  wah,
  wahFunk,
} from './refreshKit.ts';

/**
 * Lab rigs and show-band rigs.
 *
 * A Lab rig has one amp, cabinet or pedal per scene, all loaded at once, so a
 * scene change is instant and you can hear them back to back. Copy the one you
 * like into Mine and build on it. Show-band rigs cover a whole evening from
 * clean to heavy in one rig.
 *
 * @see docs/factory-collection.md
 */

/** One-hot scene mixes for `count` paths, named in order. */
const oneEach = (names: string[], level = 1.25, last?: number) =>
  blends(
    ...names.map((name, index): [string, number[], number] => [
      name,
      names.map((_, i) => (i === index ? 1 : 0)),
      last && index === names.length - 1 ? last : level,
    ]),
  );

export const refreshLabRecipes: FactoryRecipe[] = [
  sceneRig({
    id: 'LAB-01',
    name: 'Clean Rig Lab',
    genres: ['Clean', 'Experimental'],
    era: 'Modern',
    techniques: ['Lab'],
    categories: ['Lab', 'Scenes'],
    description:
      'Four different full-rig cleans in one rig, one per scene, with nothing else added. Hear them back to back, then copy the one you like into Mine.',
    inspiration:
      'A comparison bench for clean guitar amps from the 1960s to today: big and sparkling, jangly, hollow and rounded.',
    performance:
      'Each scene is a different amp and cabinet in one capture, set for the same volume. Play the same chords through each, then copy the one you like with Make my copy and add your own effects.',
    voices: [
      voice('Sparkle', nam('twin-srv')),
      voice('Jangle', nam('ac50-mk1')),
      voice('Hollow', nam('matchless-ef86')),
      voice('Round', nam('ac30-fawn')),
    ],
    scenes: oneEach(['Sparkle', 'Jangle', 'Hollow', 'Round'], 1.2),
  }),
  sceneRig({
    id: 'LAB-02',
    name: 'Crunch Rig Lab',
    genres: ['Classic rock', 'Experimental'],
    era: 'Modern',
    techniques: ['Lab'],
    categories: ['Lab', 'Scenes'],
    description:
      'Four different full-rig crunch amps, one per scene: raw and bright, thick and mid-heavy, loose and woolly, and open. Copy the one you like.',
    inspiration:
      'A comparison bench for crunch guitar tones from the 1960s to the 2000s, from loose and woolly to thick and mid-heavy.',
    performance:
      'Each scene is a different amp and cabinet in one capture. Play a power chord and a lead line through each, then copy the one you like into Mine.',
    voices: [
      voice('Raw', nam('plexi-super')),
      voice('Thick', nam('orange-combo')),
      voice('Woolly', nam('jtm45-crunch')),
      voice('Open', nam('plexi-slp-crunch')),
    ],
    scenes: oneEach(['Raw', 'Thick', 'Woolly', 'Open'], 1.2),
  }),
  sceneRig({
    id: 'LAB-03',
    name: 'High Gain Rig Lab',
    genres: ['Modern metal', 'Experimental'],
    era: 'Modern',
    techniques: ['Lab'],
    categories: ['Lab', 'Scenes'],
    description:
      'Four different full-rig high-gain amps, one per scene: wide, hard-edged, huge and sharp. Copy the one you like into Mine.',
    inspiration:
      'A comparison bench for modern high-gain guitar tones, from tight and modern to huge and low-tuned.',
    performance:
      'Each scene is a different amp and cabinet in one capture. Play palm-muted low notes and open chords through each, then copy the one you like.',
    voices: [
      voice('Wide', nam('5150-iii-100')),
      voice('Edge', nam('tremonti-mt')),
      voice('Huge', nam('uberschall-ultra')),
      voice('Sharp', nam('engl-lead')),
    ],
    scenes: oneEach(['Wide', 'Edge', 'Huge', 'Sharp'], 1.2),
  }),
  sceneRig({
    id: 'LAB-04',
    name: 'Amp Head Lab',
    genres: ['Hard rock', 'Experimental'],
    era: 'Modern',
    techniques: ['Lab'],
    categories: ['Lab', 'Scenes'],
    description:
      'Four different amp heads through the same cabinet impulse, one per scene. Because the cabinet is the same, you hear only the amp. Swap the impulse for your own.',
    inspiration:
      'A comparison bench for amp heads: clear and loud, chiming, smooth and dark, all through one vintage-voiced four-by-twelve.',
    performance:
      'Each scene is a different amp head into the same cabinet impulse. Replace the impulse with one of your own to hear how each head sounds in it.',
    voices: [
      voice('Clear', nam('hiwatt'), nam('ir-greenback')),
      voice('Chime', nam('ac15'), nam('ir-greenback')),
      voice('Smooth', nam('mark-iic'), nam('ir-greenback')),
      voice('Dark', nam('synergy'), nam('ir-greenback')),
    ],
    scenes: oneEach(['Clear', 'Chime', 'Smooth', 'Dark'], 1.2),
  }),
  sceneRig({
    id: 'LAB-05',
    name: 'Cabinet Lab',
    genres: ['Classic rock', 'Experimental'],
    era: 'Modern',
    techniques: ['Lab'],
    categories: ['Lab', 'Scenes'],
    description:
      'One amp head and six different cabinet impulses, one per scene. Because the amp is the same, you hear only the cabinet.',
    inspiration:
      'A comparison bench for guitar cabinets: thick, deep, warm, chiming, wide-range and punchy.',
    performance:
      'Each scene sends the same amp through a different cabinet impulse. Pick the one you like, then swap the amp or copy the rig into Mine.',
    before: [nam('jcm-2203')],
    voices: [
      voice('Thick', nam('ir-marshall-v30')),
      voice('Deep', nam('ir-orange-v30')),
      voice('Warm', nam('ir-greenback')),
      voice('Chime', nam('ir-vox')),
      voice('Wide', nam('ir-fane')),
      voice('Punchy', nam('ir-jcm900')),
    ],
    scenes: oneEach(['Thick', 'Deep', 'Warm', 'Chime', 'Wide', 'Punchy'], 1),
  }),
  sceneRig({
    id: 'LAB-06',
    name: 'Heavy Cabinet Lab',
    genres: ['Modern metal', 'Experimental'],
    era: 'Modern',
    techniques: ['Lab'],
    categories: ['Lab', 'Scenes'],
    description:
      'One tight high-gain head and six heavy cabinet impulses, one per scene: dark, dense, tight, oversized, deep and woody.',
    inspiration:
      'A comparison bench for heavy guitar cabinets, from dark and brutal to tight and focused.',
    performance:
      'Each scene sends the same head through a different heavy cabinet impulse. Play fast palm mutes and slow chords through each.',
    before: [nam('6505-tight')],
    voices: [
      voice('Dark', nam('ir-brutal')),
      voice('Dense', nam('ir-recto-heavy')),
      voice('Tight', nam('ir-mesa-st')),
      voice('Oversized', nam('ir-mesa-os')),
      voice('Deep', nam('ir-marshall-v30')),
      voice('Woody', nam('ir-marshall-g12')),
    ],
    scenes: oneEach(
      ['Dark', 'Dense', 'Tight', 'Oversized', 'Deep', 'Woody'],
      1,
    ),
  }),
  sceneRig({
    id: 'LAB-07',
    name: 'Pedal Lab',
    genres: ['Blues', 'Experimental'],
    era: 'Modern',
    techniques: ['Lab'],
    categories: ['Lab', 'Scenes'],
    description:
      'Three pedal captures and a dry path, each into the same loud amp: an open overdrive, a dense distortion and a thick fuzz. Hear what each does to one amp.',
    inspiration:
      'A comparison bench for drive pedals into a loud early stack, from open and dynamic to thick and fuzzy.',
    performance:
      'Clean is the amp on its own. Open, Dense and Fuzz add a different pedal in front of the same amp, so the only difference is the pedal.',
    voices: [
      voice('Clean'),
      voice('Open', nam('drive-ocd')),
      voice('Dense', nam('drive-bondi')),
      voice('Fuzz', nam('fuzz-muff')),
    ],
    after: [nam('jtm45-100')],
    scenes: oneEach(['Clean', 'Open', 'Dense', 'Fuzz'], 1.15),
  }),
  sceneRig({
    id: 'LAB-10',
    name: 'Plugin Pedal Lab',
    genres: ['Blues', 'Experimental'],
    era: 'Modern',
    techniques: ['Lab'],
    categories: ['Lab', 'Scenes'],
    description:
      'Four drive plugins and a dry path, each into the same open four-by-ten clean: a small overdrive, a tube-screamer-style overdrive, a grainy distortion and a sustained fuzz. Hear what each plugin does to one amp.',
    inspiration:
      'A comparison bench for the drive plugins that ship with Oxidal, from a light overdrive to a thick fuzz, all in front of one clean amp.',
    performance:
      'Clean is the amp on its own. Fly, Screamer, Grain and Sustain each put a different drive plugin in front of the same amp. Their levels are fixed, so use the guitar volume to move between clean and driven.',
    voices: [
      voice('Clean'),
      voice('Fly', fx('LittleFly', { VOLUME: 0.6 })),
      voice(
        'Screamer',
        fx('GxTubeScreamer', { fslider0_: -12, fslider2_: 0.2 }),
      ),
      voice('Grain', fx('GxRat', { DRIVE: 0.4, LEVEL: -7, TONE: 0.5 })),
      voice(
        'Sustain',
        fx('GxBigMuffPi', { SUSTAIN: 0.5, TONE: 0.5, VOLUME: 0.5 }),
      ),
    ],
    after: [nam('super-reverb-77')],
    scenes: oneEach(['Clean', 'Fly', 'Screamer', 'Grain', 'Sustain'], 1.15),
  }),
  sceneRig({
    id: 'LAB-08',
    name: 'Metal Head Lab',
    genres: ['Modern metal', 'Experimental'],
    era: 'Modern',
    techniques: ['Lab'],
    categories: ['Lab', 'Scenes'],
    description:
      'Four different metal amp heads through the same cabinet impulse, one per scene: raw, tight, hard-edged and percussive. Because the cabinet is the same, you hear only the amp, the way an amp shootout is done.',
    inspiration:
      'A comparison bench for high-gain heads, the way amp reviews are done: the same guitar and the same cabinet, with only the head changing.',
    performance:
      'Each scene is a different head into the same cabinet impulse. Play the same riff through each, then swap the impulse for your own or copy the one you like.',
    voices: [
      voice('Raw', nam('5150-early'), nam('ir-mesa-st')),
      voice('Tight', nam('6505-tight'), nam('ir-mesa-st')),
      voice('Hard', nam('engl-ironball'), nam('ir-mesa-st')),
      voice('Percussive', nam('fortin-cali'), nam('ir-mesa-st')),
    ],
    scenes: oneEach(['Raw', 'Tight', 'Hard', 'Percussive'], 1.2),
  }),
  sceneRig({
    id: 'LAB-09',
    name: 'Rectifier Boost Lab',
    genres: ['Modern metal', 'Experimental'],
    era: 'Modern',
    techniques: ['Lab'],
    categories: ['Lab', 'Scenes'],
    description:
      'One scooped, saturated amp-and-cabinet capture, with a different boost pedal in front in each scene and a dry scene to compare. Hear what each boost does to the same rig.',
    inspiration:
      'A comparison bench for boost pedals into a saturated, scooped head, from a plain tube-screamer-style boost to a tight, modified one and a dense distortion.',
    performance:
      'Dry is the amp on its own. Classic puts the standard tube-screamer-style boost in front. Tight puts the modified one in front, which keeps the low end focused. Dense puts a distortion pedal in front for a thicker, harder sound.',
    voices: [
      voice('Dry'),
      voice('Classic', nam('drive-ts9')),
      voice('Tight', nam('drive-fortin')),
      voice('Dense', nam('drive-bondi')),
    ],
    after: [nam('dual-rec-g')],
    scenes: oneEach(['Dry', 'Classic', 'Tight', 'Dense'], 0.31),
  }),
];

export const refreshShowBandRecipes: FactoryRecipe[] = [
  sceneRig({
    id: 'SB-01',
    name: 'Show Floor',
    genres: ['Pop', 'Classic rock', 'Modern metal'],
    era: 'Modern',
    showBand: true,
    description:
      'An eight-scene rig for a whole evening: a clean, a chorused clean, funk with a wah, crunch, a rock rhythm, a lead, a heavy sound and an ambient wash. Three full-rig captures cover them all.',
    inspiration:
      'A working covers-and-originals band that has one guitar sound for the night, from clean pop to crunch rock to modern heavy.',
    performance:
      'Clean and Chorus are the sparkling clean. Funk opens the wah on every stroke. Crunch and Rock are the hot-rodded crunch, and Lead adds an echo and the level lift. Heavy is the modern high-gain amp, and Ambient is the clean with a long shimmering hall.',
    before: [wah(15, 45, 75, 0, wahFunk(65)), snapComp()],
    voices: [
      voice('Clean', nam('twin-srv')),
      voice('Crunch', nam('friedman-plexi')),
      voice('Heavy', nam('5150-iii-50')),
    ],
    after: [
      motion(MOTION.chorus, 0.5, 45, 0),
      echo(ECHO.tape, 400, 28, 0),
      verb(BLOOM.hall, 1.8, 10),
    ],
    scenes: blends(
      ['Clean', [1, 0, 0], 1.25],
      ['Chorus', [1, 0, 0], 1.25, { motion: { mix: 55 } }],
      ['Funk', [1, 0, 0], 1, { wah: { mix: 100 } }],
      ['Crunch', [0, 0.7, 0], 1.25],
      ['Rock', [0, 1, 0], 1.12],
      ['Lead', [0, 1, 0], 1.12, { echo: { mix: 22 } }],
      ['Heavy', [0, 0, 1], 1.1],
      [
        'Ambient',
        [1, 0, 0],
        1.25,
        { motion: { mix: 40 }, verb: { mode: BLOOM.shimmer, mix: 32 } },
      ],
    ),
  }),
  sceneRig({
    id: 'SB-02',
    name: 'Cover Night',
    genres: ['Classic rock', 'Pop', 'Hard rock'],
    era: '80s',
    showBand: true,
    description:
      'A seven-scene rig for a classic-rock covers set: a warm clean, a chiming clean, a blues crunch, a rock rhythm, a solo, a ballad and an anthem. Three captures from the 1960s to the 1980s cover the set.',
    inspiration:
      'A covers band playing 1960s to 1980s rock: clean verses, a hot-rodded crunch for the choruses and a singing lead for the solos.',
    performance:
      'Clean and Chime are the warm clean. Blues is the crunch backed off, and Rock is the crunch driven. Solo is the lead stack with the level lift and an echo, Ballad is the clean with a big hall, and Anthem is the lead stack driven for the last chorus.',
    voices: [
      voice('Clean', nam('super-reverb-77')),
      voice('Crunch', nam('jmp-2203-drive')),
      voice('Lead', nam('yjm-lead')),
    ],
    after: [
      motion(MOTION.chorus, 0.5, 40, 0),
      echo(ECHO.tape, 410, 26, 0),
      verb(BLOOM.hall, 1.8, 10),
    ],
    scenes: blends(
      ['Clean', [1, 0, 0], 1.25],
      ['Chime', [1, 0, 0], 1.25, { motion: { mix: 50 } }],
      ['Blues', [0.55, 0.45, 0], 1.3],
      ['Rock', [0, 1, 0], 1.15],
      ['Solo', [0, 0, 1], 1.12, { echo: { mix: 22 } }],
      ['Ballad', [1, 0, 0], 1.25, { motion: { mix: 50 }, verb: { mix: 24 } }],
      ['Anthem', [0, 0, 1], 1.1],
    ),
  }),
  sceneRig({
    id: 'SB-03',
    name: 'Wedding Band',
    genres: ['Pop', 'Country', 'Soul and R&B'],
    era: 'Modern',
    showBand: true,
    description:
      'A six-scene rig for pop, country, soul and rock at an event: a sparkling clean, a chorused ballad, country twang, a soul tremolo, a rock crunch and a lead.',
    inspiration:
      'A function band that plays everything from soul to country to pop-rock in a single evening, with fast changes between songs.',
    performance:
      'Sparkle is the open clean. Ballad adds chorus and a big hall. Twang is the edge-of-breakup amp with a slapback. Soul is the clean with a slow tremolo, Rock is the crunch, and Lead adds an echo and the level lift.',
    voices: [
      voice('Clean', nam('two-rock-clean')),
      voice('Edge', nam('deluxe-boost')),
      voice('Drive', nam('friedman-plexi')),
    ],
    after: [
      motion(MOTION.chorus, 0.5, 40, 0),
      echo(ECHO.bucket, 110, 12, 0),
      verb(BLOOM.spring, 1.6, 12),
    ],
    scenes: blends(
      ['Sparkle', [1, 0, 0], 1.25],
      [
        'Ballad',
        [1, 0, 0],
        1.25,
        { motion: { mix: 50 }, verb: { mode: BLOOM.hall, mix: 22 } },
      ],
      ['Twang', [0, 1, 0], 1.2, { echo: { mix: 22 } }],
      [
        'Soul',
        [1, 0, 0],
        1.25,
        { motion: { mode: MOTION.tremolo, rate: 3.4, depth: 45, mix: 100 } },
      ],
      ['Rock', [0, 0, 1], 1.12],
      [
        'Lead',
        [0, 0, 1],
        1.12,
        { echo: { mode: ECHO.tape, time: 400, feedback: 28, mix: 22 } },
      ],
    ),
  }),
  sceneRig({
    id: 'SB-04',
    name: 'Metal Cover Set',
    genres: ['Heavy metal', 'Thrash', 'Modern metal'],
    era: 'Modern',
    showBand: true,
    description:
      'A six-scene rig for a metal covers set: a clean chorused intro, a classic crunch, a thrash rhythm, a lead, a breakdown and a ballad. Three amp heads with separate cabinet impulses.',
    inspiration:
      'A covers band playing 1980s heavy metal through modern thrash: a clean intro, a galloping crunch and a tight, heavy rhythm.',
    performance:
      'Intro is the chorused clean. Crunch is the classic stack for 1980s riffs. Thrash is the tight, modern head, and Lead adds an echo and the level lift. Breakdown opens the low end, and Ballad is the clean with a big hall.',
    before: [lowCutScene(60)],
    voices: [
      voice('Clean', nam('jc-warm'), nam('ir-twin')),
      voice('Crunch', nam('jmp-2203-drive')),
      voice('Heavy', nam('6505-tight'), nam('ir-brutal')),
    ],
    after: [
      motion(MOTION.chorus, 0.5, 45, 0),
      echo(ECHO.digital, 380, 24, 0),
      verb(BLOOM.hall, 1.8, 8),
    ],
    scenes: blends(
      ['Intro', [1, 0, 0], 1.3, { motion: { mix: 55 } }],
      ['Crunch', [0, 1, 0], 1.15],
      ['Thrash', [0, 0, 0.9], 1.25, { cut: { freq: 150 } }],
      ['Lead', [0, 0, 1], 1.12, { echo: { mix: 20 } }],
      ['Breakdown', [0, 0, 1], 1.1, { cut: { freq: 40 } }],
      ['Ballad', [1, 0, 0], 1.3, { motion: { mix: 50 }, verb: { mix: 24 } }],
    ),
  }),
];
