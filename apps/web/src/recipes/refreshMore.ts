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
  earlyRoom,
  ECHO,
  echo,
  fuzz,
  highCut,
  holdFx,
  LEAD,
  lowCut,
  lowCutScene,
  MOTION,
  motion,
  plainRig,
  sceneRig,
  sends,
  softComp,
  swellFx,
  verb,
} from './refreshKit.ts';

/**
 * Refreshed collection: surf and rockabilly, reggae, black metal and doom,
 * shoegaze, worship and plain 1960s rigs. These fill the styles the other
 * families leave thin.
 *
 * @see docs/factory-collection.md
 */
export const refreshMoreRecipes: FactoryRecipe[] = [
  plainRig({
    id: 'CL-19',
    name: 'Tiki Lounge',
    genres: ['Surf', 'Clean'],
    era: '60s',
    tier: 'full',
    description:
      'A bright, bell-like clean with a fast tremolo and a splashy spring, for lounge and surf instrumentals. Plain rig.',
    inspiration:
      'Splashy, tremolo-washed instrumental guitar from the early 1960s surf and lounge scenes.',
    performance:
      'Play single-note melodies with the guitar tone up. The tremolo is fixed, so pick on the beat of it.',
    chain: [
      nam('blackface-clean'),
      motion(MOTION.tremolo, 6, 50, 100),
      verb(BLOOM.spring, 2.2, 20),
    ],
  }),
  sceneRig({
    id: 'CL-20',
    name: 'Tailgate Twang',
    genres: ['Surf', 'Country'],
    era: '60s',
    description:
      'A raw small tweed-style combo with a slapback, from rockabilly strumming to a snarling lead. The slapback and spring come in by scene.',
    inspiration:
      'Raw, slapback-drenched guitar from 1950s and 1960s rockabilly and early rock and roll records.',
    performance:
      'Strum is the small combo with a light slapback. Slap makes the repeat louder for single-note licks. Snarl pushes the amp for a lead, and Surf adds a deep spring and tremolo.',
    voices: [voice('Combo', nam('tweed-crunch'))],
    after: [
      echo(ECHO.bucket, 115, 12, 0),
      motion(MOTION.tremolo, 5.5, 50, 0),
      verb(BLOOM.spring, 1.8, 12),
    ],
    scenes: sends(
      1.2,
      ['Strum', 0.6, { echo: { mix: 14 } }],
      ['Slap', 0.6, { echo: { mix: 30 } }],
      ['Snarl', 1, { echo: { mix: 22 } }, LEAD],
      ['Surf', 0.6, { motion: { mix: 100 }, verb: { mix: 26 } }],
    ),
  }),
  sceneRig({
    id: 'CL-21',
    name: 'Island Skank',
    genres: ['Reggae and dub', 'Soul and R&B'],
    era: '70s',
    description:
      'A short, clean skank sound with a dub echo and a spring tail you push by scene, from a dry skank to a long echo that rings out.',
    inspiration:
      'Short, dry off-beat guitar from 1970s reggae records, with a deep dub echo behind the band.',
    performance:
      'Skank is the dry, short chord. Echo adds a long, repeating tail. Dub pushes the echo and the spring for a drop-out, and Lead lifts the level for a melodic line.',
    voices: [voice('Combo', nam('super-reverb-77'))],
    after: [echo(ECHO.tape, 450, 42, 0), verb(BLOOM.spring, 1.4, 10)],
    scenes: sends(
      1.2,
      ['Skank', 0.55],
      ['Echo', 0.55, { echo: { mix: 28 } }],
      ['Dub', 0.55, { echo: { mix: 44, feedback: 55 }, verb: { mix: 22 } }],
      ['Lead', 0.9, { echo: { mix: 20 } }, LEAD],
    ),
  }),
  plainRig({
    id: 'MT-21',
    name: 'Northern Winter',
    genres: ['Black metal', 'Death metal'],
    era: '90s',
    description:
      'A thin, bright, cold high-gain head through a separate impulse with the low end cut and a long, icy hall. Plain rig for tremolo-picked black metal.',
    inspiration:
      'Thin, buzzing, treble-heavy black metal from 1990s Norway: fast tremolo picking, no bass and a cold, wide hall.',
    performance:
      'Pick fast with your wrist loose. The low cut is fixed; keep the guitar volume all the way up.',
    chain: [
      lowCut(240),
      nam('engl-ironball'),
      nam('ir-engl-v30'),
      highCut(9500),
      verb(BLOOM.hall, 3.2, 14),
    ],
  }),
  sceneRig({
    id: 'MT-22',
    name: 'Grim Cathedral',
    genres: ['Black metal', 'Doom and sludge'],
    era: '90s',
    description:
      'A huge, subsonic head through a dark impulse for slow, crushing black and doom riffs, with a clean, dark section and a long hall.',
    inspiration:
      'Slow, atmospheric black and doom metal of the 1990s: huge, dark chords and a cold, clean interlude.',
    performance:
      'Dirge is the huge, slow chord. Crush adds the drive for faster riffs. Hall opens a long, dark reverb for held chords, and Clean is a quiet, dark interlude.',
    before: [lowCutScene(50)],
    voices: [
      voice('Head', nam('uberschall'), nam('ir-brutal')),
      voice('Clean', nam('ac30-chime')),
    ],
    after: [verb(BLOOM.hall, 2.8, 10)],
    scenes: blends(
      ['Dirge', [0.8, 0], 1.3],
      ['Crush', [1, 0], 1.1, { cut: { freq: 125 } }],
      ['Hall', [0.8, 0], 1.3, { verb: { mix: 34, decay: 5 } }],
      ['Clean', [0, 0.6], 1.4, { verb: { mix: 22 } }],
    ),
  }),
  plainRig({
    id: 'MT-23',
    name: 'Slow Tide',
    genres: ['Doom and sludge'],
    era: '70s',
    description:
      'A dark, low-gain doom crunch box into a thick head and a separate impulse, for slow, heavy, fuzzy riffs. Plain rig.',
    inspiration:
      'Slow, dark, heavy riffs from early-1970s doom and heavy blues, with a thick, fuzzy low end.',
    performance:
      'Play slow riffs and let them ring. Roll the guitar volume back for a cleaner, darker tone.',
    tier: 'full',
    chain: [
      nam('doom-darkstone'),
      nam('orange-rockerverb'),
      nam('ir-orange-v30'),
    ],
  }),
  sceneRig({
    id: 'SG-01',
    name: 'Wall Of Haze',
    genres: ['Shoegaze', 'Indie'],
    era: '90s',
    description:
      'A chiming combo with an Oxidal Fuzz, a slow vibrato and a huge shimmer tail, from a gentle haze to a wall of noise.',
    inspiration:
      'Washed, fuzzy, shimmering guitar from early-1990s shoegaze records, where the guitars blend into one wide wall.',
    performance:
      'Shimmer is the plain amp with a long shimmer tail. Haze adds the Fuzz. Wall turns the Fuzz and the tail up together, and Glide adds a slow vibrato for pitch-bent chords.',
    before: [fuzz(60, 45, 0, -3)],
    voices: [voice('Combo', nam('ac30-chime'))],
    after: [
      motion(MOTION.vibrato, 1.2, 28, 0),
      echo(ECHO.tape, 430, 40, 20),
      verb(BLOOM.shimmer, 3, 26),
    ],
    scenes: sends(
      1.2,
      ['Shimmer', 0.6],
      ['Haze', 0.6, { fuzz: { mix: 60 } }],
      ['Wall', 0.8, { fuzz: { mix: 95 }, verb: { mix: 40 } }, LEAD],
      ['Glide', 0.6, { motion: { mix: 100 } }],
    ),
  }),
  plainRig({
    id: 'SG-02',
    name: 'Dream Glide',
    genres: ['Shoegaze', 'Ambient'],
    era: '90s',
    tier: 'full',
    description:
      'A glassy boutique clean with a slow chorus, a tape echo and a shimmer tail, for dreamy, gliding chords. Plain rig.',
    inspiration:
      'Gliding, chorused, dream-pop guitar from the late 1980s and early 1990s, with a long, soft shimmer.',
    performance:
      'Play slow, open chords and let them ring. Light picking keeps the shimmer clear.',
    chain: [
      nam('two-rock-clean'),
      motion(MOTION.chorus, 0.35, 45, 40),
      echo(ECHO.tape, 420, 38, 22),
      verb(BLOOM.shimmer, 2.6, 24),
    ],
  }),
  sceneRig({
    id: 'SG-03',
    name: 'Spitting Cloud',
    genres: ['Shoegaze', 'Experimental'],
    era: '2000s',
    description:
      'A clean combo and a gated, spitting fuzz box into a thick British combo, with a Hold you can freeze under a melody.',
    inspiration:
      'Noisy, unstable fuzz washed in reverb from 2000s shoegaze and noise-pop records, with a frozen chord under the tune.',
    performance:
      'Clean is the plain combo. Spit is the gated fuzz into the thick combo. Cloud adds a long hall to the fuzz, and Freeze holds the chord you are playing so you can play over it.',
    voices: [
      voice('Clean', nam('two-rock-clean')),
      voice('Spit', nam('fuzz-factory'), nam('orange-combo')),
    ],
    after: [holdFx(-9), verb(BLOOM.hall, 2.8, 12)],
    scenes: blends(
      ['Clean', [1, 0], 1.3],
      ['Spit', [0, 0.8], 1.15],
      ['Cloud', [0, 0.8], 1.15, { verb: { mix: 34, decay: 4 } }],
      ['Freeze', [1, 0], 1.3, { hold: { hold: 1 }, verb: { mix: 22 } }],
    ),
  }),
  sceneRig({
    id: 'WS-01',
    name: 'Open Heavens',
    genres: ['Worship', 'Clean'],
    era: 'Modern',
    description:
      'A bell-like clean with a dotted echo, a swelling pad and a big hall, for modern worship. The Swell makes each note fade in like a volume pedal.',
    inspiration:
      'Open, delay-washed guitar from modern worship music: slow swells, a dotted-eighth echo and a big hall.',
    performance:
      'Rhythm is the clean with a short room. Dotted adds the echo. Pad turns on the Swell for slow, fading-in chords, and Lift adds the level lift and the hall for the big moment.',
    voices: [voice('Clean', nam('blackface-clean'))],
    after: [
      swellFx(900, 0),
      echo(ECHO.digital, 420, 32, 0, { division: 7 }),
      verb(BLOOM.hall, 2.4, 16),
    ],
    scenes: sends(
      1.25,
      ['Rhythm', 0.5, { verb: { mix: 10 } }],
      ['Dotted', 0.5, { echo: { mix: 30 } }],
      ['Pad', 0.45, { swell: { mix: 100 }, echo: { mix: 20 } }],
      ['Lift', 0.8, { echo: { mix: 26 }, verb: { mix: 26 } }, LEAD],
    ),
  }),
  plainRig({
    id: 'WS-02',
    name: 'Quiet Room',
    genres: ['Worship', 'Ambient'],
    era: 'Modern',
    description:
      'A soft, bright clean with a gentle swell and a long hall, for quiet, prayerful playing. Plain rig.',
    inspiration:
      'Soft, spacious guitar from quiet worship and ambient music: each note fades in under a long hall.',
    performance:
      'Play slow, sustained notes and chords. The swell fades each note in, so pick lightly and let the hall carry it.',
    chain: [
      nam('studio-clean'),
      level(17.5),
      swellFx(1100, 100),
      verb(BLOOM.hall, 3, 22),
    ],
  }),
  plainRig({
    id: 'PL-01',
    name: 'Studio Two Chime',
    genres: ['Pop', 'Classic rock'],
    era: '60s',
    tier: 'full',
    description:
      'A warm, chiming class-A combo with a touch of compression and a small room, for 1960s British pop and beat rhythm. Plain rig.',
    inspiration:
      'Warm, chiming, lightly compressed guitar from 1960s British pop records, bright without being harsh.',
    performance:
      'Strum open chords and play jangly arpeggios. Push the guitar volume for a little breakup on the chorus.',
    chain: [softComp(-28), nam('ac30-warm'), earlyRoom(16, 12)],
  }),
  plainRig({
    id: 'PL-02',
    name: 'Garage Sixty-Six',
    genres: ['Punk', 'Classic rock'],
    era: '60s',
    description:
      'An Oxidal Fuzz into a big, loud early head, for raw, fuzzy 1960s garage riffs. Plain rig.',
    inspiration:
      'Raw, fuzzy, snarling garage-rock guitar from the mid-1960s, played through a loud early amp.',
    performance:
      'Play simple, loud riffs and open chords. The fuzz is fixed; roll the guitar volume back to clean it up.',
    chain: [fuzz(70, 55, 85, -3), nam('ac50-mk1')],
  }),
  plainRig({
    id: 'PL-03',
    name: 'Motor City Clean',
    genres: ['Soul and R&B', 'Blues'],
    era: '60s',
    tier: 'full',
    description:
      'A big, sparkling clean with a deep spring, for 1960s soul and R&B rhythm that needs headroom. Plain rig.',
    inspiration:
      'Big, clean, spring-washed rhythm guitar from 1960s soul and rhythm-and-blues records.',
    performance:
      'Play short, tight chords and double stops. The amp has a lot of headroom, so dig in without worrying about breakup.',
    chain: [nam('blackface-clean'), verb(BLOOM.spring, 1.8, 14)],
  }),
  plainRig({
    id: 'PL-04',
    name: 'Pocket Overdrive',
    genres: ['Blues', 'Classic rock'],
    era: '70s',
    tier: 'full',
    description:
      'A small overdrive plugin in front of an open four-by-ten clean, with a short room. A simple, honest pedal-into-amp blues and rock rhythm. Plain rig.',
    inspiration:
      'Pedal-into-amp blues and rock rhythm: the amp stays clean and the little overdrive supplies the grit.',
    performance:
      'Play open chords and simple lead lines. Roll the guitar volume back to clean it up; the overdrive level is fixed, so play harder for more grit.',
    chain: [
      fx('LittleFly', { VOLUME: 0.55 }),
      nam('super-reverb-77'),
      earlyRoom(14, 10),
    ],
  }),
];
