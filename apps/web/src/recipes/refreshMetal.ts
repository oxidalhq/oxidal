// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  type FactoryRecipe,
  fx,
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
  LEAD,
  lowCutScene,
  MOTION,
  motion,
  pitchFx,
  plainRig,
  preEq,
  sceneRig,
  sends,
  verb,
  wah,
  wahLead,
} from './refreshKit.ts';

// Keep the upper-mid bite of this capture and roll off its fizzy top end.
const grooveHighCut = () => highCut(6800);

/**
 * Refreshed collection: thrash, groove, modern and progressive metal, nu and
 * gothic metal, metalcore, death, black and doom. Every rig names its captures
 * by voice id only. Most amp heads are followed by a separate cabinet impulse
 * so you can swap in your own.
 *
 * @see docs/factory-collection.md
 */
export const refreshMetalRecipes: FactoryRecipe[] = [
  sceneRig({
    id: 'MT-01',
    name: 'Fade And Chug',
    genres: ['Thrash', 'Heavy metal'],
    era: '80s',
    showBand: true,
    description:
      'A tight, scooped thrash rhythm with a clean, chorused intro and a lead. The classic quiet-intro, heavy-riff set in one rig.',
    inspiration:
      'Tight, palm-muted thrash rhythm guitar from the mid-1980s, with a clean chorused intro before the riff drops.',
    performance:
      'Intro is the clean, chorused amp with a slow echo. Chug is the tight, scooped rhythm. Open lets the chords ring for the chorus, and Lead adds the level lift and a short echo.',
    before: [lowCutScene(70)],
    voices: [
      voice('Intro', nam('pro-reverb')),
      voice('Thrash', nam('mark-iic'), nam('ir-mesa-os')),
    ],
    after: [
      motion(MOTION.chorus, 0.5, 45, 0),
      echo(ECHO.digital, 380, 30, 0),
      verb(BLOOM.room, 1.2, 8),
    ],
    scenes: blends(
      ['Intro', [1, 0], 1.3, { motion: { mix: 55 }, echo: { mix: 22 } }],
      ['Chug', [0, 0.8], 1.3, { cut: { freq: 140 } }],
      ['Open', [0, 1], 1.15, { cut: { freq: 45 } }],
      ['Lead', [0, 1], 1.12, { echo: { mix: 18 } }],
    ),
  }),
  sceneRig({
    id: 'MT-02',
    name: 'Odd Meter Suite',
    genres: ['Progressive', 'Modern metal'],
    era: '2000s',
    description:
      'A chorused clean, a tight prog rhythm and a singing lead head through a separate impulse, for progressive metal with a lot of dynamic range.',
    inspiration:
      'Progressive metal of the 1990s and 2000s: a clean, chorused intro, a tight articulate rhythm and a long, fluid lead.',
    performance:
      'Clean is the chorused amp. Rhythm is the tight, articulate prog rhythm. Lead is the singing lead head with the level lift and a dotted echo, and Solo adds a longer echo and hall.',
    voices: [
      voice('Clean', nam('twin-65')),
      voice('Rhythm', nam('prog-rhythm'), nam('ir-mesa-st')),
      voice('Lead', nam('jp-2c'), nam('ir-mesa-st')),
    ],
    after: [
      motion(MOTION.chorus, 0.45, 40, 0),
      echo(ECHO.digital, 420, 32, 0, { division: 7 }),
      verb(BLOOM.hall, 1.8, 10),
    ],
    scenes: blends(
      ['Clean', [1, 0, 0], 1.3, { motion: { mix: 50 } }],
      ['Rhythm', [0, 0.9, 0], 1.25],
      ['Lead', [0, 0, 1], 1.12, { echo: { mix: 20 } }],
      ['Solo', [0, 0, 1], 1.12, { echo: { mix: 30 }, verb: { mix: 22 } }],
    ),
  }),
  sceneRig({
    id: 'MT-03',
    name: 'Clear Skies',
    genres: ['Progressive', 'Post-rock'],
    era: 'Modern',
    description:
      'A glassy chorused clean with a shimmering hall and a modern lead amp with a dotted echo, for lush, melodic instrumental metal.',
    inspiration:
      'Lush, melodic instrumental guitar of the 2010s: a glassy, washed clean and a singing, delayed lead.',
    performance:
      'Wash is the clean with chorus and a long shimmering hall. Rhythm is the lead amp backed off for tight low-string figures. Lead adds the level lift and a dotted echo, and Sky opens a long echo and shimmer for the final phrase.',
    voices: [
      voice('Clean', nam('jc-warm'), nam('ir-twin')),
      voice('Lead', nam('5150-iii-100')),
    ],
    after: [
      motion(MOTION.chorus, 0.4, 40, 0),
      echo(ECHO.digital, 440, 34, 0, { division: 7 }),
      verb(BLOOM.hall, 2.2, 14),
    ],
    scenes: blends(
      [
        'Wash',
        [1, 0],
        1.3,
        { motion: { mix: 55 }, verb: { mode: BLOOM.shimmer, mix: 28 } },
      ],
      ['Rhythm', [0, 0.65], 1.3],
      ['Lead', [0, 1], 1.12, { echo: { mix: 24 } }],
      [
        'Sky',
        [0, 1],
        1.12,
        { echo: { mix: 34 }, verb: { mode: BLOOM.shimmer, mix: 30 } },
      ],
    ),
  }),
  sceneRig({
    id: 'MT-04',
    name: 'Deep Water',
    genres: ['Modern metal', 'Death metal'],
    era: '2000s',
    description:
      'A modern fifty-watt high-gain head and cabinet with almost nothing in front of it, as documented for this style: the amp does the work, with a long hall and echo for atmospheric breaks.',
    inspiration:
      'Heavy, groove-driven modern metal from the 2000s, played through a high-gain head with very few pedals: huge stop-start riffs, pinch-harmonic squeals and an ambient break.',
    performance:
      'Chug is the tight rhythm. Wall opens the amp for big chords. Squeal lifts the level with a touch of echo for pinch harmonics, and Whale opens a long hall and echo for the slow, atmospheric break.',
    before: [lowCutScene(60)],
    voices: [voice('Amp', nam('5150-iii-50'))],
    after: [echo(ECHO.tape, 520, 38, 0), verb(BLOOM.hall, 2.4, 8)],
    scenes: sends(
      1.25,
      ['Chug', 0.8, { cut: { freq: 140 } }],
      ['Wall', 1, { cut: { freq: 45 } }],
      ['Squeal', 1, { echo: { mix: 12 } }, LEAD],
      ['Whale', 0.6, { echo: { mix: 34 }, verb: { mix: 28 } }],
    ),
  }),
  sceneRig({
    id: 'MT-05',
    name: 'Eight Strings Down',
    genres: ['Modern metal', 'Progressive'],
    era: '2000s',
    description:
      'A tight low-tuned rhythm sound with a scene-specific low cut before the amp and a gentle bass trim after the cabinet.',
    inspiration:
      'Hyper-tight, low-tuned, polyrhythmic metal from the 2000s: palm-muted chugs that stop on a pin, from a heavy extreme-metal head.',
    performance:
      'Open lets the low end through. Tight raises the low cut. Chop raises it further for staccato riffs, and Lead lifts the level with a mid low cut for a flat, cutting solo.',
    before: [lowCutScene(40)],
    voices: [voice('Stack', nam('randall-satan'))],
    after: [fx('ZamEQ2', { boostl: -3, fl: 140 }), verb(BLOOM.room, 0.8, 6)],
    scenes: sends(
      1.25,
      ['Open', 0.85, { cut: { freq: 40 } }],
      ['Tight', 0.95, { cut: { freq: 90 } }],
      ['Chop', 1, { cut: { freq: 130 } }],
      ['Lead', 1, { cut: { freq: 90 }, verb: { mix: 16 } }, LEAD],
    ),
  }),
  sceneRig({
    id: 'MT-06',
    name: 'Texas Scoop · Broad Wah',
    genres: ['Thrash', 'Heavy metal'],
    era: '90s',
    showBand: true,
    description:
      'Scooped rhythm, a chorused clean and two leads. A broad wah blends with the direct amp sound after distortion.',
    inspiration:
      'Sharp, scooped, hard-hitting groove metal of the early 1990s: a clean chorused ballad, a cutting rhythm and a vocal wah lead.',
    performance:
      'Clean adds chorus. Chug keeps the rhythm tight. Lead adds a short echo. Broad Wah keeps the full amp tone underneath a lower, wider filter that opens as you pick, with less echo.',
    before: [preEq(3, 3)],
    voices: [
      voice('Clean', nam('twin-clean')),
      voice('Groove', nam('cutting-nineties'), grooveHighCut()),
    ],
    after: [
      wah(28, 22, 65, 0, wahLead(50, { voice: 0 })),
      motion(MOTION.chorus, 0.5, 45, 0),
      echo(ECHO.digital, 360, 24, 0),
      verb(BLOOM.room, 1.1, 8),
    ],
    scenes: blends(
      ['Clean', [1, 0], 1.3, { motion: { mix: 55 } }],
      ['Chug', [0, 0.85], 1.25],
      ['Lead', [0, 1], 1.12, { echo: { mix: 16 } }],
      ['Broad Wah', [0, 0.85], 1, { echo: { mix: 8 }, wah: { mix: 45 } }],
    ),
  }),
  plainRig({
    id: 'MT-07',
    name: 'Southern Grind',
    genres: ['Thrash', 'Hard rock'],
    era: '90s',
    tier: 'full',
    description:
      'A sharp, scooped groove-metal stack with its top end smoothed and a small room. Plain rig for heavy, bluesy riffs.',
    inspiration:
      'Sharp, scooped, bluesy groove-metal rhythm of the early 1990s, with a hard pick attack.',
    performance:
      'Pick near the bridge and let the open strings ring between chords. The amp does the work; keep the guitar tone up for bite.',
    chain: [nam('cutting-nineties'), grooveHighCut(), verb(BLOOM.room, 0.9, 6)],
  }),
  sceneRig({
    id: 'MT-08',
    name: 'Groove Pit',
    genres: ['Thrash', 'Modern metal'],
    era: '90s',
    description:
      'A saturated, scooped stack with a close-miked cabinet and an overdrive boost in front, for chunky 1990s groove and thrash riffs.',
    inspiration:
      'Tight, chunky groove and thrash metal from the 1990s, with percussive low strings: a saturated head with a tube-screamer-style boost keeping the low end tight.',
    performance:
      'Chug trims the low end for percussive rhythm. Thrash cuts more bass for faster riffs. Lead adds a short echo and a level lift. Break lets more bass into the overdrive for a heavier, looser part.',
    before: [lowCutScene(72)],
    voices: [voice('Boosted', nam('drive-ts9'), nam('dual-rec-g'))],
    after: [echo(ECHO.digital, 360, 22, 0), verb(BLOOM.room, 0.9, 6)],
    scenes: sends(
      0.34,
      ['Chug', 0.9, { cut: { freq: 72 } }],
      ['Thrash', 1, { cut: { freq: 100 } }],
      ['Lead', 1, { cut: { freq: 80 }, echo: { mix: 16 } }, LEAD],
      ['Break', 0.6, { cut: { freq: 45 } }],
    ),
  }),
  sceneRig({
    id: 'MT-09',
    name: 'Fifty Watt Fury',
    genres: ['Modern metal', 'Thrash'],
    era: '2000s',
    description:
      'A dark, huge amp from the extreme-metal side with a boost, for fast, aggressive modern metal. Both paths stay loaded, so scene changes never reload a capture.',
    inspiration:
      'Fast, aggressive, bright modern metal of the 2000s, from a head voiced for extreme styles.',
    performance:
      'Open is the amp alone for open chords. Tight adds the boost for fast palm mutes. Chug is the boosted path at full drive, and Lead lifts the level for a short solo.',
    before: [lowCutScene(70)],
    voices: [
      voice('Open', nam('randall-satan')),
      voice('Boosted', nam('drive-fortin'), nam('randall-satan')),
    ],
    after: [verb(BLOOM.room, 0.8, 6)],
    scenes: blends(
      ['Open', [0.8, 0], 1.3],
      ['Tight', [0.3, 0.65], 1.2],
      ['Chug', [0, 0.9], 1.1, { cut: { freq: 140 } }],
      ['Lead', [0, 1], 1.12, { verb: { mix: 16 } }],
    ),
  }),
  sceneRig({
    id: 'MT-10',
    name: 'Midnight Atrium',
    genres: ['Modern metal', 'Pop'],
    era: '2000s',
    description:
      'A glassy, chorused clean for arpeggios and a polished, heavy British-style head through a separate four-by-twelve impulse, for gothic and symphonic metal where the guitar sits beside a piano and a choir. The heavy amp follows the head and cabinet documented for this band.',
    inspiration:
      'Polished gothic rock and metal of the 2000s: clean, chorused arpeggios under a heavy, tight chorus and a short lead.',
    performance:
      'Arpeggio is the clean with chorus and a big hall. Verse is the heavy amp backed off. Chorus is the heavy amp driven hard, and Lead adds the level lift and a dotted echo.',
    before: [lowCutScene(60)],
    voices: [
      voice('Clean', nam('jc-glass'), nam('ir-jc')),
      voice('Heavy', nam('orange-rockerverb'), nam('ir-orange-v30')),
    ],
    after: [
      motion(MOTION.chorus, 0.45, 40, 0),
      echo(ECHO.digital, 400, 28, 0, { division: 7 }),
      verb(BLOOM.hall, 2, 12),
    ],
    scenes: blends(
      ['Arpeggio', [1, 0], 1.3, { motion: { mix: 55 }, verb: { mix: 22 } }],
      ['Verse', [0, 0.65], 1.3, { cut: { freq: 140 } }],
      ['Chorus', [0, 1], 1.1, { cut: { freq: 45 } }],
      ['Lead', [0, 1], 1.12, { echo: { mix: 22 } }],
    ),
  }),
  sceneRig({
    id: 'MT-11',
    name: 'Seven String Pit',
    genres: ['Modern metal', 'Grunge'],
    era: '2000s',
    description:
      'A hyper-tight rhythm amp for low-tuned, rhythmic riffs, a clean chorused section and a lead, for nu and alternative metal.',
    inspiration:
      'Low-tuned, rhythmic alternative metal of the late 1990s and 2000s: a tight chug, a clean chorused bridge and a short lead.',
    performance:
      'Chug is the tight, scooped rhythm. Clean is the chorused bridge. Open lets the chords ring for the chorus, and Lead lifts the level.',
    before: [lowCutScene(60)],
    voices: [
      voice('Clean', nam('deluxe-clean')),
      voice('Pit', nam('metalcore-heaven')),
    ],
    after: [motion(MOTION.chorus, 0.5, 40, 0), verb(BLOOM.room, 1, 8)],
    scenes: blends(
      ['Chug', [0, 0.8], 1.3, { cut: { freq: 140 } }],
      ['Clean', [1, 0], 1.3, { motion: { mix: 50 } }],
      ['Open', [0, 1], 1.15, { cut: { freq: 45 } }],
      ['Lead', [0, 1], 1.12, { verb: { mix: 14 } }],
    ),
  }),
  sceneRig({
    id: 'MT-12',
    name: 'Frost Tremolo',
    genres: ['Black metal'],
    era: '90s',
    description:
      'A thin, cold, bright black-metal rig with the low end cut away and a long, icy hall. A clean section is one scene away.',
    inspiration:
      'Thin, buzzing, treble-heavy tremolo-picked guitar from 1990s Scandinavian black metal, drenched in a cold, wide hall.',
    performance:
      'Raw is the thin, bright rhythm. Storm pushes the gain for fast tremolo picking. Cold opens the long hall for slow, droning chords, and Clean is a dark, open clean for the quiet interlude.',
    before: [lowCutScene(220), highCut(9000)],
    voices: [voice('Raw', nam('engl-lead')), voice('Clean', nam('tone-king'))],
    after: [verb(BLOOM.hall, 2.8, 12)],
    scenes: blends(
      ['Raw', [0.75, 0], 1.3],
      ['Storm', [1, 0], 1.1, { cut: { freq: 110 } }],
      ['Cold', [0.75, 0], 1.3, { verb: { mix: 34, decay: 4.5 } }],
      ['Clean', [0, 0.6], 1.4, { verb: { mix: 24 } }],
    ),
  }),
  sceneRig({
    id: 'MT-13',
    name: 'Funeral Crawl',
    genres: ['Doom and sludge'],
    era: '70s',
    description:
      'Two slow, huge doom distortion boxes each into a thick head and a separate cabinet impulse: a heavy crawl and a hazy, cavernous one. Four captures, no other effects.',
    inspiration:
      'Slow, huge, down-tuned doom of the 1970s and 1980s: a distortion box into a thick head, played far below the pulse.',
    performance:
      'Crawl is the heavy, sub-weighted distortion. Cavern is the hazy, darker one. Smoke blends both paths for a thick chord, and Lead lifts the level on the heavy path for a slow solo.',
    tier: 'lite',
    voices: [
      voice(
        'Crawl',
        nam('doom-obliterator'),
        nam('orange-rockerverb'),
        nam('ir-orange-v30'),
      ),
      voice(
        'Cavern',
        nam('doom-cavern'),
        nam('orange-rockerverb'),
        nam('ir-orange-v30'),
      ),
    ],
    scenes: blends(
      ['Crawl', [0.9, 0], 1.3],
      ['Cavern', [0, 0.9], 1.3],
      ['Smoke', [0.6, 0.6], 1.15],
      ['Lead', [1, 0.4], 1.05],
    ),
  }),
  plainRig({
    id: 'MT-14',
    name: 'Smoke And Sub',
    genres: ['Doom and sludge', 'Experimental'],
    era: '90s',
    description:
      'An Oxidal Fuzz into a thick head with a separate impulse, with an octave below blended in for sub-heavy, hypnotic stoner riffs. Plain rig.',
    inspiration:
      'Hypnotic, sub-heavy stoner and sludge riffs of the 1990s: a thick fuzz, a loud head and an octave below.',
    performance:
      'Play slow, open riffs and let the notes ring. The octave below blends in at all times, so keep chords sparse and play single notes.',
    chain: [
      fuzz(85, 40, 100, -2),
      nam('orange-terror'),
      level(14),
      nam('ir-orange-v30'),
      pitchFx(-12, 0.4),
    ],
  }),
  plainRig({
    id: 'MT-15',
    name: 'Buzzsaw Cellar',
    genres: ['Death metal'],
    era: '90s',
    description:
      'A captured distortion box with every knob at full, into a modified fifty-watt head and a dark impulse, for old-school, buzzsaw death metal. Plain rig, no other effects.',
    inspiration:
      'Buzzing, sawtooth, down-tuned death metal from early-1990s Scandinavia and Florida: a metal distortion box with the knobs turned up into a loud stack.',
    performance:
      'Play fast, muted tremolo-picked riffs. The pedal capture sets the buzz and the amp tightens it. Keep the guitar volume up.',
    tier: 'lite',
    chain: [nam('hm2-buzz'), nam('jmp-modded'), nam('ir-brutal')],
  }),
  sceneRig({
    id: 'MT-16',
    name: 'Slaughterhouse',
    genres: ['Death metal', 'Thrash'],
    era: '90s',
    description:
      'A raw, mid-forward early high-gain head through a separate straight impulse, from a tight riff to a slow, heavy breakdown. For death and thrash metal.',
    inspiration:
      'Raw, mid-forward, down-tuned death and thrash metal from the early 1990s: a tight, loud head and a slow, heavy breakdown.',
    performance:
      'Riff is the tight, fast rhythm. Blast backs off the low end for very fast parts. Breakdown opens the low end for slow, heavy chords, and Lead adds the level lift.',
    voices: [voice('Head', nam('5150-early'), nam('ir-mesa-st'))],
    before: [lowCutScene(70)],
    after: [verb(BLOOM.room, 0.9, 6)],
    scenes: sends(
      1.25,
      ['Riff', 0.95, { cut: { freq: 95 } }],
      ['Blast', 0.85, { cut: { freq: 170 } }],
      ['Breakdown', 1, { cut: { freq: 45 } }],
      ['Lead', 1, { verb: { mix: 14 } }, LEAD],
    ),
  }),
  sceneRig({
    id: 'MT-17',
    name: 'Melodic Frost',
    genres: ['Death metal', 'Progressive'],
    era: '2000s',
    description:
      'A tight, cutting high-gain rig for riffs and a lead with a harmony path above it, for melodic death metal.',
    inspiration:
      'Melodic, harmonised death metal of the 2000s: tight rhythm guitar and a lead with a harmony a third above.',
    performance:
      'Rhythm is the tight rig with the low end trimmed. Crunch backs the drive off and opens the low end for ringing sections. Lead adds the echo and the level lift, and Harmony adds a second path a few semitones above.',
    before: [lowCutScene(70)],
    voices: [
      voice('Rhythm', nam('5150-sneap')),
      voice('Harmony', nam('5150-sneap'), pitchFx(4, 1)),
    ],
    after: [echo(ECHO.digital, 380, 24, 0), verb(BLOOM.room, 1, 7)],
    scenes: blends(
      ['Rhythm', [1, 0], 1.3, { cut: { freq: 120 } }],
      ['Crunch', [0.5, 0], 1.4, { cut: { freq: 45 } }],
      ['Lead', [1, 0], 1.12, { echo: { mix: 16 }, cut: { freq: 90 } }],
      ['Harmony', [1, 0.55], 1.05, { echo: { mix: 16 }, cut: { freq: 90 } }],
    ),
  }),
  sceneRig({
    id: 'MT-18',
    name: 'Castle Gates',
    genres: ['Heavy metal', 'Progressive'],
    era: '2000s',
    description:
      'A fat European high-gain head for fast, melodic power metal, with a harmony path above the lead and a big hall. Both paths stay loaded between scenes.',
    inspiration:
      'Fast, melodic, harmonised power metal of the late 1990s and 2000s: galloping rhythm and bright twin leads.',
    performance:
      'Riff is the tight, galloping rhythm. Gallop opens the low end for the full-width parts. Lead adds the level lift and echo, and Choir blends in the harmony path above the lead for the twin line.',
    before: [lowCutScene(70)],
    voices: [
      voice('Stack', nam('engl-lead')),
      voice('Choir', nam('engl-lead'), pitchFx(4, 1)),
    ],
    after: [echo(ECHO.digital, 360, 24, 0), verb(BLOOM.hall, 1.8, 10)],
    scenes: blends(
      ['Riff', [0.8, 0], 1.3, { cut: { freq: 130 } }],
      ['Gallop', [1, 0], 1.15, { cut: { freq: 55 } }],
      ['Lead', [1, 0], 1.12, { echo: { mix: 20 } }],
      ['Choir', [1, 0.55], 1.05, { echo: { mix: 20 } }],
    ),
  }),
  sceneRig({
    id: 'MT-19',
    name: 'Breakdown Day',
    genres: ['Modern metal', 'Death metal'],
    era: '2000s',
    description:
      'A scooped high-gain stack with a close-miked cabinet for metalcore riffs and breakdowns, with a clean section for the singing part.',
    inspiration:
      'Heavy, scooped metalcore of the 2000s: a tight verse riff, a huge breakdown and a clean, singing chorus.',
    performance:
      'Verse is the tight, scooped riff. Breakdown opens the low end for slow, heavy chords. Sing is the clean amp with a chorus for the melodic chorus, and Lead lifts the level.',
    voices: [
      voice('Clean', nam('matchless-clean')),
      voice('Heavy', nam('dual-rec-g'), lowCutScene(78)),
    ],
    after: [motion(MOTION.chorus, 0.5, 40, 0), verb(BLOOM.room, 1, 8)],
    scenes: blends(
      ['Verse', [0, 0.85], 0.35, { cut: { freq: 78 } }],
      ['Breakdown', [0, 1], 0.3, { cut: { freq: 50 } }],
      ['Sing', [1, 0], 1.3, { motion: { mix: 50 } }],
      ['Lead', [0, 1], 0.3, { cut: { freq: 65 }, verb: { mix: 14 } }],
    ),
  }),
  sceneRig({
    id: 'MT-20',
    name: 'Fast Lane',
    genres: ['Thrash', 'Heavy metal'],
    era: '80s',
    description:
      'A mid-forward early stack with extra gain, a tremolo-picking scene and a wah for the lead, for fast, aggressive thrash.',
    inspiration:
      'Fast, aggressive, mid-forward thrash metal of the 1980s: a tight, modified stack and a wild, wah-driven lead.',
    performance:
      'Chug is the tight rhythm. Fast cuts lows and blends in a near-toe wah for a sharper pick attack. Lead opens the wah with your picking and adds the level lift, and Break opens the amp for a slow, heavy break.',
    before: [wah(50, 55, 75, 0, wahLead(0, { voice: 0 })), lowCutScene(80)],
    voices: [voice('Stack', nam('jmp-modded'), nam('ir-jcm900'))],
    after: [verb(BLOOM.room, 0.9, 6)],
    scenes: sends(
      1.25,
      ['Chug', 0.9, { cut: { freq: 115 } }],
      ['Fast', 0.8, { cut: { freq: 175 }, wah: { mix: 75, position: 95 } }],
      ['Lead', 1, { wah: { mix: 100, position: 25, depth: 60 } }, LEAD],
      ['Break', 1, { cut: { freq: 45 } }],
    ),
  }),
  sceneRig({
    id: 'MT-24',
    name: 'Punch Channel',
    genres: ['Modern metal', 'Thrash'],
    era: '2000s',
    description:
      'The three channels of one modern high-gain head and cabinet, side by side: an open blue channel, a punchy green channel and a saturated red channel. A lot of metal players find the green channel punchier than the red, and here you can hear why.',
    inspiration:
      'Modern high-gain metal of the 2000s and 2010s: a head with three channels, where the middle channel is the one that chugs.',
    performance:
      'Blue is the open, dynamic channel. Green is the punchy rhythm channel. Red is the saturated lead channel with the level lift. Chug blends the green channel with a little of the red for a thicker low end.',
    voices: [
      voice('Blue', nam('5150-blue')),
      voice('Green', nam('5150-green')),
      voice('Red', nam('5150-red')),
    ],
    after: [verb(BLOOM.room, 0.8, 6)],
    scenes: blends(
      ['Blue', [1, 0, 0], 1.3],
      ['Green', [0, 1, 0], 1.25],
      ['Red', [0, 0, 1], 1.12],
      ['Chug', [0, 0.9, 0.35], 1.2],
    ),
  }),
];
