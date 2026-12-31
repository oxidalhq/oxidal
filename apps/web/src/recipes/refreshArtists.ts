// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  type FactoryRecipe,
  fx,
  keyed,
  level,
  nam,
  voice,
} from '../factoryRecipes.ts';
import {
  blends,
  BLOOM,
  ECHO,
  echo,
  fuzz,
  highCut,
  lowCutScene,
  MOTION,
  motion,
  pitchFx,
  preEq,
  sceneRig,
  snapComp,
  softComp,
  sustainFx,
  swellFx,
  verb,
  wah,
  wahFunk,
  wahLead,
} from './refreshKit.ts';

/**
 * Rigs that follow publicly documented amps and pedal orders from rock,
 * metal, indie and fusion guitar, built with the drive plugins and Oxidal's
 * own effects. The plugins are the nearest sound, not copies of any pedal;
 * the captures are fixed at the settings they were recorded at. The sources
 * are in the private research notes. Product text names no artist or maker.
 *
 * @see docs/factory-collection.md
 */

const LEAD = 1.12;
const fly = (volume = 0.55) => fx('LittleFly', { VOLUME: volume });
const grain = (drive = 0.45, level = -8, tone = 0.5) =>
  fx('GxRat', { DRIVE: drive, LEVEL: level, TONE: tone });
const muff = (sustain = 0.55, tone = 0.5, volume = 0.5) =>
  fx('GxBigMuffPi', { SUSTAIN: sustain, TONE: tone, VOLUME: volume });

