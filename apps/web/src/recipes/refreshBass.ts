// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { type FactoryRecipe, level, nam, voice } from '../factoryRecipes.ts';
import {
  blends,
  BLOOM,
  ECHO,
  echo,
  fuzz,
  highCut,
  MOTION,
  motion,
  pitchFx,
  plainRig,
  sceneRig,
  snapComp,
  softComp,
  verb,
  wah,
  wahFunk,
  wahLead,
} from './refreshKit.ts';

/**
 * Refreshed collection: more bass rigs. Every amp head is followed by a
 * separate bass cabinet impulse, so you can swap in your own.
 *
 * @see docs/factory-collection.md
 */
const levelling = softComp(-24);

export const refreshBassRecipes: FactoryRecipe[] = [
  plainRig({
    id: 'BX-01',
    name: 'Soul Round',
    genres: ['Bass', 'Soul and R&B'],
    era: '60s',
    tier: 'full',
    description:
      'A soft, deep, flip-top bass tone with a gentle compressor, for round, warm soul and pop bass. Plain rig.',
    inspiration:
      'Round, deep, flat-wound bass from 1960s soul and pop records, felt more than heard.',
    performance:
      'Play with your thumb over the neck pickup and the tone knob rolled down. Let the amp do the compressing.',
    chain: [levelling, nam('b15')],
  }),
  plainRig({
    id: 'BX-02',
    name: 'Rock Foundation',
    genres: ['Bass', 'Classic rock'],
    era: '70s',
    tier: 'full',
    description:
      'A warm, round tube bass tone with real depth, for pick or fingers in classic rock. Plain rig.',
    inspiration:
      'Warm, deep tube bass from 1970s rock records, locked to the kick drum.',
    performance:
      'Play with a pick for attack or fingers for weight. Nothing here changes by scene, so set the volume once.',
    chain: [nam('svt-classic'), level(17), highCut(7500)],
  }),
  sceneRig({
    id: 'BX-03',
    name: 'Pick And Grit',
    genres: ['Bass', 'Hard rock'],
    era: '70s',
    description:
      'The same tube bass head at three settings, each through a separate bass cabinet impulse: clean, pushed and fully dirty. Three captures stay loaded between scenes.',
    inspiration:
      'Pick-played, overdriven bass from 1970s hard rock and early heavy metal, growling through a loud tube head.',
    performance:
      'Clean is the round head. Pushed adds warm overdrive for riffs. Dirty is full growl for solos and heavy parts, and Grit is a blend of pushed and dirty for the loudest sections.',
    before: [levelling],
    voices: [
      voice('Clean', nam('svt-clean'), nam('ir-ampeg-810')),
      voice('Pushed', nam('svt-pushed'), nam('ir-ampeg-810')),
      voice('Dirty', nam('svt-dirty'), nam('ir-ampeg-810')),
    ],
    scenes: blends(
      ['Clean', [1, 0, 0], 1.2],
      ['Pushed', [0, 1, 0], 1.15],
      ['Dirty', [0, 0, 1], 1.1],
      ['Grit', [0, 0.6, 0.6], 1.1],
    ),
  }),
  sceneRig({
    id: 'BX-04',
    name: 'Clank And Chorus',
    genres: ['Bass', 'Progressive'],
    era: '70s',
    description:
      'A bright, aluminium-cone clank for fast, articulate bass, with a chorus and a fuzz you can bring in by scene. For progressive and rock bass.',
    inspiration:
      'Bright, clanking, articulate bass from 1970s progressive rock, cutting through a busy band.',
    performance:
      'Clank is the plain, bright amp. Wide adds a slow chorus. Fuzz adds the Oxidal Fuzz for a snarling riff, and Lead lifts the level for a bass solo.',
    before: [fuzz(40, 55, 0, -3)],
    voices: [voice('Amp', nam('hartke-clank'))],
    after: [motion(MOTION.chorus, 0.5, 30, 0)],
    scenes: blends(
      ['Clank', [0.8], 1.3],
      ['Wide', [0.8], 1.3, { motion: { mix: 40 } }],
      ['Fuzz', [0.9], 1.2, { fuzz: { mix: 70 } }],
      ['Lead', [1], 1.12, { motion: { mix: 25 } }],
    ),
  }),
  sceneRig({
    id: 'BX-05',
    name: 'Slap Machine',
    genres: ['Bass', 'Funk'],
    era: '70s',
    showBand: true,
    description:
      'A flat, even bass head and a bright one through the same bass cabinet impulse, with a tight compressor and an Oxidal Wah set as an envelope-style quack. For slap and funk.',
    inspiration:
      'Slapped, popped and quacking funk bass from the 1970s and 1980s, tight and bright with a lot of snap.',
    performance:
      'Thumb is the flat, even head for thumbed lines. Pop is the bright head for slapped notes. Quack opens the wah on every note with some of the plain bass underneath, and Chorus adds a slow chorus for the sustained notes.',
    before: [snapComp(), wah(8, 45, 70, 0, wahFunk(60))],
    voices: [
      voice('Thumb', nam('eden-flat'), nam('ir-ampeg-810')),
      voice('Pop', nam('eden-bright'), nam('ir-ampeg-810')),
    ],
    after: [motion(MOTION.chorus, 0.4, 30, 0)],
    scenes: blends(
      ['Thumb', [1, 0], 1.2],
      ['Pop', [0, 1], 1.15],
      ['Quack', [0, 1], 1.15, { wah: { mix: 75 } }],
      ['Chorus', [1, 0], 1.2, { motion: { mix: 45 } }],
    ),
  }),
  sceneRig({
    id: 'BX-06',
    name: 'Modern Growl',
    genres: ['Bass', 'Modern metal'],
    era: '2000s',
    description:
      'A clean bass head, a modern bass distortion and a modern bass fuzz, one per scene. For modern rock and metal bass that needs to growl.',
    inspiration:
      'Growling, tight, scooped modern rock and metal bass of the 2000s, with a clean option for the quiet parts.',
    performance:
      'Clean is the flat, even head. Growl is the tight bass distortion. Fuzz is the thick, snarling fuzz, and Lead is the distortion with the level lift for a bass lead.',
    before: [levelling],
    voices: [
      voice('Clean', nam('eden-flat'), nam('ir-bassman-2x15')),
      voice('Growl', nam('dg-alpha')),
      voice('Fuzz', nam('dg-omega')),
    ],
    scenes: blends(
      ['Clean', [1, 0, 0], 1.2],
      ['Growl', [0, 1, 0], 1.15],
      ['Fuzz', [0, 0, 1], 1.1],
      ['Lead', [0, 0.7, 0.4], 1.2],
    ),
  }),
  sceneRig({
    id: 'BX-07',
    name: 'Dub Cellar',
    genres: ['Bass', 'Reggae and dub'],
    era: '70s',
    description:
      'A fat, warm, dark bass with a long dub echo, a darker low-pass scene and a second path an octave down for the deepest drops.',
    inspiration:
      'Deep, round, spacious dub and reggae bass of the 1970s, with a long tape echo and an octave below on the drops.',
    performance:
      'Roots is the fat, dark bass. Dub adds a long echo and a lower top end. Drop blends in a second path an octave down for sub-heavy drops, and Echo drop adds both for the biggest moments.',
    voices: [
      voice('Roots', nam('portaflex')),
      voice('Sub', nam('portaflex'), pitchFx(-12, 1)),
    ],
    after: [
      highCut(4000),
      echo(ECHO.tape, 460, 46, 0),
      verb(BLOOM.spring, 1.4, 8),
    ],
    scenes: blends(
      ['Roots', [0.9, 0], 1.3],
      ['Dub', [0.9, 0], 1.3, { echo: { mix: 34 } }],
      ['Drop', [0.9, 0.5], 1.15],
      ['Echo drop', [0.9, 0.5], 1.15, { echo: { mix: 40 } }],
    ),
  }),
  plainRig({
    id: 'BX-08',
    name: 'Rattle And Roll',
    genres: ['Bass', 'Punk'],
    era: '70s',
    description:
      'A tube bass head pushed into a warm, thick overdrive, with a little Oxidal Fuzz in front and a separate eight-by-ten cabinet impulse. For fast, grinding punk and rock bass. Plain rig.',
    inspiration:
      'Fast, grinding, overdriven pick bass from 1970s punk and hard rock records.',
    performance:
      'Play fast eighth notes with a pick near the bridge. The fuzz is subtle; it adds grit to the edge of the notes.',
    chain: [fuzz(35, 55, 45, -3), nam('svt-pushed'), nam('ir-ampeg-810')],
  }),
  sceneRig({
    id: 'BX-09',
    name: 'Talking Bass',
    genres: ['Bass', 'Thrash'],
    era: '80s',
    description:
      'A clean tube bass and an overdriven metal bass, with an Oxidal Wah in front for wah-drenched bass solos. For thrash and heavy metal bass.',
    inspiration:
      'Wah-driven, distorted bass solos and heavy, picked riffs from 1980s thrash metal.',
    performance:
      'Clean is the round tube head. Dirt is the overdriven metal bass for riffs. Wah opens with your picking on the dirty path, and Solo moves the same sweep higher so it cuts through.',
    before: [wah(12, 45, 75, 0, wahLead(60))],
    voices: [
      voice('Clean', nam('svt-clean'), nam('ir-ampeg-810')),
      voice('Dirt', nam('mesa-bass-drive')),
    ],
    scenes: blends(
      ['Clean', [1, 0], 1.2],
      ['Dirt', [0, 1], 1.1],
      ['Wah', [0, 1], 0.95, { wah: { mix: 100 } }],
      ['Solo', [0, 1], 1, { wah: { mix: 100, position: 35, depth: 50 } }],
    ),
  }),
  plainRig({
    id: 'BX-10',
    name: 'Studio Direct',
    genres: ['Bass', 'Pop'],
    era: '80s',
    tier: 'full',
    description:
      'A clean, tight, full bass channel with a gentle compressor, for modern pop and studio bass. Plain rig.',
    inspiration:
      'Clean, tight, direct-sounding bass from 1980s pop and studio records.',
    performance:
      'Play with fingers or pick. Compression is built in, so soft and hard notes stay even.',
    chain: [levelling, nam('mesa-bass-clean')],
  }),
  plainRig({
    id: 'BX-11',
    name: 'Fretless Portrait',
    genres: ['Bass', 'Jazz'],
    era: '70s',
    description:
      'A round, even tube head through a separate two-by-fifteen bass cabinet impulse, with a slow chorus. For melodic, singing jazz-fusion bass. Plain rig.',
    inspiration:
      'Singing, melodic fretless and fusion bass of the 1970s, with a slow chorus and a round low end.',
    performance:
      'Play melodic lines high up the neck with the tone control about halfway. The chorus is gentle and does not change by scene.',
    chain: [
      nam('svt-3'),
      level(20.5),
      nam('ir-bassman-2x15'),
      motion(MOTION.chorus, 0.35, 28, 30),
    ],
  }),
  sceneRig({
    id: 'BX-12',
    name: 'Stage Bass',
    genres: ['Bass', 'Pop', 'Classic rock'],
    era: 'Modern',
    showBand: true,
    description:
      'A six-scene bass rig for a whole evening: a warm tube bass, a pushed pick sound, a modern growl, a slap-friendly clean and a sub-heavy drop. Three captures cover them.',
    inspiration:
      'A working band bass rig that goes from warm and round to pick-driven grit to modern growl in one evening.',
    performance:
      'Warm is the round tube bass. Pick is the pushed head for rock. Growl is the modern distortion. Slap tightens the top and adds a compressor, and Sub adds a path an octave down for drops.',
    before: [snapComp()],
    voices: [
      voice('Warm', nam('svt-classic')),
      voice('Pick', nam('svt-pushed'), nam('ir-ampeg-810')),
      voice('Growl', nam('dg-alpha')),
    ],
    after: [motion(MOTION.chorus, 0.4, 28, 0)],
    scenes: blends(
      ['Warm', [1, 0, 0], 1.2],
      ['Pick', [0, 1, 0], 1.15],
      ['Growl', [0, 0, 1], 1.1],
      ['Slap', [0.8, 0.4, 0], 1.15],
      ['Chorus', [1, 0, 0], 1.2, { motion: { mix: 40 } }],
      ['Sub', [0.6, 0, 0.7], 1.1],
    ),
  }),
  sceneRig({
    id: 'BX-13',
    name: 'Bass Amp Lab',
    genres: ['Bass', 'Experimental'],
    era: 'Modern',
    techniques: ['Lab'],
    categories: ['Lab', 'Scenes'],
    description:
      'Four different bass amp heads through the same bass cabinet impulse, one per scene: smooth, punchy, tight and flat. Because the cabinet is the same, you hear only the amp.',
    inspiration:
      'A comparison bench for bass amp heads: smooth and round, loud and punchy, tight and modern, and flat and clear.',
    performance:
      'Each scene is a different head into the same bass cabinet impulse. Replace the impulse with one of your own to hear each head through it, then copy the one you like.',
    voices: [
      voice('Smooth', nam('svt-3'), nam('ir-ampeg-810')),
      voice('Punchy', nam('v4b'), nam('ir-ampeg-810')),
      voice('Tight', nam('svt-4-pro'), nam('ir-ampeg-810')),
      voice('Flat', nam('eden-bright'), nam('ir-ampeg-810')),
    ],
    scenes: blends(
      ['Smooth', [1, 0, 0, 0], 1.2],
      ['Punchy', [0, 1, 0, 0], 1.2],
      ['Tight', [0, 0, 1, 0], 1.2],
      ['Flat', [0, 0, 0, 1], 1.2],
    ),
  }),
];
