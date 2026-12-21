// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { type FactoryRecipe, level, nam } from '../factoryRecipes.ts';
import { BLOOM, ECHO, echo, plainRig, verb } from './refreshKit.ts';

/**
 * Six very simple rigs with the cabinet as the last block: an amp capture, at
 * most a reverb or an echo, then the cabinet impulse. Only Oxidal's own
 * effects are used, so the only things to get are the amp and the cabinet.
 * Turn the last block off to play through a real cabinet. The Pi and the Jogg
 * have no effects loop, so the amp has to be a block in the rig and the
 * cabinet the last one.
 *
 * @see docs/factory-collection.md
 */
export const refreshSimpleRecipes: FactoryRecipe[] = [
  plainRig({
    id: 'SM-01',
    name: 'Simple Clean',
    genres: ['Clean', 'Pop'],
    era: 'Modern',
    description:
      'A big, open clean amp, a small room and a cabinet impulse as the last block. Nothing else: turn the last block off to play through a real cabinet. Plain rig.',
    inspiration:
      'A plain, open clean amp for chords, arpeggios and pedals of your own, with only a small room added.',
    performance:
      'Play it as it is. Use the guitar volume and pick attack for dynamics. The cabinet is the last block: turn it off for a real one.',
    chain: [
      nam('twin-wash'),
      level(19.5),
      verb(BLOOM.room, 1.1, 8),
      nam('ir-twin'),
    ],
  }),
  plainRig({
    id: 'SM-02',
    name: 'Simple Crunch',
    genres: ['Classic rock', 'Blues'],
    era: '70s',
    description:
      'A fat, thick early-stack crunch with a small room and a cabinet impulse as the last block. A plain, honest rock-and-blues rhythm sound. Plain rig.',
    inspiration:
      'Classic early-stack rock and blues rhythm: a loose, bouncy low end that cleans up when you roll the guitar volume back.',
    performance:
      'Play chords and riffs. Roll the guitar volume back for clean and push it for crunch. The cabinet is the last block: turn it off for a real one.',
    chain: [nam('jtm45-fat'), verb(BLOOM.room, 1, 6), nam('ir-greenback')],
  }),
  plainRig({
    id: 'SM-03',
    name: 'Simple Lead',
    genres: ['Hard rock', 'Progressive'],
    era: '80s',
    description:
      'A dense, cutting high-gain stack with a digital echo, a small room and a cabinet impulse as the last block. A plain sustaining lead sound. Plain rig.',
    inspiration:
      'A singing 1980s hard-rock lead through a dense, tight stack with a short echo behind it.',
    performance:
      'Play single-note lines and bends; the echo is short and fixed. The cabinet is the last block: turn it off for a real one.',
    chain: [
      nam('slo-ltd'),
      level(15),
      echo(ECHO.digital, 360, 20, 14),
      verb(BLOOM.room, 1.1, 8),
      nam('ir-jcm900'),
    ],
  }),
  plainRig({
    id: 'SM-04',
    name: 'Simple Heavy',
    genres: ['Modern metal', 'Thrash'],
    era: 'Modern',
    description:
      'A tight, articulate high-gain head with a cabinet impulse as the last block. Nothing else: a plain, controlled low end for fast palm-muted riffs. Plain rig.',
    inspiration:
      'Modern metal rhythm: a tight high-gain head with a very controlled low end and nothing added.',
    performance:
      'Play palm-muted riffs and fast chords. The cabinet is the last block: turn it off for a real one.',
    chain: [nam('6505-tight'), nam('ir-mesa-st')],
  }),
  plainRig({
    id: 'SM-05',
    name: 'Simple Bass',
    genres: ['Bass', 'Classic rock'],
    era: '70s',
    description:
      'A round tube bass head and a bass cabinet impulse as the last block. Nothing else: a plain, full low end that plays well with a drummer. Plain rig.',
    inspiration:
      'A plain, full-bodied tube bass sound for rock, soul and pop, with nothing added.',
    performance:
      'Play fingers or pick. The low end is big, so keep the bass volume moderate. The cabinet is the last block: turn it off for a real one.',
    chain: [nam('svt-head'), nam('ir-bassman-2x15')],
  }),
  plainRig({
    id: 'SM-06',
    name: 'Simple Ambient',
    genres: ['Ambient', 'Post-rock'],
    era: 'Modern',
    description:
      'A chiming class-A clean amp with its cabinet, a long echo and a hall. A plain pad-and-swell rig. Plain rig.',
    inspiration:
      'Ambient and post-rock guitar: a chiming clean amp with a long echo and a hall behind it.',
    performance:
      'Play slow chords and swells with the volume knob. The echo and hall are fixed.',
    chain: [
      nam('ac30-pad'),
      echo(ECHO.tape, 520, 38, 24),
      verb(BLOOM.hall, 3, 20),
    ],
  }),
];
