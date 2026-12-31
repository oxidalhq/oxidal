// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { type FactoryRecipe, level, nam, voice } from '../factoryRecipes.ts';
import {
  blends,
  BLOOM,
  earlyRoom,
  ECHO,
  echo,
  highCut,
  LEAD,
  MOTION,
  motion,
  plainRig,
  sceneRig,
  sends,
  snapComp,
  softComp,
  verb,
  wah,
  wahFunk,
} from './refreshKit.ts';

/**
 * Refreshed collection: cleans, folk, jazz, soul, surf, country, funk, indie
 * and worship. Each rig uses a different capture from the others near it.
 *
 * @see docs/factory-collection.md
 */
export const refreshCleanRecipes: FactoryRecipe[] = [
  plainRig({
    id: 'CL-01',
    name: 'Parlour Strum',
    genres: ['Folk', 'Clean'],
    era: '60s',
    tier: 'full',
    description:
      'A small-combo clean with light compression and a small room, for strummed chords and fingerpicking. One chain, no scenes to manage.',
    inspiration:
      'Warm, uncluttered small-combo cleans from 1960s and early-1970s folk-rock and singer-songwriter records.',
    performance:
      'Load it and play. Roll the guitar volume back for soft fingerpicking and dig in for a little grit on the chorus.',
    chain: [softComp(-26), nam('deluxe-clean'), earlyRoom(20, 12)],
  }),
  sceneRig({
    id: 'CL-02',
    name: 'Open Window',
    genres: ['Folk', 'Pop'],
    era: '70s',
    description:
      'A rounded clean with a chorus you can switch in, for open chords and gentle picking. The same capture stays loaded in every scene.',
    inspiration:
      'Open, chorused cleans from 1970s soft-rock and folk-pop records, where the guitar sits beside the vocal.',
    performance:
      'Strum is the plain amp. Ring adds a slow chorus for wide chords. Pick drives the amp a little harder for fingerstyle, and Lift adds the one level lift for a short lead line.',
    before: [softComp(-26)],
    voices: [voice('Combo', nam('pro-reverb'))],
    after: [motion(MOTION.chorus, 0.6, 35, 0), verb(BLOOM.room, 1.2, 12)],
    scenes: sends(
      1.2,
      ['Strum', 0.45],
      ['Ring', 0.45, { motion: { mix: 40 } }],
      ['Pick', 0.7],
      ['Lift', 1, undefined, LEAD],
    ),
  }),
  plainRig({
    id: 'CL-03',
    name: 'Smooth Glass',
    genres: ['Jazz', 'Clean'],
    era: '80s',
    tier: 'full',
    description:
      'A bright, glassy solid-state clean with a soft chorus and a short plate. The classic smooth-jazz guitar sound with nothing to set up.',
    inspiration:
      'Glassy, chorused solid-state cleans from 1980s fusion and smooth-jazz records.',
    performance:
      'Play with the neck pickup and the tone rolled back a little. The chorus is gentle; leave the guitar volume up for single-note lines.',
    chain: [
      nam('jc-glass'),
      level(18.5),
      motion(MOTION.chorus, 0.45, 40, 45),
      verb(BLOOM.plate, 1.8, 14),
      nam('ir-jc'),
    ],
  }),
  plainRig({
    id: 'CL-04',
    name: 'Late Set',
    genres: ['Jazz'],
    era: '70s',
    description:
      'A warm, dark clean for jazz chords: a big American two-by-twelve combo, captured with its cabinet, with the top rolled off and a small room around it.',
    inspiration:
      'Dark, round hollow-body cleans from 1970s jazz club recordings, with no brightness and no effects.',
    performance:
      'Play chords and walking lines with the tone control low. Nothing here changes by scene, so set the volume once and leave it.',
    chain: [
      nam('twin-65-warm'),
      level(11),
      highCut(5200),
      verb(BLOOM.room, 1.1, 9),
    ],
  }),
  sceneRig({
    id: 'CL-05',
    name: 'Studio Rack',
    genres: ['Pop', 'Classic rock'],
    era: '80s',
    showBand: true,
    description:
      'A rack-style direct sound in three levels, from glassy clean to edge to smooth lead, with a chorus that makes it wide. Three captures stay loaded, so scene changes are instant.',
    inspiration:
      'Compressed, chorused direct-recording guitar from 1980s studio sessions, polished and wide.',
    performance:
      'Clean is the polished rhythm sound. Wide turns the chorus up for ballad chords. Edge is a warm crunch for riffs, and Lead is a smooth, compressed solo tone with the one level lift.',
    voices: [
      voice('Clean', nam('rockman-clean')),
      voice('Edge', nam('rockman-edge')),
      voice('Lead', nam('rockman-dist')),
    ],
    after: [motion(MOTION.chorus, 0.5, 45, 20), verb(BLOOM.plate, 1.6, 14)],
    scenes: blends(
      ['Clean', [1, 0, 0], 1.3],
      ['Wide', [1, 0, 0], 1.3, { motion: { mix: 60 } }],
      ['Edge', [0, 1, 0], 1.3],
      ['Lead', [0, 0, 1], 1.45],
    ),
    categories: ['Scenes', 'Session'],
  }),
  sceneRig({
    id: 'CL-06',
    name: 'Velvet Hollow',
    genres: ['Soul and R&B', 'Jazz'],
    era: '60s',
    description:
      'A big, chiming clean with a slow tremolo you can bring in and out. The spring tail is built in.',
    inspiration:
      'Clean, tremolo-washed guitar from 1960s soul and R&B recordings, sitting low and warm behind a singer.',
    performance:
      'Warm is the plain amp. Tremble adds a slow tremolo for ballads. Chop is brighter and driven a little harder for rhythm, and Solo lifts the level for a single line.',
    voices: [voice('Combo', nam('twin-65'))],
    after: [motion(MOTION.tremolo, 3.6, 50, 0), verb(BLOOM.spring, 1.8, 16)],
    scenes: sends(
      1.2,
      ['Warm', 0.4],
      ['Tremble', 0.4, { motion: { mix: 100 } }],
      ['Chop', 0.7],
      ['Solo', 1, undefined, LEAD],
    ),
  }),
  plainRig({
    id: 'CL-07',
    name: 'Wire And Wood',
    genres: ['Country', 'Funk'],
    era: '70s',
    tier: 'full',
    description:
      'A bright, compressed clean with a quick snap, for chicken-pickin and country-rock rhythm. One chain with a short slapback.',
    inspiration:
      'Snappy, compressed cleans from 1970s country-rock and Nashville sessions, with a short slapback behind them.',
    performance:
      'Pick near the bridge for twang and near the neck for warmth. The compressor does the evening-out, so play hard and soft freely.',
    chain: [
      snapComp(),
      nam('twin-clean'),
      echo(ECHO.bucket, 105, 10, 18),
      verb(BLOOM.spring, 1.4, 12),
    ],
  }),
  sceneRig({
    id: 'CL-08',
    name: 'Spring Tide',
    genres: ['Surf', 'Country'],
    era: '60s',
    description:
      'A bright clean with a deep spring reverb and a fast tremolo, from a gentle ripple to a full wave. Everything stays loaded between scenes.',
    inspiration:
      'Wet, bright, tremolo-driven guitar from early-1960s surf instrumentals, with a long spring tail.',
    performance:
      'Ripple is a splashy clean with a little spring. Wave adds a fast tremolo. Crash pushes the spring up for glissando runs, and Calm dries it for quieter parts.',
    voices: [voice('Combo', nam('twin-clean'))],
    after: [motion(MOTION.tremolo, 6.5, 55, 0), verb(BLOOM.spring, 2.2, 14)],
    scenes: sends(
      1.1,
      ['Ripple', 0.55],
      ['Wave', 0.55, { motion: { mix: 100 } }],
      ['Crash', 0.7, { verb: { mix: 34 }, motion: { mix: 100 } }, LEAD],
      ['Calm', 0.4, { verb: { mix: 8 } }],
    ),
  }),
  plainRig({
    id: 'CL-09',
    name: 'Stax Floor',
    genres: ['Soul and R&B'],
    era: '60s',
    tier: 'full',
    description:
      'A sweet boutique combo set at the edge of breakup with a slow tremolo, for soul rhythm and short fills.',
    inspiration:
      'Sweet, slightly breaking small-combo guitar from 1960s Memphis and Detroit soul sessions.',
    performance:
      'Play short, tight chords near the bridge. A harder pick brings the grit up, so the whole range is under your right hand.',
    chain: [
      nam('tone-king'),
      motion(MOTION.tremolo, 3.2, 40, 100),
      verb(BLOOM.spring, 1.4, 10),
    ],
  }),
  sceneRig({
    id: 'CL-10',
    name: 'Sunday Hymn',
    genres: ['Worship', 'Ambient'],
    era: 'Modern',
    description:
      'A clear, singing clean with a large hall, a dotted echo and a shimmer tail you can bring up for swells. Built for modern worship sets.',
    inspiration:
      'Open, delay-washed cleans from modern worship and arena-ambient records, with a high shimmer behind slow chords.',
    performance:
      'Verse is a dry, close clean with a short hall. Pulse adds a dotted-eighth echo for rhythm. Swell opens the hall and shimmer for held chords, and Lift adds the level lift for the climax.',
    voices: [voice('Clean', nam('matchless-clean'))],
    after: [
      echo(ECHO.digital, 420, 32, 0, { division: 7 }),
      verb(BLOOM.hall, 2.4, 16),
    ],
    scenes: sends(
      1.25,
      ['Verse', 0.45, { echo: { mix: 0 }, verb: { mix: 10 } }],
      ['Pulse', 0.5, { echo: { mix: 30 } }],
      [
        'Swell',
        0.45,
        { echo: { mix: 24 }, verb: { mode: BLOOM.shimmer, mix: 34 } },
      ],
      ['Lift', 0.8, { echo: { mix: 28 }, verb: { mix: 22 } }, LEAD],
    ),
  }),
  sceneRig({
    id: 'CL-11',
    name: 'Brass Lamp',
    genres: ['Indie', 'Pop'],
    era: '90s',
    description:
      'A woody class-A clean and the same amp pushed into crunch, blended by scene. Both captures stay loaded, so a scene change never reloads one.',
    inspiration:
      'Chimey, woody guitar from 1990s alternative and indie records that goes from clean to crunch with the pick.',
    performance:
      'Clean is the first capture alone. Bloom blends in the driven amp for thick chords. Crunch is the driven amp alone, and Solo adds the level lift for lead lines.',
    voices: [
      voice('Clean', nam('matchless-clean')),
      voice('Pushed', nam('matchless-drive')),
    ],
    after: [echo(ECHO.tape, 380, 26, 0), verb(BLOOM.room, 1.2, 12)],
    scenes: blends(
      ['Clean', [1, 0], 1.25],
      ['Bloom', [0.7, 0.55], 1.1],
      ['Crunch', [0, 1], 1],
      ['Solo', [0, 1], 1.12, { echo: { mix: 22 } }],
    ),
  }),
  sceneRig({
    id: 'CL-12',
    name: 'Sixteenth Chop',
    genres: ['Funk', 'Pop'],
    era: 'Modern',
    showBand: true,
    description:
      'A big, clean tube combo with a light compressor, a wah that moves with your strumming around the heel, the middle or the toe and a short digital delay. For modern funk-pop rhythm and licks. The documented funk rig is a clean tube combo with a wah and a delay and very little compression, so the compressor only evens the peaks.',
    inspiration:
      'Tight, dry funk-pop guitar from modern horn-band records, with muted sixteenths and quick wah answers.',
    performance:
      'Pocket is the dry clean for muted rhythm. Heel, Mid and Toe set where the wah starts for answers and fills, and each stroke opens it from there. Turn Depth down to 0 to hold a spot like a parked pedal.',
    before: [softComp(-32)],
    voices: [voice('Clean', nam('twin-clean'))],
    after: [
      wah(30, 45, 75, 0, wahFunk(45)),
      echo(ECHO.digital, 330, 18, 0),
      earlyRoom(12, 10),
    ],
    scenes: sends(
      1.2,
      ['Pocket', 0.6],
      ['Heel', 0.6, { wah: { mix: 100, position: 10 } }],
      ['Mid', 0.6, { wah: { mix: 100, position: 30 } }],
      ['Toe', 0.7, { wah: { mix: 100, position: 50 }, echo: { mix: 14 } }, 0.9],
    ),
  }),
  sceneRig({
    id: 'CL-13',
    name: 'Glass House',
    genres: ['Indie', 'Clean'],
    era: '2000s',
    description:
      'A four-by-ten American combo that barks when you dig in, with a tremolo that fades in.',
    inspiration:
      'Jangly, tremolo-washed guitar from 2000s indie records, where the amp breaks up a little on every strum.',
    performance:
      'Jangle is the open amp. Shiver adds tremolo. Dig pushes the amp into breakup for choruses, and Echo adds a dotted repeat for quiet parts.',
    voices: [voice('Combo', nam('super-reverb-65'))],
    after: [
      motion(MOTION.tremolo, 4.8, 45, 0),
      echo(ECHO.tape, 380, 30, 0),
      verb(BLOOM.plate, 1.4, 12),
    ],
    scenes: sends(
      1.2,
      ['Jangle', 0.5],
      ['Shiver', 0.5, { motion: { mix: 100 } }],
      ['Dig', 0.9, undefined, LEAD],
      ['Echo', 0.5, { echo: { mix: 28 } }],
    ),
  }),
  plainRig({
    id: 'CL-14',
    name: 'Rocksteady',
    genres: ['Reggae and dub', 'Soul and R&B'],
    era: '70s',
    tier: 'full',
    description:
      'A warm, short clean for off-beat skanks, with a spring splash and a single dub repeat. Plain rig.',
    inspiration:
      'Short, dry skank guitar from 1970s roots-reggae and rocksteady records, with a little spring and a dub delay.',
    performance:
      'Chop the off-beats short and let the repeat fill the gaps. Turn the guitar tone down for a darker, rounder skank.',
    chain: [
      snapComp(),
      nam('pro-reverb'),
      echo(ECHO.tape, 360, 36, 16),
      verb(BLOOM.spring, 1.2, 12),
    ],
  }),
  sceneRig({
    id: 'CL-15',
    name: 'Wide Open',
    genres: ['Country', 'Folk'],
    era: '90s',
    description:
      'A boosted small-combo clean with a slapback, from open picking to a thick country lead.',
    inspiration:
      'Open, twangy guitar from 1990s country and folk-rock records, where a boosted small combo covers everything.',
    performance:
      'Twang is the open amp. Slap adds the quick repeat. Drive leans into the boosted breakup for a gritty lead, and Soft is a quiet bed for the verse.',
    voices: [voice('Combo', nam('deluxe-boost'))],
    after: [echo(ECHO.bucket, 110, 10, 0), verb(BLOOM.spring, 1.5, 12)],
    scenes: sends(
      1.2,
      ['Twang', 0.55],
      ['Slap', 0.55, { echo: { mix: 24 } }],
      ['Drive', 1, { echo: { mix: 16 } }, LEAD],
      ['Soft', 0.3],
    ),
  }),
  plainRig({
    id: 'CL-16',
    name: 'Steel Rain',
    genres: ['Country', 'Folk'],
    era: '60s',
    description:
      'A bright, shimmery clean with a slapback and a long spring tail, for bright country picking and pedal-steel-style swells.',
    inspiration:
      'Bright, wet country guitar from 1960s Nashville and Bakersfield sessions, with a slapback and a long spring.',
    performance:
      'Roll the volume knob to swell chords. Keep your picking light; the long spring does the work.',
    chain: [
      softComp(-30),
      nam('twin-65'),
      echo(ECHO.bucket, 118, 14, 20),
      verb(BLOOM.spring, 2.2, 18),
    ],
  }),
  plainRig({
    id: 'CL-17',
    name: 'Boutique Air',
    genres: ['Clean', 'Indie'],
    era: '2000s',
    description:
      'A clear, open boutique clean with long sustain through a separate small-combo cabinet impulse, with a soft plate. Swap the impulse to hear your own.',
    inspiration:
      'Airy, open cleans from 2000s indie and singer-songwriter records that stay clear even when you strum hard.',
    performance:
      'Use it for clean chords and arpeggios. Dig in for a little breakup; the amp stays open until you push hard.',
    chain: [
      nam('steel-clean'),
      level(17.5),
      nam('ir-deluxe'),
      verb(BLOOM.plate, 1.5, 12),
    ],
  }),
  plainRig({
    id: 'CL-18',
    name: 'Nashville Studio',
    genres: ['Country', 'Pop'],
    era: '2000s',
    tier: 'full',
    description:
      'A sweet, polished clean with a soft chorus, for modern country and pop records.',
    inspiration:
      'Polished, wide cleans from 2000s country-pop records, compressed and lightly chorused.',
    performance:
      'Play full chords and double stops. Turn the tone knob up for sparkle on acoustic-style strumming parts.',
    chain: [
      softComp(-24),
      nam('tone-king'),
      motion(MOTION.chorus, 0.4, 30, 28),
      verb(BLOOM.hall, 1.6, 14),
    ],
  }),
];