export const refreshArtistRecipes: FactoryRecipe[] = [
  sceneRig({
    id: 'AR-01',
    name: 'Stereo Chorus Stack',
    genres: ['Heavy metal', 'Hard rock'],
    era: '90s',
    description:
      'A tight master-volume stack for 1980s and 1990s heavy metal, with a boost pedal for leads, an Oxidal Wah and a wide stereo chorus. The chorus rides on top of the distortion for the big, swirling sound of that era.',
    inspiration:
      'Heavy metal guitar from the early 1990s: a master-volume stack, a mid-boost for solos, a wah and a chorus after the amp, spread across two speakers.',
    performance:
      'Riff is the stack on its own. Boost adds the mid-boost pedal for solos. Chorus adds the wide chorus after the amp. Wah opens the wah each time you pick, under the boost.',
    before: [wah(28, 45, 75, 0, wahLead(55))],
    voices: [
      voice('Riff', nam('jcm-2204')),
      voice('Boost', nam('wylde-od'), nam('jcm-2204')),
    ],
    after: [
      nam('ir-marshall-g12'),
      motion(MOTION.chorus, 0.6, 45, 0),
      echo(ECHO.digital, 380, 20, 0),
      verb(BLOOM.room, 1.2, 8),
    ],
    scenes: blends(
      ['Riff', [0.9, 0], 1.2],
      ['Boost', [0, 1], LEAD, { echo: { mix: 14 } }],
      ['Chorus', [0.9, 0], 1.2, { motion: { mix: 50 } }],
      ['Wah', [0, 1], LEAD, { wah: { mix: 100 } }],
    ),
  }),
  sceneRig({
    id: 'AR-02',
    name: 'Flange And Wah Dirt',
    genres: ['Grunge', 'Heavy metal'],
    era: '90s',
    description:
      'A thick, scooped, saturated high-gain amp with an Oxidal Wah and a swirling chorus and flange, for dark, heavy 1990s grunge-metal riffs and sliding, wah-soaked leads.',
    inspiration:
      'Dark, heavy 1990s grunge-metal guitar: a saturated high-gain amp, a wah for the solos and a chorus or flanger for the swirl on slow, doomy chords.',
    performance:
      'Riff is the amp on its own. Wah opens with every note you pick and closes slowly, for the solo. Swirl adds the wide chorus. Lead adds the level lift and an echo.',
    before: [wah(25, 45, 75, 0, wahLead(60, { release: 320 }))],
    voices: [voice('Amp', nam('dual-rec-g'))],
    after: [
      motion(MOTION.chorus, 0.4, 50, 0),
      echo(ECHO.digital, 420, 24, 0),
      verb(BLOOM.room, 1.4, 8),
    ],
    scenes: blends(
      ['Riff', [0.8], 1.3],
      ['Wah', [1], LEAD, { wah: { mix: 100 } }],
      ['Swirl', [0.8], 1.3, { motion: { mix: 55 } }],
      ['Lead', [1], LEAD, { echo: { mix: 20 } }],
    ),
  }),
  sceneRig({
    id: 'AR-03',
    name: 'Effects Loop Riot',
    genres: ['Hard rock', 'Experimental'],
    era: '90s',
    description:
      'A loud 50-watt master-volume stack kept the same for every song, with everything else after the amp: an Oxidal Wah, an octave pitch path, a phaser and a digital delay. Funk-metal rhythm and wild, noisy solos from a few pedals.',
    inspiration:
      'Rage-and-rhythm guitar built on a fixed amp with a handful of pedals after it: a wah for rhythm and scratching, an octave pitch for squeals, a phaser and a delay.',
    performance:
      'Riff is the stack alone. Wah snaps open on every stroke, so muted strings scratch and talk. Phase adds the phaser. Octave adds the pitch path an octave up. Lead adds the delay and the level lift.',
    before: [],
    voices: [
      voice('Riff', nam('jcm-2204')),
      voice('Octave', nam('jcm-2204'), pitchFx(12)),
    ],
    after: [
      nam('ir-marshall-g12'),
      wah(20, 45, 80, 0, wahFunk(70, { sensitivity: 60 })),
      motion(MOTION.phaser, 0.5, 50, 0),
      echo(ECHO.digital, 380, 26, 0),
    ],
    scenes: blends(
      ['Riff', [1, 0], 1.2],
      ['Wah', [1, 0], 0.6, { wah: { mix: 100 } }],
      ['Phase', [1, 0], 1.2, { motion: { mix: 50 } }],
      ['Octave', [0, 1], 1.1],
      ['Lead', [1, 0], LEAD, { echo: { mix: 22 } }],
    ),
  }),
  sceneRig({
    id: 'AR-04',
    name: 'Muff And Distortion',
    genres: ['Funk', 'Hard rock'],
    era: '2000s',
    description:
      'A huge, raw 200-watt-style stack with a clean boost, a hard distortion pedal and a thick fuzz, a wah, a chorus and a light compressor. Clean funk-rock chords, hard-edged riffs and a roaring fuzz lead.',
    inspiration:
      'Funk-rock guitar from the early 2000s: a big stack, a hard distortion pedal and a thick fuzz as the two drives, with a wah and a light compressor for the rhythm.',
    performance:
      'Clean is the compressor and the stack with the guitar volume rolled back. Distortion adds the hard distortion pedal. Fuzz swaps in the thick fuzz. Lead adds the fuzz, a wah that opens with your picking and the level lift.',
    before: [softComp(-30), wah(28, 45, 75, 0, wahLead(55))],
    voices: [
      voice('Clean'),
      voice('Distortion', nam('ds1-drive')),
      voice('Fuzz', muff(0.6, 0.5, 0.5)),
    ],
    after: [nam('plexi-major'), verb(BLOOM.room, 1.2, 8)],
    scenes: blends(
      ['Clean', [1, 0, 0], 1.3],
      ['Distortion', [0, 1, 0], 1.15],
      ['Fuzz', [0, 0, 1], 1.1],
      ['Lead', [0, 0, 1], LEAD, { wah: { mix: 100 } }],
    ),
  }),
  sceneRig({
    id: 'AR-05',
    name: 'Cold Echo Clean',
    genres: ['Indie', 'Experimental'],
    era: '90s',
    description:
      'A wide, bright two-by-twelve clean with a grainy distortion pedal, an octave-up pitch path and a three-head tape echo. Cold, glassy chords, crunching distortion and rippling echoes.',
    inspiration:
      'Mid-1990s art-rock guitar: a clean combo as the foundation, a small distortion pedal for the loud parts, an octave pitch for the squeals and a tape echo for the ripple.',
    performance:
      'Clean is the amp alone. Crunch adds the grainy distortion. Octave adds the pitch path an octave up. Echo adds the three-head tape echo to the clean.',
    voices: [
      voice('Clean'),
      voice('Crunch', grain(0.5, -8, 0.5)),
      voice('Octave', pitchFx(12)),
    ],
    after: [
      nam('twin-65'),
      echo(ECHO.heads, 360, 40, 0),
      verb(BLOOM.spring, 1.4, 8),
    ],
    scenes: blends(
      ['Clean', [1, 0, 0], 1.3],
      ['Crunch', [0, 1, 0], 1.1],
      ['Octave', [0, 0, 1], 1.15],
      ['Echo', [1, 0, 0], 1.3, { echo: { mix: 30 } }],
    ),
  }),
  sceneRig({
    id: 'AR-06',
    name: 'Dark Art Metal',
    genres: ['Progressive', 'Heavy metal'],
    era: '2000s',
    description:
      'A tight, mid-forward European high-gain rhythm channel and the same channel boosted for sustaining leads, with a deep flanger. Dark, heavy, hypnotic riffs with space between the notes.',
    inspiration:
      'Dark, heavy art-metal guitar: a European high-gain amp through a four-by-twelve, very few pedals, a flanger for slow movement and an equaliser for the lead.',
    performance:
      'Rhythm is the high-gain channel for riffs. Lead is the boosted channel for solos, with the level lift. Flange adds a slow, deep flanger to the rhythm.',
    voices: [
      voice('Rhythm', nam('diezel-rhythm')),
      voice('Lead', nam('diezel-lead')),
    ],
    after: [
      nam('ir-mesa-os'),
      motion(MOTION.flanger, 0.15, 60, 0),
      verb(BLOOM.room, 1.4, 8),
    ],
    scenes: blends(
      ['Rhythm', [1, 0], 1.2],
      ['Lead', [0, 1], LEAD],
      ['Flange', [1, 0], 1.2, { motion: { mix: 45 } }],
      ['Space', [0, 1], LEAD, { verb: { mix: 20 } }],
    ),
  }),
  sceneRig({
    id: 'AR-07',
    name: 'Fusion Pedal Lead',
    genres: ['Progressive', 'Jazz'],
    era: '2000s',
    description:
      'A fat, loose early-stack crunch with a transparent overdrive and a clean boost in front, a digital delay and a gentle tremolo with a small plate. Fusion rhythm and fast, articulate leads that stay clear.',
    inspiration:
      'Fusion guitar played through a hot-rodded British-style amp with a transparent overdrive and a boost for leads, plus a digital delay and a gentle tremolo.',
    performance:
      'Crunch is the amp alone. Drive adds the transparent overdrive. Lead adds the overdrive, the boost level and a digital delay. Trem adds a gentle tremolo.',
    voices: [
      voice('Crunch', nam('jtm45-fat')),
      voice('Drive', fly(0.55), nam('jtm45-fat')),
    ],
    after: [
      nam('ir-marshall-v30'),
      motion(MOTION.tremolo, 4, 30, 0),
      echo(ECHO.digital, 360, 24, 0),
      verb(BLOOM.plate, 1.2, 8),
    ],
    scenes: blends(
      ['Crunch', [1, 0], 1.25],
      ['Drive', [0, 1], 1.15],
      ['Lead', [0, 1], LEAD, { echo: { mix: 18 } }],
      ['Trem', [1, 0], 1.25, { motion: { mix: 40 } }],
    ),
  }),
  sceneRig({
    id: 'AR-08',
    name: 'Warble Clean',
    genres: ['Indie', 'Lo-fi'],
    era: 'Modern',
    description:
      'A flat, fast solid-state clean with a deep, warbling vibrato, a small clean boost and a springy reverb. Loose, wobbly, sunny indie chords, with the dry signal taken out of the vibrato for that seasick pitch.',
    inspiration:
      'Slacker indie-rock guitar: a clean solid-state amp, a chorus pedal used as vibrato with the dry signal removed, and little else.',
    performance:
      'Clean is the amp alone. Warble adds the deep vibrato. Boost adds the small clean boost for single notes. Wash opens the spring reverb.',
    voices: [voice('Clean'), voice('Boost', fly(0.4))],
    after: [
      nam('jc-clean'),
      motion(MOTION.vibrato, 3.5, 55, 0),
      verb(BLOOM.spring, 1.6, 10),
    ],
    scenes: blends(
      ['Clean', [1, 0], 1.25],
      ['Warble', [1, 0], 1.25, { motion: { mix: 100 } }],
      ['Boost', [0, 1], 1.15, { motion: { mix: 100 } }],
      ['Wash', [1, 0], 1.25, { verb: { mix: 22 } }],
    ),
  }),
  sceneRig({
    id: 'AR-09',
    name: 'Compressed Modern Lead',
    genres: ['Heavy metal', 'Hard rock'],
    era: '2000s',
    description:
      'A massive, saturated modern head with a tight overdrive in front, a compressor for even sustain and a digital delay. Fast, polished modern metal rhythm and sweeping leads.',
    inspiration:
      'Modern hard-rock and metal guitar: a massive, saturated head, a tight overdrive and a compressor for even sustain, with an octave and a delay in the lead.',
    performance:
      'Rhythm is the stack with the compressor. Boost adds the tight overdrive. Lead adds the overdrive, the level lift and a digital delay.',
    before: [softComp(-30), lowCutScene(60)],
    voices: [
      voice('Rhythm', nam('uberschall')),
      voice('Boost', nam('drive-sd1'), nam('uberschall')),
    ],
    after: [
      echo(ECHO.digital, 380, 22, 0),
      verb(BLOOM.room, 1.2, 8),
      nam('ir-recto-heavy'),
    ],
    scenes: blends(
      ['Rhythm', [1, 0], 1.2],
      ['Boost', [0, 1], 1.15],
      ['Lead', [0, 1], LEAD, { echo: { mix: 18 } }],
      ['Tight', [0.8, 0], 1.25, { cut: { freq: 140 } }],
    ),
  }),
  sceneRig({
    id: 'AR-10',
    name: 'Tight Gate Rhythm',
    genres: ['Modern metal', 'Thrash'],
    era: 'Modern',
    description:
      'A tight fifty-watt high-gain stack with bass trimmed before an overdrive, plus a short delay and reverb for leads. Fast palm-muted rhythm and clear, driving leads.',
    inspiration:
      'Modern metalcore and thrash guitar: an equaliser and an overdrive pushing a tight high-gain head, with a boost for leads and a small delay and reverb after it.',
    performance:
      'Rhythm trims bass before the overdrive for tight palm-muted riffs. Lead adds a level lift and delay. Open drops the overdrive for ringing chords. Hall adds reverb behind the open chords.',
    before: [preEq(-3, 0)],
    voices: [
      voice('Rhythm', nam('drive-ts9'), nam('5150-iii-50')),
      voice('Open', nam('5150-iii-50')),
    ],
    after: [echo(ECHO.digital, 340, 20, 0), verb(BLOOM.room, 1.2, 8)],
    scenes: blends(
      ['Rhythm', [1, 0], 0.37],
      ['Lead', [1, 0], 0.37 * LEAD, { echo: { mix: 16 } }],
      ['Open', [0, 1], 0.37],
      ['Hall', [0, 1], 0.37, { verb: { mix: 20 } }],
    ),
  }),
  // Second batch: classic rock rigs (private song table: 2026-12-04).
  sceneRig({
    id: 'AR-11',
    name: 'Velvet Ballad Lead',
    genres: ['Pop', 'Soul and R&B'],
    era: '80s',
    description:
      'A chorused clean for slow arpeggios and a hard distortion pedal into a compressed, singing lead amp, both in a big plate. Made for power ballads with a long, crying solo.',
    inspiration:
      'Mid-1980s pop and rock ballads: a bright, chorused clean for the verses and a distortion pedal into a singing lead amp for the long solo at the end.',
    performance:
      'Intro is the chorused clean for arpeggios. Verse is drier and closer. Solo is the pedal into the lead amp with the level lift and a long plate. Wash plays both for the last chorus.',
    voices: [
      voice('Clean', nam('matchless-clean')),
      voice('Lead', nam('ds1-drive'), nam('mark-lead')),
    ],
    after: [motion(MOTION.chorus, 0.6, 45, 0), verb(BLOOM.plate, 2.4, 14)],
    scenes: blends(
      ['Intro', [1, 0], 1.2, { motion: { mix: 55 }, verb: { mix: 22 } }],
      ['Verse', [0.8, 0], 1.25, { motion: { mix: 25 } }],
      ['Solo', [0, 1], LEAD, { verb: { mix: 26, decay: 3.2 } }],
      ['Wash', [0.6, 0.7], 1, { motion: { mix: 40 }, verb: { mix: 30 } }],
    ),
  }),
  sceneRig({
    id: 'AR-12',
    name: 'Major Speed Lead',
    genres: ['Hard rock', 'Classic rock'],
    era: '70s',
    description:
      'A huge, bright two-hundred-watt stack with a treble booster for leads, for fast early-1970s hard rock riffs and neoclassical solos.',
    inspiration:
      'Early-1970s hard rock: a very loud, bright stack, and a germanium treble booster in front for solos that cut through organ and drums.',
    performance:
      'Riff is the stack on its own. Clean-up backs the guitar off for quieter parts. Solo adds the treble booster with the level lift. Echo adds a short tape echo for the slower solos.',
    before: [lowCutScene(60)],
    voices: [
      voice('Stack', nam('plexi-major')),
      voice('Boosted', nam('treble-booster'), nam('plexi-major')),
    ],
    after: [echo(ECHO.tape, 340, 18, 0), verb(BLOOM.room, 0.9, 8)],
    scenes: blends(
      ['Riff', [1, 0], 1.1],
      ['Clean-up', [0.3, 0], 1.4, { cut: { freq: 90 } }],
      ['Solo', [0, 1], LEAD],
      ['Echo', [0, 1], LEAD, { echo: { mix: 22 }, verb: { mix: 14 } }],
    ),
  }),
  sceneRig({
    id: 'AR-13',
    name: 'Southern Twin Leads',
    genres: ['Classic rock', 'Blues'],
    era: '70s',
    description:
      'A warm fifty-watt early stack for sweet, singing leads, with a second voice a third above for twin-guitar harmony lines.',
    inspiration:
      'Early-1970s southern rock: two guitars through warm fifty-watt stacks, playing long, melodic lines in harmony over a shuffle.',
    performance:
      'Rhythm is the stack backed off for chords. Lead drives it for the melody. Harmony adds a voice a fixed major third above, so play the line in a major key. Clean is the guitar rolled back for the quiet passages.',
    voices: [
      voice('Guitar', nam('jtm45-crunch')),
      voice('Harmony', pitchFx(4), nam('jtm45-crunch')),
    ],
    after: [verb(BLOOM.room, 1.2, 10)],
    scenes: blends(
      ['Rhythm', [0.55, 0], 1.25],
      ['Lead', [1, 0], LEAD, { verb: { mix: 14 } }],
      ['Harmony', [1, 0.75], LEAD, { verb: { mix: 14 } }],
      ['Clean', [0.25, 0], 1.6, { verb: { mix: 16 } }],
    ),
  }),
  sceneRig({
    id: 'AR-14',
    name: 'Long Outro Solo',
    genres: ['Classic rock', 'Hard rock'],
    era: '70s',
    description:
      'A hundred-watt stack from a gentle ballad crunch to a pushed, saturated lead, for slow ballads that build into a long, fast guitar outro.',
    inspiration:
      'Mid-1970s southern rock anthems: a slow, slide-guitar ballad that turns into minutes of fast, soaring lead guitar over the band.',
    performance:
      'Ballad is the stack at three-quarter volume for slide and chords. Build pushes it for the turn. Solo is the boosted stack with the level lift. Outro adds a short echo and more room for the last minutes.',
    before: [lowCutScene(60)],
    voices: [
      voice('Crunch', nam('plexi-slp-crunch')),
      voice('Boosted', nam('plexi-slp-boost')),
    ],
    after: [echo(ECHO.tape, 280, 15, 0), verb(BLOOM.room, 1.1, 9)],
    scenes: blends(
      ['Ballad', [0.45, 0], 1.3, { verb: { mix: 16 } }],
      ['Build', [1, 0], 1.05, { cut: { freq: 90 } }],
      ['Solo', [0, 1], LEAD],
      ['Outro', [0, 1], LEAD, { echo: { mix: 16 }, verb: { mix: 15 } }],
    ),
  }),
  sceneRig({
    id: 'AR-15',
    name: 'Tape Echo Riff',
    genres: ['Hard rock', 'Blues'],
    era: '60s',
    description:
      'A loud, bright late-1960s stack with a tape echo, for heavy blues riffs, a spacey echo breakdown and a raw, fast solo.',
    inspiration:
      'Late-1960s heavy blues rock: a hot hundred-watt stack driven hard, with a tape echo pushed into long repeats for the breakdown.',
    performance:
      'Riff is the stack on its own. Breakdown backs it off and sends it into long, swirling tape repeats. Solo adds the level lift and a short slap. Thin cuts the low end for the tighter, brighter parts.',
    before: [lowCutScene(60)],
    voices: [voice('Stack', nam('plexi-super'))],
    after: [echo(ECHO.tape, 420, 30, 0), verb(BLOOM.room, 1, 8)],
    scenes: blends(
      ['Riff', [1], 1.05],
      [
        'Breakdown',
        [0.4],
        1.35,
        { echo: { mix: 45, feedback: 62 }, verb: { mix: 20 } },
      ],
      ['Solo', [1], LEAD, { echo: { mix: 14, time: 140, feedback: 10 } }],
      ['Thin', [0.8], 1.15, { cut: { freq: 160 } }],
    ),
  }),
  sceneRig({
    id: 'AR-16',
    name: 'Fingerpicked Clean',
    genres: ['Classic rock', 'Pop'],
    era: '70s',
    description:
      'A warm, clear two-by-twelve clean with a light compressor, for bright, fingerpicked single-coil lines, quick fills and clean solos.',
    inspiration:
      'Late-1970s pub rock: a single-coil guitar played with the fingers into a clean combo, every note clear and snappy.',
    performance:
      'Verse is the clean combo with a little compression. Fills adds a short slap echo. Solo adds the level lift and a touch of room. Chords is a bigger room for strummed parts.',
    before: [softComp(-30)],
    voices: [voice('Combo', nam('twin-65-warm'))],
    after: [echo(ECHO.tape, 110, 8, 0), verb(BLOOM.room, 0.8, 8)],
    scenes: blends(
      ['Verse', [1], 1.1],
      ['Fills', [1], 1.1, { echo: { mix: 14 } }],
      ['Solo', [1], LEAD, { echo: { mix: 10 }, verb: { mix: 12 } }],
      ['Chords', [1], 1.05, { verb: { mix: 22, decay: 1.6 } }],
    ),
  }),
  sceneRig({
    id: 'AR-17',
    name: 'Boogie Shuffle',
    genres: ['Blues', 'Hard rock'],
    era: '70s',
    description:
      'A fat, loose early stack through an old four-by-twelve, for gritty boogie shuffles, pinch harmonics and a fat lead.',
    inspiration:
      'Early-1970s Texas boogie: a humbucker into a fat early stack, a low-gain shuffle that bites when you dig in and a thick, squealing lead.',
    performance:
      'Shuffle is the stack backed off for the boogie. Push drives it harder. Solo adds the level lift and a short echo. Tight cuts the low end for single-note riffs.',
    before: [lowCutScene(60)],
    voices: [voice('Stack', nam('jtm45-fat'), nam('ir-greenback'))],
    after: [echo(ECHO.tape, 300, 14, 0), verb(BLOOM.room, 0.9, 7)],
    scenes: blends(
      ['Shuffle', [0.5], 1.3],
      ['Push', [1], 1.05],
      ['Solo', [1], LEAD, { echo: { mix: 14 } }],
      ['Tight', [0.8], 1.15, { cut: { freq: 150 } }],
    ),
  }),
  sceneRig({
    id: 'AR-18',
    name: 'Open Chord Swagger',
    genres: ['Classic rock', 'Blues'],
    era: '70s',
    description:
      'A big two-by-twelve combo pushed into a loose, raw crunch, for open-tuned chord riffs, rhythm swagger and a short, stinging solo.',
    inspiration:
      'Early-1970s rock and roll: open-tuned chord riffs on a single-coil guitar into a loud combo, loose and raw rather than saturated.',
    performance:
      'Riff is the combo at a loose crunch for open chords. Chorus pushes it harder. Solo adds the level lift. Clean is the guitar rolled back with more room.',
    voices: [voice('Combo', nam('twin-srv'))],
    after: [verb(BLOOM.room, 1, 9)],
    scenes: blends(
      ['Riff', [0.6], 1.2],
      ['Chorus', [1], 1],
      ['Solo', [1], LEAD, { verb: { mix: 12 } }],
      ['Clean', [0.25], 1.6, { verb: { mix: 18 } }],
    ),
  }),
  sceneRig({
    id: 'AR-19',
    name: 'Volume Swell Lead',
    genres: ['Blues', 'Classic rock'],
    era: '70s',
    description:
      'A hot-rodded early stack with a distortion pedal in front, for expressive instrumental lead guitar: volume swells, singing sustain and slow bends.',
    inspiration:
      'Mid-1970s instrumental rock: a guitar that sings like a voice, through a hot stack and a distortion pedal, with volume swells instead of picked attacks.',
    performance:
      'Lead is the pedal into the stack with the level lift. Swell fades every note in, like the volume knob. Soft backs the pedal off for quiet melody. Echo adds long repeats for the slow parts.',
    before: [swellFx(800, 0)],
    voices: [voice('Stack', grain(0.4, -9, 0.55), nam('friedman-plexi'))],
    after: [echo(ECHO.tape, 460, 28, 0), verb(BLOOM.hall, 2.2, 12)],
    scenes: blends(
      ['Lead', [1], LEAD],
      ['Swell', [1], LEAD, { swell: { mix: 100 } }],
      ['Soft', [0.35], 1.4, { verb: { mix: 16 } }],
      ['Echo', [1], LEAD, { echo: { mix: 24 }, verb: { mix: 16 } }],
    ),
  }),
  sceneRig({
    id: 'AR-20',
    name: 'Neoclassical Stack',
    genres: ['Heavy metal', 'Hard rock'],
    era: '80s',
    description:
      'An op-amp distortion pedal into a modified fifty-watt stack and an old four-by-twelve, for early-1980s metal riffs and fast neoclassical solos with chorus and flange.',
    inspiration:
      'Early-1980s heavy metal: a distortion pedal always on into a modified stack, with a chorus for solos and a flanger for one or two parts.',
    performance:
      'Riff is the pedal into the stack. Lead adds the level lift and an echo. Chorus adds the chorus for clean-sounding solo parts. Flange switches the swirl to a slow flanger.',
    voices: [
      voice(
        'Stack',
        keyed('dist', fx('GxMXR Distortion', { DRIVE: 0.6, VOLUME: 0.55 })),
        nam('jmp-modded'),
        nam('ir-marshall-g12'),
      ),
    ],
    after: [
      motion(MOTION.chorus, 0.8, 40, 0),
      echo(ECHO.digital, 380, 18, 0),
      verb(BLOOM.room, 1, 8),
    ],
    scenes: blends(
      ['Riff', [1], 1.05],
      ['Lead', [1], LEAD, { echo: { mix: 16 }, dist: { DRIVE: 0.75 } }],
      ['Chorus', [1], 1.05, { motion: { mix: 45 }, dist: { DRIVE: 0.4 } }],
      [
        'Flange',
        [1],
        1.05,
        { motion: { mode: MOTION.flanger, rate: 0.3, mix: 50 } },
      ],
    ),
  }),
  sceneRig({
    id: 'AR-21',
    name: 'Throbbing Vibe Blues',
    genres: ['Blues', 'Classic rock'],
    era: '70s',
    description:
      'A throbbing vibe in front of a loud hundred-watt early stack, for slow, heavy, psychedelic blues with deep, swirling bends.',
    inspiration:
      'Mid-1970s heavy psychedelic blues: a single-coil guitar through a vibe pedal into a cranked stack, slow and huge.',
    performance:
      'Vibe is the slow throb into the stack. Fast speeds the vibe up for the solo. Dry turns the vibe off for the riffs. Lead adds the level lift with a slow vibe and more room.',
    before: [motion(MOTION.vibe, 1.2, 60, 100)],
    voices: [voice('Stack', nam('jtm45-100'))],
    after: [verb(BLOOM.hall, 2, 12)],
    scenes: blends(
      ['Vibe', [1], 1.05],
      ['Fast', [1], 1.05, { motion: { rate: 4.5 } }],
      ['Dry', [1], 1.05, { motion: { mix: 0 }, verb: { mix: 8 } }],
      ['Lead', [1], LEAD, { motion: { rate: 0.8 }, verb: { mix: 18 } }],
    ),
  }),
  sceneRig({
    id: 'AR-22',
    name: 'Falsetto Glam Riff',
    genres: ['Hard rock', 'Classic rock'],
    era: '2000s',
    description:
      'A saturated master-volume stack played loud and bright, for big, catchy 2000s glam-rock riffs, twin leads and a screaming solo.',
    inspiration:
      '2000s retro glam rock: a humbucker into a loud master-volume stack, big open chords, catchy riffs and over-the-top solos.',
    performance:
      'Riff is the stack on its own. Verse backs it off for the stabs under the vocal. Solo adds the level lift and an echo. Tight cuts the low end for fast single-note riffs.',
    before: [lowCutScene(60)],
    voices: [voice('Stack', nam('jcm-lead'))],
    after: [echo(ECHO.digital, 360, 16, 0), verb(BLOOM.room, 1, 8)],
    scenes: blends(
      ['Riff', [1], 1.05],
      ['Verse', [0.5], 1.3],
      ['Solo', [1], LEAD, { echo: { mix: 16 } }],
      ['Tight', [0.85], 1.1, { cut: { freq: 150 } }],
    ),
  }),
  // Third batch: blues and jazz rigs (private song table: 2026-12-04).
  sceneRig({
    id: 'AR-23',
    name: 'Singing Vibrato Blues',
    genres: ['Blues', 'Soul and R&B'],
    era: '60s',
    description:
      'A warm, clean two-by-twelve combo for single-note blues with wide finger vibrato, and a boosted small combo for the stinging solo notes, with a midrange push and a soft room.',
    inspiration:
      'Late-1960s electric blues: a semi-hollow guitar into a loud, clean combo, a few notes played with a big finger vibrato, and strings behind the band.',
    performance:
      'Verse is the clean combo for answers to the vocal. Sting pushes the midrange for biting single notes. Solo adds the boosted combo with the level lift. Strings opens a hall for the slow outro.',
    before: [keyed('mid', preEq(0, 0))],
    voices: [
      voice('Clean', nam('twin-65-warm')),
      voice('Bite', nam('deluxe-boost')),
    ],
    after: [verb(BLOOM.room, 1.2, 10)],
    scenes: blends(
      ['Verse', [1, 0], 1.1],
      ['Sting', [1, 0], 1.1, { mid: { boost1: 6, f1: 900 } }],
      ['Solo', [0.4, 1], LEAD, { mid: { boost1: 4, f1: 900 } }],
      [
        'Strings',
        [1, 0],
        1.05,
        { verb: { mode: BLOOM.hall, decay: 2.6, mix: 20 } },
      ],
    ),
  }),
  sceneRig({
    id: 'AR-24',
    name: 'Endless Sustain Lead',
    genres: ['Blues', 'Classic rock'],
    era: '70s',
    description:
      'A compressed, singing lead amp into a four-by-twelve with an overdrive pedal in front, for Latin-rock grooves and melodic solos that sustain for bars.',
    inspiration:
      '1970s Latin rock: a humbucker into a high-gain, compressed lead amp, an overdrive pushing it, and long, vocal notes that feed back gently.',
    performance:
      'Rhythm is the amp backed off with the pedal low, for the groove. Lead turns the pedal up with the level lift. Sustain adds Oxidal Sustain for notes that hold for bars. Ballad backs off for a softer, rounder melody with a hall.',
    before: [
      keyed('od', fx('GxTubeScreamer', { fslider0_: -14, fslider2_: 0.1 })),
      sustainFx(55, 0),
    ],
    voices: [voice('Lead amp', nam('mark-iic'), nam('ir-mesa-os'))],
    after: [echo(ECHO.digital, 420, 18, 0), verb(BLOOM.hall, 2, 10)],
    scenes: blends(
      ['Rhythm', [0.45], 1.3],
      [
        'Lead',
        [1],
        LEAD,
        { od: { fslider2_: 0.55, fslider0_: -10 }, echo: { mix: 12 } },
      ],
      [
        'Sustain',
        [1],
        LEAD,
        {
          od: { fslider2_: 0.55, fslider0_: -10 },
          sustain: { on: 1 },
          echo: { mix: 14 },
        },
      ],
      ['Ballad', [0.6], 1.2, { verb: { mix: 18 } }],
    ),
  }),
  sceneRig({
    id: 'AR-25',
    name: 'Organ Trio Single Lines',
    genres: ['Jazz', 'Soul and R&B'],
    era: '60s',
    description:
      'A warm, clean two-by-twelve combo with the top end rolled back, for horn-like single-note lines and soulful comping in an organ trio.',
    inspiration:
      'Early-1960s soul-jazz: a hollow-body guitar played with a pick into a clean combo, single notes that sing like a horn over organ and drums.',
    performance:
      'Lines is the clean combo with the top rolled back, for single-note melodies. Comping darkens it further for chords. Solo opens the top a little with the level lift. Room adds a small room for ballads.',
    voices: [voice('Combo', nam('twin-65-warm'), keyed('tone', highCut(4200)))],
    after: [verb(BLOOM.room, 0.9, 8)],
    scenes: blends(
      ['Lines', [1], 1.1],
      ['Comping', [1], 1, { tone: { freq: 3200 } }],
      ['Solo', [1], LEAD, { tone: { freq: 5500 } }],
      ['Room', [1], 1.05, { verb: { mix: 18, decay: 1.4 } }],
    ),
  }),
  sceneRig({
    id: 'AR-26',
    name: 'Gritty Fusion Groove',
    genres: ['Jazz', 'Funk'],
    era: '90s',
    description:
      'A bright class-A combo with a distortion pedal set low for a little grit, plus chorus and echo, for funky jazz grooves and slippery, behind-the-beat solos.',
    inspiration:
      'Late-1990s jazz-funk: a semi-hollow guitar into a bright class-A combo with a distortion pedal barely on, gritty but still clear, over a groove.',
    performance:
      'Groove is the light grit for the funky rhythm. Clean turns the pedal almost off for the head. Lead adds more grit with the level lift and an echo. Chorus adds a wide chorus for the ballad.',
    before: [keyed('grit', grain(0.18, -9, 0.5))],
    voices: [voice('Combo', nam('ac30-edge'))],
    after: [
      motion(MOTION.chorus, 0.7, 40, 0),
      echo(ECHO.digital, 320, 16, 0),
      verb(BLOOM.room, 1, 9),
    ],
    scenes: blends(
      ['Groove', [1], 1.1],
      ['Clean', [0.6], 1.25, { grit: { DRIVE: 0.02, LEVEL: 6 } }],
      ['Lead', [1], LEAD, { grit: { DRIVE: 0.35 }, echo: { mix: 14 } }],
      ['Chorus', [0.8], 1.15, { grit: { DRIVE: 0.08 }, motion: { mix: 45 } }],
    ),
  }),
  // Fifth batch: 1990s and later rock rigs (private song table: 2026-12-04).
  sceneRig({
    id: 'AR-27',
    name: 'Chime And Wall',
    genres: ['Grunge', 'Hard rock'],
    era: '90s',
    description:
      'A chiming class-A combo for the verses and an overdrive into a thick, crunchy high-gain stack for the chorus, blended for a huge alternative-rock wall.',
    inspiration:
      'Late-1990s alternative rock: drop-tuned riffs played on a chiming combo in the verse, then a pushed high-gain stack blended in for a wall of guitar in the chorus.',
    performance:
      'Verse is the chiming combo. Chorus adds the pushed stack under it. Wall is mostly the stack with the combo behind it. Lead adds the level lift and a short echo.',
    voices: [
      voice('Combo', nam('ac30-chime')),
      voice('Stack', nam('drive-sd1'), nam('dual-rec-crunch')),
    ],
    after: [echo(ECHO.digital, 330, 14, 0), verb(BLOOM.room, 1, 8)],
    scenes: blends(
      ['Verse', [1, 0], 1.15],
      ['Chorus', [0.7, 0.8], 1],
      ['Wall', [0.35, 1], 1],
      ['Lead', [0.3, 1], LEAD, { echo: { mix: 14 } }],
    ),
  }),
  sceneRig({
    id: 'AR-28',
    name: 'Four Ten Grunge Lead',
    genres: ['Grunge', 'Classic rock'],
    era: '90s',
    description:
      'A loud four-by-ten combo that barks when pushed, with a transparent overdrive for a wild, wah-free blues-rock solo over grunge chords.',
    inspiration:
      'Early-1990s Seattle rock: classic-rock-style leads on a single-coil guitar through a loud four-by-ten combo and a light overdrive, raw rather than saturated.',
    performance:
      'Chords is the combo at a gritty crunch. Riff pushes the overdrive for the main riff. Solo adds the level lift and a little room. Clean backs the guitar off for the arpeggios.',
    before: [
      keyed('od', fx('GxTubeScreamer', { fslider0_: -16, fslider2_: 0.15 })),
    ],
    voices: [voice('Combo', nam('drive-centaur'), nam('super-reverb-65'))],
    after: [verb(BLOOM.room, 1, 9)],
    scenes: blends(
      ['Chords', [0.8], 1.1],
      ['Riff', [1], 1, { od: { fslider2_: 0.45, fslider0_: -12 } }],
      [
        'Solo',
        [1],
        LEAD,
        { od: { fslider2_: 0.55, fslider0_: -10 }, verb: { mix: 13 } },
      ],
      ['Clean', [0.45], 1.5, { verb: { mix: 15 } }],
    ),
  }),
  sceneRig({
    id: 'AR-29',
    name: 'Mid Push Desert Riff',
    genres: ['Hard rock', 'Grunge'],
    era: '2000s',
    description:
      'A woolly, mid-heavy combo with a strong midrange push, for dry, hypnotic, low-tuned desert-rock riffs that cut without much gain.',
    inspiration:
      'Early-2000s desert rock: a mid-forward vintage combo, little gain, a hard midrange push and riffs that repeat until they hypnotise.',
    performance:
      'Riff is the combo with the midrange pushed. Dry is closer and tighter for the verses. Fuzz adds a gated fuzz in front for the heavy parts. Solo adds the level lift with a little echo.',
    before: [keyed('mid', preEq(0, 0)), fuzz(40, 55, 0, 0)],
    voices: [voice('Combo', nam('orange-combo'))],
    after: [echo(ECHO.tape, 300, 12, 0), verb(BLOOM.room, 0.7, 6)],
    scenes: blends(
      ['Riff', [1], 1.05, { mid: { boost1: 7, f1: 800 } }],
      ['Dry', [0.7], 1.2, { mid: { boost1: 5, f1: 1000 }, verb: { mix: 2 } }],
      ['Fuzz', [1], 1, { mid: { boost1: 4, f1: 800 }, fuzz: { mix: 80 } }],
      ['Solo', [1], LEAD, { mid: { boost1: 6, f1: 1200 }, echo: { mix: 14 } }],
    ),
  }),
  sceneRig({
    id: 'AR-30',
    name: 'Phased Psych Pop',
    genres: ['Indie', 'Pop'],
    era: 'Modern',
    description:
      'A bright class-A combo with a light overdrive, a sweeping phaser and a warbly tape echo, for psychedelic pop riffs and dreamy, phased chords.',
    inspiration:
      '2010s psychedelic pop: a light overdrive into a bright combo, a phaser on almost everything and tape echoes that wobble.',
    performance:
      'Riff is the drive into the combo with a slow phaser. Phase speeds the phaser up for the chords. Echo adds long, warbly tape repeats. Fuzz pushes the drive harder for the heavy riff.',
    before: [
      keyed('od', fx('GxTubeScreamer', { fslider0_: -14, fslider2_: 0.35 })),
    ],
    voices: [voice('Combo', nam('ac30-edge'))],
    after: [
      motion(MOTION.phaser, 0.4, 60, 50),
      echo(ECHO.tape, 380, 30, 0),
      verb(BLOOM.room, 1.2, 10),
    ],
    scenes: blends(
      ['Riff', [1], 1.05],
      ['Phase', [1], 1.05, { motion: { rate: 2.5, mix: 70 } }],
      ['Echo', [0.8], 1.15, { echo: { mix: 30 } }],
      [
        'Fuzz',
        [1],
        1,
        { od: { fslider2_: 0.85, fslider0_: -10 }, motion: { mix: 20 } },
      ],
    ),
  }),
  sceneRig({
    id: 'AR-31',
    name: 'Spitting Fuzz Arena',
    genres: ['Hard rock', 'Indie'],
    era: '2000s',
    description:
      'A gated, spitting fuzz into a European high-gain head and a tight four-by-twelve, for huge arena-rock riffs, arpeggios and screaming whammy-style leads.',
    inspiration:
      '2000s arena rock: an unstable, gated fuzz into a high-gain head, fast arpeggios and enormous riffs from a three-piece band.',
    performance:
      'Riff is the fuzz into the head. Arpeggio backs the fuzz off for fast picked lines. Lead adds the level lift and an echo. Octave adds a voice an octave up for the big chorus lines.',
    voices: [
      voice('Fuzz', nam('fuzz-factory'), nam('diezel-lead'), nam('ir-mesa-st')),
      voice('Octave', pitchFx(12)),
    ],
    after: [echo(ECHO.digital, 360, 18, 0), verb(BLOOM.room, 1, 8)],
    scenes: blends(
      ['Riff', [1, 0], 1],
      ['Arpeggio', [0.55, 0], 1.25],
      ['Lead', [1, 0], LEAD, { echo: { mix: 16 } }],
      ['Octave', [1, 0.45], LEAD],
    ),
  }),
  sceneRig({
    id: 'AR-32',
    name: 'Dance Floor Grit',
    genres: ['Indie', 'Punk'],
    era: '2000s',
    description:
      'A small open combo through a one-by-twelve with a distortion pedal for wiry, fast indie riffs, plus a thick fuzz for slow, heavy grooves.',
    inspiration:
      'Mid-2000s British indie: wiry, fast riffs from a distortion pedal into a clean combo, and later slow, heavy, fuzzed grooves.',
    performance:
      'Clean is the combo on its own. Riff adds the distortion pedal for fast riffs. Fuzz is the thick fuzz for slow, heavy grooves. Lead adds the level lift with a little echo.',
    before: [keyed('grit', grain(0.05, -9, 0.55)), fuzz(60, 45, 0, 0)],
    voices: [voice('Combo', nam('deluxe-open'), nam('ir-deluxe'))],
    after: [echo(ECHO.digital, 300, 12, 0), verb(BLOOM.room, 0.8, 7)],
    scenes: blends(
      ['Clean', [1], 1.1, { grit: { DRIVE: 0.02, LEVEL: 9 } }],
      ['Riff', [1], 1, { grit: { DRIVE: 0.55, LEVEL: -6 } }],
      ['Fuzz', [1], 1, { grit: { DRIVE: 0.02, LEVEL: 4 }, fuzz: { mix: 90 } }],
      [
        'Lead',
        [1],
        LEAD,
        { grit: { DRIVE: 0.6, LEVEL: -6 }, echo: { mix: 14 } },
      ],
    ),
  }),
  sceneRig({
    id: 'AR-33',
    name: 'Clean Verse Fuzz Chorus',
    genres: ['Indie', 'Pop'],
    era: '90s',
    description:
      'A flat, fast clean for the verses and a thick fuzz into a tight lead amp for the chorus, for 1990s power-pop songs that go from quiet to huge.',
    inspiration:
      'Mid-1990s power pop: a clean, slightly chorused verse, then a fuzz into a high-gain lead amp for a loud, catchy chorus.',
    performance:
      'Verse is the clean with a light chorus. Chorus is the fuzz into the lead amp. Solo adds the level lift. Bridge blends both for a softer build.',
    voices: [
      voice('Clean', nam('jc-clean')),
      voice('Heavy', nam('fuzz-muff'), nam('mark-iv')),
    ],
    after: [motion(MOTION.chorus, 0.6, 35, 0), verb(BLOOM.room, 0.9, 8)],
    scenes: blends(
      ['Verse', [1, 0], 1.15, { motion: { mix: 35 } }],
      ['Chorus', [0, 1], 1],
      ['Solo', [0, 1], LEAD, { verb: { mix: 12 } }],
      ['Bridge', [0.7, 0.5], 1.05, { motion: { mix: 20 } }],
    ),
  }),
  sceneRig({
    id: 'AR-34',
    name: 'Bloom Chorus Crunch',
    genres: ['Grunge', 'Hard rock'],
    era: '90s',
    description:
      'An early top-boost combo for big, open verse chords and a hot-rodded early stack for the chorus, with a slow chorus and room, for melodic 1990s rock.',
    inspiration:
      'Mid-1990s melodic hard rock: big, open chords with a slow chorus in the verse, then a hot crunch stack for the chorus and a melodic solo.',
    performance:
      'Verse is the combo with a slow chorus. Chorus is the stack. Solo adds the level lift and an echo. Blend plays both for the last chorus.',
    voices: [
      voice('Combo', nam('ac30-1965')),
      voice('Stack', nam('friedman-plexi')),
    ],
    after: [
      motion(MOTION.chorus, 0.5, 40, 0),
      echo(ECHO.digital, 380, 16, 0),
      verb(BLOOM.room, 1.1, 9),
    ],
    scenes: blends(
      ['Verse', [1, 0], 1.1, { motion: { mix: 40 } }],
      ['Chorus', [0, 1], 1],
      ['Solo', [0, 1], LEAD, { echo: { mix: 15 } }],
      ['Blend', [0.6, 0.8], 1, { motion: { mix: 15 } }],
    ),
  }),
  sceneRig({
    id: 'AR-35',
    name: 'Skank And Dub',
    genres: ['Reggae and dub', 'Punk'],
    era: '90s',
    description:
      'A warm, open clean through a two-by-twelve for offbeat skanks, with dub echoes for the breakdowns and a light overdrive for punk choruses.',
    inspiration:
      'Mid-1990s ska-punk and reggae rock: clean offbeat chords, dub echoes thrown on the breaks, and a pushed amp for the fast punk choruses.',
    performance:
      'Skank is the clean for offbeat chords. Dub adds long, dark echoes for the breakdown. Punk adds the overdrive for the fast chorus. Solo adds the level lift and a slap echo.',
    before: [
      keyed('od', fx('GxTubeScreamer', { fslider0_: -16, fslider2_: 0.1 })),
    ],
    voices: [voice('Combo', nam('deluxe-open'), level(18), nam('ir-twin'))],
    after: [echo(ECHO.tape, 375, 35, 0), verb(BLOOM.spring, 1.4, 10)],
    scenes: blends(
      ['Skank', [1], 1.1],
      ['Dub', [0.8], 1.15, { echo: { mix: 40, feedback: 55 } }],
      ['Punk', [1], 1, { od: { fslider2_: 0.7, fslider0_: -10 } }],
      [
        'Solo',
        [1],
        LEAD,
        {
          od: { fslider2_: 0.5, fslider0_: -11 },
          echo: { mix: 14, time: 120, feedback: 10 },
        },
      ],
    ),
  }),
  sceneRig({
    id: 'AR-36',
    name: 'Pop Punk Power',
    genres: ['Punk', 'Hard rock'],
    era: '2000s',
    description:
      'A tube-screamer-pushed master-volume stack with thirty-watt speakers, for tight, fast early-2000s pop-punk and metal-tinged power chords.',
    inspiration:
      'Early-2000s pop punk with a metal edge: a mid-boost overdrive tightening a master-volume stack, fast palm-muted power chords and short solos.',
    performance:
      'Riff is the boosted stack. Verse drops the boost for lighter palm mutes. Solo adds the level lift and an echo. Tight cuts the low end for fast single-note riffs.',
    before: [lowCutScene(60)],
    voices: [
      voice('Boosted', nam('drive-ts9'), nam('jcm800-v30')),
      voice('Plain', nam('jcm800-v30')),
    ],
    after: [echo(ECHO.digital, 340, 14, 0), verb(BLOOM.room, 0.8, 6)],
    scenes: blends(
      ['Riff', [1, 0], 1],
      ['Verse', [0, 0.8], 1.15],
      ['Solo', [1, 0], LEAD, { echo: { mix: 14 } }],
      ['Tight', [1, 0], 1.05, { cut: { freq: 160 } }],
    ),
  }),
  // Sixth batch: metal and modern rigs (private song table: 2026-12-04).
  sceneRig({
    id: 'AR-37',
    name: 'Seven String Haze',
    genres: ['Modern metal', 'Grunge'],
    era: '90s',
    description:
      'A saturated high-gain rig with its own cabinet for low, chugging riffs, and a soft solid-state clean with chorus and echo for hazy, dreamy parts in between.',
    inspiration:
      'Late-1990s alternative metal: low-tuned, chugging riffs from a saturated high-gain head, set against dreamy, chorused cleans and a soft vocal.',
    performance:
      'Riff is the high-gain rig. Haze is the clean with chorus and echo. Blend lays the clean over the riff for the big chorus. Lead adds the level lift and an echo.',
    before: [lowCutScene(50)],
    voices: [
      voice('Heavy', nam('peavey-5150-rig')),
      voice('Clean', nam('polytone-jazz'), level(12)),
    ],
    after: [
      motion(MOTION.chorus, 0.5, 45, 0),
      echo(ECHO.digital, 420, 28, 0),
      verb(BLOOM.room, 1.4, 10),
    ],
    scenes: blends(
      ['Riff', [1, 0], 1, { cut: { freq: 90 } }],
      [
        'Haze',
        [0, 1],
        1.2,
        { motion: { mix: 55 }, echo: { mix: 24 }, verb: { mix: 18 } },
      ],
      ['Blend', [0.8, 0.7], 1, { motion: { mix: 30 }, echo: { mix: 14 } }],
      ['Lead', [1, 0], LEAD, { echo: { mix: 16 } }],
    ),
  }),
  sceneRig({
    id: 'AR-38',
    name: 'Masked Riff Machine',
    genres: ['Modern metal', 'Heavy metal'],
    era: '2000s',
    description:
      'A thick, mid-heavy British high-gain head with an overdrive tightening the low end, through an oversized four-by-twelve, for brutal, down-tuned 2000s metal riffs.',
    inspiration:
      'Late-2000s heavy metal: down-tuned, percussive riffs from a mid-heavy British high-gain head with an overdrive in front for tightness.',
    performance:
      'Riff is the boosted head. Groove backs the boost off for looser, heavier grooves. Lead adds the level lift and an echo. Tight cuts more low end for fast picking.',
    before: [
      lowCutScene(60),
      keyed('od', fx('GxTubeScreamer', { fslider0_: -6, fslider2_: 0.05 })),
    ],
    voices: [voice('Head', nam('orange-rockerverb'), nam('ir-mesa-os'))],
    after: [echo(ECHO.digital, 360, 16, 0), verb(BLOOM.room, 0.8, 6)],
    scenes: blends(
      ['Riff', [1], 1, { cut: { freq: 100 } }],
      ['Groove', [1], 1, { od: { fslider0_: -16 } }],
      ['Lead', [1], LEAD, { echo: { mix: 16 } }],
      ['Tight', [1], 1, { cut: { freq: 160 } }],
    ),
  }),
  sceneRig({
    id: 'AR-39',
    name: 'Clean Platform Shred',
    genres: ['Progressive', 'Pop'],
    era: 'Modern',
    description:
      'A clear, sustaining clean head through a one-by-twelve with compression, chorus and echo, for intricate modern clean tapping, chicken-picking and pop-flavoured riffs.',
    inspiration:
      '2010s and 2020s instrumental guitar: a compressed, glassy clean for tapping, hybrid picking and fast funky lines, with a light overdrive for leads.',
    performance:
      'Clean is the compressed clean for tapping and picking. Chorus widens it. Lead adds an overdrive with the level lift. Wide adds a stereo echo for slower parts.',
    before: [
      snapComp(),
      keyed('od', fx('GxTubeScreamer', { fslider0_: -16, fslider2_: 0.05 })),
    ],
    voices: [voice('Clean', nam('steel-clean'), level(16), nam('ir-deluxe'))],
    after: [
      motion(MOTION.chorus, 0.6, 40, 0),
      echo(ECHO.digital, 360, 22, 0),
      verb(BLOOM.room, 1, 9),
    ],
    scenes: blends(
      ['Clean', [1], 1.05],
      ['Chorus', [1], 1.05, { motion: { mix: 45 } }],
      [
        'Lead',
        [1],
        LEAD,
        { od: { fslider2_: 0.6, fslider0_: -10 }, echo: { mix: 14 } },
      ],
      ['Wide', [1], 1.05, { echo: { mix: 28 }, verb: { mix: 16 } }],
    ),
  }),
  sceneRig({
    id: 'AR-40',
    name: 'Eight String Precision',
    genres: ['Progressive', 'Modern metal'],
    era: 'Modern',
    description:
      'A tight boost into a saturated modern high-gain rig for extended-range rhythms, and a warm clean for jazz-flavoured chords and tapping, for progressive instrumental metal.',
    inspiration:
      '2010s progressive instrumental metal: very tight, percussive extended-range rhythm from a boosted high-gain amp, and lush, jazzy clean chords in between.',
    performance:
      'Djent is the boosted rig for tight rhythm. Clean is the warm clean for chords and tapping. Lead adds the level lift and an echo. Blend lays the clean over a quieter rhythm.',
    before: [lowCutScene(50)],
    voices: [
      voice('Rhythm', nam('drive-fortin'), nam('stealth-5150-rig')),
      voice('Clean', nam('polytone-jazz'), level(12)),
    ],
    after: [
      motion(MOTION.chorus, 0.6, 35, 0),
      echo(ECHO.digital, 380, 20, 0),
      verb(BLOOM.room, 1, 8),
    ],
    scenes: blends(
      ['Djent', [1, 0], 1, { cut: { freq: 110 } }],
      ['Clean', [0, 1], 1.15, { motion: { mix: 35 }, echo: { mix: 14 } }],
      ['Lead', [1, 0], LEAD, { echo: { mix: 16 } }],
      ['Blend', [0.5, 0.8], 1.05, { motion: { mix: 20 } }],
    ),
  }),
  sceneRig({
    id: 'AR-41',
    name: 'Baroque Stack Lead',
    genres: ['Heavy metal', 'Progressive'],
    era: '80s',
    description:
      'A preamp-style distortion pedal into a huge, bright, cranked stack, with chorus and echo, for fast, singing neoclassical lead lines and arpeggios.',
    inspiration:
      'Mid-1980s neoclassical metal: a single-coil guitar into a preamp pedal and a cranked stack, harmonic-minor runs, chorus and a long echo.',
    performance:
      'Lead is the pedal into the stack with the level lift and an echo. Rhythm backs the pedal off. Chorus adds the chorus for slower melodies. Hall opens a long hall for ballads.',
    before: [
      keyed('dist', fx('GxMXR Distortion', { DRIVE: 0.45, VOLUME: 0.55 })),
    ],
    voices: [voice('Stack', nam('plexi-major'))],
    after: [
      motion(MOTION.chorus, 0.7, 35, 0),
      echo(ECHO.digital, 420, 22, 14),
      verb(BLOOM.room, 1, 8),
    ],
    scenes: blends(
      ['Lead', [1], LEAD],
      ['Rhythm', [1], 1.05, { dist: { DRIVE: 0.2 }, echo: { mix: 0 } }],
      ['Chorus', [1], LEAD, { motion: { mix: 40 } }],
      ['Hall', [1], LEAD, { verb: { mode: BLOOM.hall, decay: 2.8, mix: 20 } }],
    ),
  }),
  sceneRig({
    id: 'AR-42',
    name: 'Gated Fuzz Art Pop',
    genres: ['Indie', 'Experimental'],
    era: 'Modern',
    description:
      'A small boosted combo with a gated, synth-like fuzz and an octave below, for angular art-pop riffs that sound almost like a keyboard.',
    inspiration:
      '2010s art pop: a small combo, a heavily gated fuzz that cuts off sharply between notes and an octave below, so the guitar sounds like a synth.',
    performance:
      'Clean is the combo on its own. Fuzz adds the gated fuzz. Synth adds the octave below under the fuzz. Lead adds the level lift with a short echo.',
    before: [fuzz(70, 45, 0, 0)],
    voices: [
      voice('Combo', nam('deluxe-boost')),
      voice('Octave', pitchFx(-12)),
    ],
    after: [echo(ECHO.digital, 260, 12, 0), verb(BLOOM.room, 0.8, 7)],
    scenes: blends(
      ['Clean', [0.7, 0], 1.2],
      ['Fuzz', [1, 0], 1, { fuzz: { mix: 90 } }],
      ['Synth', [1, 0.6], 1, { fuzz: { mix: 100 } }],
      ['Lead', [1, 0], LEAD, { fuzz: { mix: 80 }, echo: { mix: 14 } }],
    ),
  }),
  // Seventh batch: jam band rigs (private song table: 2026-12-04).
  sceneRig({
    id: 'AR-43',
    name: 'Envelope Jam Clean',
    genres: ['Classic rock', 'Country'],
    era: '70s',
    description:
      'A huge, clean two-by-twelve head with a filter that opens as you pick for a vocal, quacky tone, for long, melodic improvised jams with bright, round single notes.',
    inspiration:
      '1970s jam rock: a very clean, very loud amp, a bright, round single-note tone and a filter effect that makes the guitar talk during long improvisations.',
    performance:
      'Clean is the big clean for melodic lines. Quack opens the filter with each note: pick harder and it opens further. Lead adds the level lift with a little echo. Space opens long echoes for the spacey jams.',
    before: [wah(12, 45, 70, 0, wahFunk(65))],
    voices: [voice('Head', nam('twin-wash'), level(16), nam('ir-deluxe'))],
    after: [echo(ECHO.tape, 420, 26, 0), verb(BLOOM.room, 1.1, 9)],
    scenes: blends(
      ['Clean', [1], 1.05],
      ['Quack', [1], 1.05, { wah: { mix: 100 } }],
      ['Lead', [1], LEAD, { echo: { mix: 12 } }],
      [
        'Space',
        [0.8],
        1.15,
        { echo: { mix: 32, feedback: 50 }, verb: { mix: 20 } },
      ],
    ),
  }),
  sceneRig({
    id: 'AR-44',
    name: 'Stacked Drive Peaks',
    genres: ['Classic rock', 'Progressive'],
    era: '90s',
    description:
      'A tight boutique crunch amp with stacked overdrives and a long sustain, for jams that build from a clean groove to a soaring, sustained peak.',
    inspiration:
      '1990s jam rock: a tight crunch amp, two overdrives stacked for the peaks, and solos that build for minutes over a repeating groove.',
    performance:
      'Groove is the amp backed off. Drive adds the overdrive. Peak stacks the overdrive harder with Oxidal Sustain and the level lift. Loop adds long echoes for ambient sections.',
    before: [
      keyed('od', fx('GxTubeScreamer', { fslider0_: -16, fslider2_: 0.1 })),
      sustainFx(60, 0),
    ],
    voices: [voice('Amp', nam('mark-crunch'))],
    after: [echo(ECHO.digital, 450, 24, 0), verb(BLOOM.room, 1, 9)],
    scenes: blends(
      ['Groove', [0.6], 1.2],
      ['Drive', [1], 1, { od: { fslider2_: 0.5, fslider0_: -12 } }],
      [
        'Peak',
        [1],
        LEAD,
        {
          od: { fslider2_: 0.9, fslider0_: -10 },
          sustain: { on: 1 },
          echo: { mix: 14 },
        },
      ],
      [
        'Loop',
        [0.7],
        1.15,
        { echo: { mix: 34, feedback: 55 }, verb: { mix: 18 } },
      ],
    ),
  }),
];
