import { type FactoryRecipe, fx, nam, voice } from '../factoryRecipes.ts';
import {
  blends,
  BLOOM,
  ECHO,
  echo,
  MOTION,
  motion,
  pitchFx,
  preEq,
  sceneRig,
  softComp,
  verb,
  wah,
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
      'Riff is the stack on its own. Boost adds the mid-boost pedal for solos. Chorus adds the wide chorus after the amp. Wah parks the wah half open under the boost.',
    before: [wah(50, 50, 75, 0)],
    voices: [
      voice('Riff', nam('jcm-2203')),
      voice('Boost', nam('drive-sd1'), nam('jcm-2203')),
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
      ['Wah', [0, 1], LEAD, { wah: { mix: 100, position: 50 } }],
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
      'Riff is the amp on its own. Wah parks the wah half open for the solo. Swirl adds the wide chorus. Lead adds the level lift and an echo.',
    before: [wah(50, 50, 75, 0)],
    voices: [voice('Amp', nam('dual-rec-g'))],
    after: [
      motion(MOTION.chorus, 0.4, 50, 0),
      echo(ECHO.digital, 420, 24, 0),
      verb(BLOOM.room, 1.4, 8),
    ],
    scenes: blends(
      ['Riff', [0.8], 1.3],
      ['Wah', [1], LEAD, { wah: { mix: 100, position: 50 } }],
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
      'Riff is the stack alone. Wah parks the wah all the way down for the scratching sound. Phase adds the phaser. Octave adds the pitch path an octave up. Lead adds the delay and the level lift.',
    before: [],
    voices: [
      voice('Riff', nam('jcm-2204')),
      voice('Octave', nam('jcm-2204'), pitchFx(12)),
    ],
    after: [
      nam('ir-marshall-g12'),
      wah(50, 55, 80, 0),
      motion(MOTION.phaser, 0.5, 50, 0),
      echo(ECHO.digital, 380, 26, 0),
    ],
    scenes: blends(
      ['Riff', [1, 0], 1.2],
      ['Wah', [1, 0], 1.2, { wah: { mix: 100, position: 100 } }],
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
      'Clean is the compressor and the stack with the guitar volume rolled back. Distortion adds the hard distortion pedal. Fuzz swaps in the thick fuzz. Lead adds the fuzz, the wah and the level lift.',
    before: [softComp(-30), wah(50, 50, 75, 0)],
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
      ['Lead', [0, 0, 1], LEAD, { wah: { mix: 100, position: 55 } }],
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
      'A saturated master-volume stack with a tight overdrive in front, a compressor for even sustain and a digital delay. Fast, polished modern metal rhythm and sweeping leads.',
    inspiration:
      'Modern hard-rock and metal guitar: a saturated stack, a tight overdrive and a compressor for even sustain, with an octave and a delay in the lead.',
    performance:
      'Rhythm is the stack with the compressor. Boost adds the tight overdrive. Lead adds the overdrive, the level lift and a digital delay.',
    before: [softComp(-30)],
    voices: [
      voice('Rhythm', nam('jcm-lead')),
      voice('Boost', nam('drive-sd1'), nam('jcm-lead')),
    ],
    after: [echo(ECHO.digital, 380, 22, 0), verb(BLOOM.room, 1.2, 8)],
    scenes: blends(
      ['Rhythm', [1, 0], 1.2],
      ['Boost', [0, 1], 1.15],
      ['Lead', [0, 1], LEAD, { echo: { mix: 18 } }],
      ['Tight', [0.8, 0], 1.25],
    ),
  }),
  sceneRig({
    id: 'AR-10',
    name: 'Tight Gate Rhythm',
    genres: ['Modern metal', 'Thrash'],
    era: 'Modern',
    description:
      'A tight, wide fifty-watt high-gain head with a six-band equaliser and an overdrive in front, a boost for leads and a short delay and reverb after it. Fast, controlled palm-muted rhythm and clear, driving leads.',
    inspiration:
      'Modern metalcore and thrash guitar: an equaliser and an overdrive pushing a tight high-gain head, with a boost for leads and a small delay and reverb after it.',
    performance:
      'Rhythm is the equaliser and overdrive into the head, for tight palm-muted riffs. Lead adds the level lift and the delay. Open drops the overdrive for chords that ring. Hall opens the reverb behind the open chords.',
    before: [preEq(2, 3)],
    voices: [
      voice('Rhythm', nam('drive-ts9'), nam('5150-iii-50')),
      voice('Open', nam('5150-iii-50')),
    ],
    after: [
      nam('ir-mesa-st'),
      echo(ECHO.digital, 340, 20, 0),
      verb(BLOOM.room, 1.2, 8),
    ],
    scenes: blends(
      ['Rhythm', [1, 0], 1.2],
      ['Lead', [1, 0], LEAD, { echo: { mix: 16 } }],
      ['Open', [0, 1], 1.2],
      ['Hall', [0, 1], 1.2, { verb: { mix: 20 } }],
    ),
  }),
];
