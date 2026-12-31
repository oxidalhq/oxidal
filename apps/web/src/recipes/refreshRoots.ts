// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { type FactoryRecipe, fx, nam, voice } from '../factoryRecipes.ts';
import {
  blends,
  BLOOM,
  ECHO,
  echo,
  fuzz,
  pitchFx,
  sceneRig,
  snapComp,
  verb,
  wah,
  wahLead,
} from './refreshKit.ts';

/**
 * Blues, roots, indie and funk rigs built around drive pedals: the small
 * LittleFly overdrive plugin, the Guitarix tube-screamer, rat and muff
 * plugins, and Oxidal Fuzz and Wah. Each rig follows a publicly documented
 * pedal order and amp type (see the private research notes); the plugins are
 * the nearest sound, not copies of any pedal, and the captures are fixed at
 * the settings they were recorded at.
 *
 * @see docs/factory-collection.md
 */

/** A small, transparent overdrive: the LittleFly plugin. */
const fly = (volume = 0.55) => fx('LittleFly', { VOLUME: volume });
/** A mid-pushed screamer-style overdrive. */
const screamer = (drive = -14, tone = 0.25) =>
  fx('GxTubeScreamer', { fslider0_: drive, fslider2_: tone });
/** A grainy distortion. */
const grain = (drive = 0.35, level = -8, tone = 0.55) =>
  fx('GxRat', { DRIVE: drive, LEVEL: level, TONE: tone });
/** A thick, sustained fuzz. */
const muff = (sustain = 0.55, tone = 0.5, volume = 0.5) =>
  fx('GxBigMuffPi', { SUSTAIN: sustain, TONE: tone, VOLUME: volume });

const LEAD = 1.12;

export const refreshRootsRecipes: FactoryRecipe[] = [
  sceneRig({
    id: 'RT-01',
    name: 'Stacked Drives',
    genres: ['Blues', 'Pop'],
    era: '2000s',
    description:
      'A big, open boutique-style amp with no gain of its own, pushed by drive pedals in front: a light overdrive, then a stack of two screamer-style drives around a transparent one. A warm plate and a slow echo for the lead.',
    inspiration:
      'Modern blues-pop guitar where the amp stays clean and every bit of gain comes from stacked pedals, as in documented pedalboards: two screamer-style drives around a transparent overdrive.',
    performance:
      'Clean is the amp alone. Warm adds the light overdrive. Stacked puts both screamer-style drives around the transparent one, for a smooth singing lead. Lead adds the level lift and a short echo. The pedals are fixed; use the guitar volume and pick attack.',
    voices: [
      voice('Clean'),
      voice('Warm', fly(0.5)),
      voice('Stacked', screamer(-16, 0.15), fly(0.5), screamer(-12, 0.25)),
    ],
    after: [
      nam('dumble-ods'),
      echo(ECHO.digital, 380, 22, 0),
      verb(BLOOM.plate, 1.6, 10),
      nam('ir-deluxe'),
    ],
    scenes: blends(
      ['Clean', [1, 0, 0], 1.3],
      ['Warm', [0, 1, 0], 1.2],
      ['Stacked', [0, 0, 1], 1.1],
      ['Lead', [0, 0, 1], LEAD, { echo: { mix: 20 } }],
    ),
  }),
  sceneRig({
    id: 'RT-02',
    name: 'Slide Room',
    genres: ['Blues', 'Classic rock'],
    era: '2000s',
    description:
      'A loud blackface-style four-by-ten combo with its own spring reverb and almost nothing in front: a straight scene for slide and a small overdrive push for solos. Built for sustained, vocal slide lines.',
    inspiration:
      'Slide guitar played straight into a loud vintage-style combo, as documented for a minimal live rig: the guitar, the amp and at most one overdrive for extra push.',
    performance:
      'Straight is the amp alone: play slide and let the amp do the work. Push puts a small overdrive in front for solos. Lead adds the level lift and a little more reverb. Wash opens the reverb right up for slow, sustained lines.',
    voices: [voice('Straight'), voice('Push', fly(0.6))],
    after: [nam('super-reverb-65'), verb(BLOOM.spring, 1.8, 12)],
    scenes: blends(
      ['Straight', [1, 0], 1.25],
      ['Push', [0, 1], 1.15],
      ['Lead', [0, 1], LEAD, { verb: { mix: 16 } }],
      ['Wash', [0, 1], 1.1, { verb: { mix: 28 } }],
    ),
  }),
  sceneRig({
    id: 'RT-03',
    name: 'Fuzz Into Drive',
    genres: ['Blues', 'Soul and R&B'],
    era: '2000s',
    description:
      'A big, clean-headroom combo with a deep spring reverb, an overdrive, and a fuzz placed in front of the overdrive, which keeps the fuzz from turning to mush. An Oxidal Wah for the solo.',
    inspiration:
      'Modern blues-rock where a fuzz goes in front of an overdrive, set low, so the pair sounds thick but still follows the pick. Documented boards keep the pedals in the front of a clean amp.',
    performance:
      'Clean is the amp alone. Drive adds the overdrive. Fuzz Stack puts the fuzz in front of the overdrive; keep the fuzz low. Wah opens with your picking under the drive for the solo.',
    before: [wah(28, 45, 75, 0, wahLead(55))],
    voices: [
      voice('Clean'),
      voice('Drive', fly(0.6)),
      voice('Fuzz Stack', fuzz(40, 55, 100, -3), fly(0.45)),
    ],
    after: [nam('deluxe-clean'), verb(BLOOM.spring, 2, 14)],
    scenes: blends(
      ['Clean', [1, 0, 0], 1.3],
      ['Drive', [0, 1, 0], 1.15],
      ['Fuzz Stack', [0, 0, 1], 1.1],
      ['Wah', [0, 1, 0], 1, { wah: { mix: 100 } }],
    ),
  }),
  sceneRig({
    id: 'RT-04',
    name: 'Hot-Rodded Blackface',
    genres: ['Blues', 'Classic rock'],
    era: '90s',
    description:
      'A warm, hot-rodded blackface-style combo with a screamer-style overdrive in front, a tape echo and an Oxidal Wah. Smooth, thick blues-rock rhythm and sustained leads.',
    inspiration:
      'Blues-rock played through hot-rodded blackface amps with a screamer-style overdrive, a wah and a tape echo, as documented for a modern touring rig.',
    performance:
      'Clean is the amp alone. Drive adds the screamer-style overdrive. Lead adds the level lift and a tape echo. Wah opens with your picking under the drive.',
    before: [wah(28, 45, 75, 0, wahLead(55))],
    voices: [voice('Clean'), voice('Drive', screamer(-14, 0.3))],
    after: [
      nam('pro-reverb'),
      echo(ECHO.tape, 320, 25, 0),
      verb(BLOOM.room, 1.2, 8),
    ],
    scenes: blends(
      ['Clean', [1, 0], 1.3],
      ['Drive', [0, 1], 1.15],
      ['Lead', [0, 1], LEAD, { echo: { mix: 20 } }],
      ['Wah', [0, 1], LEAD, { wah: { mix: 100 } }],
    ),
  }),
  sceneRig({
    id: 'RT-05',
    name: 'Neo-Soul Drive',
    genres: ['Soul and R&B', 'Pop'],
    era: 'Modern',
    description:
      'A wide, glassy boutique clean with a transparent overdrive and a grainy distortion in front, a digital echo and a plate. Clean, singing neo-soul chords that bite when you dig in, and a lead with room to breathe.',
    inspiration:
      'Neo-soul and gospel-flavoured lead guitar: a clean amp, a smooth overdrive and a grainy distortion for bite, a long echo and a plate.',
    performance:
      'Clean is the amp alone. Drive adds the transparent overdrive. Grain swaps in the grainy distortion for a rawer solo. Lead adds the overdrive, the level lift and the echo.',
    voices: [
      voice('Clean'),
      voice('Drive', fly(0.6)),
      voice('Grain', grain(0.35, -8, 0.55)),
    ],
    after: [
      nam('two-rock-clean'),
      echo(ECHO.digital, 420, 30, 0),
      verb(BLOOM.plate, 2, 12),
    ],
    scenes: blends(
      ['Clean', [1, 0, 0], 1.3],
      ['Drive', [0, 1, 0], 1.15],
      ['Grain', [0, 0, 1], 1.1],
      ['Lead', [0, 1, 0], LEAD, { echo: { mix: 24 } }],
    ),
  }),
  sceneRig({
    id: 'RT-06',
    name: 'Treble Boost Ranger',
    genres: ['Blues', 'Hard rock'],
    era: '2000s',
    description:
      'A hot, boutique stack with a bright boost in front, an Oxidal Wah and a digital echo. Southern-rock rhythm that opens up into a singing lead.',
    inspiration:
      'Southern and blues rock with a bright booster, a wah and a digital delay in front of a hot, loud stack, as documented for a long-running live rig.',
    performance:
      'Rhythm is the stack alone. Boost adds the bright boost. Wah opens with your picking under the boost. Lead adds the boost, the level lift and a digital echo.',
    before: [wah(28, 45, 75, 0, wahLead(55))],
    voices: [voice('Rhythm'), voice('Boost', fly(0.75))],
    after: [
      nam('slo-crunch'),
      echo(ECHO.digital, 380, 22, 0),
      verb(BLOOM.room, 1.2, 8),
    ],
    scenes: blends(
      ['Rhythm', [1, 0], 1.25],
      ['Boost', [0, 1], 1.15],
      ['Wah', [0, 1], 0.95, { wah: { mix: 100 } }],
      ['Lead', [0, 1], LEAD, { echo: { mix: 20 } }],
    ),
  }),
  sceneRig({
    id: 'RT-07',
    name: 'Octave Muff',
    genres: ['Blues', 'Punk'],
    era: '2000s',
    description:
      'A loud small-amp crunch with a thick fuzz in front and an octave path that can go before the fuzz. Raw, huge two-piece-band riffs from one guitar.',
    inspiration:
      'Garage and blues rock built on a fuzz and an octave-up pitch pedal: the pitch goes before the fuzz so the whole riff doubles an octave higher.',
    performance:
      'Clean is the amp alone. Fuzz adds the thick fuzz. Octave puts the octave-up pitch before the fuzz. Use single notes and power chords; chords with the octave get dense fast.',
    voices: [
      voice('Clean'),
      voice('Fuzz', muff(0.6, 0.5, 0.5)),
      voice('Octave', pitchFx(12), muff(0.6, 0.5, 0.5)),
    ],
    after: [nam('tweed-crunch'), verb(BLOOM.spring, 1.2, 6)],
    scenes: blends(
      ['Clean', [1, 0, 0], 1.3],
      ['Fuzz', [0, 1, 0], 1.1],
      ['Octave', [0, 0, 1], 1.05],
      ['Lead', [0, 1, 0], LEAD, { verb: { mix: 14 } }],
    ),
  }),
  sceneRig({
    id: 'RT-08',
    name: 'Wall Of Muff',
    genres: ['Indie', 'Grunge'],
    era: '90s',
    description:
      'A loud, bright stack with a thick fuzz in front, and a second path that puts a boost in front of the fuzz to push it harder. Walls of sustained feedback-ready guitar, and a long echo for the solos.',
    inspiration:
      'Loud 1990s indie-rock guitar built on a fuzz that serves as the main drive, sometimes stacked with a boost, into a hot, loud stack.',
    performance:
      'Clean is the stack alone. Muff is the fuzz. Wall puts a boost before the fuzz for more sustain. Lead adds the level lift and a long echo.',
    voices: [
      voice('Clean'),
      voice('Muff', muff(0.55, 0.5, 0.5)),
      voice('Wall', fly(0.8), muff(0.7, 0.45, 0.5)),
    ],
    after: [
      nam('plexi-super'),
      echo(ECHO.bucket, 420, 28, 0),
      verb(BLOOM.room, 1.2, 8),
    ],
    scenes: blends(
      ['Clean', [1, 0, 0], 1.3],
      ['Muff', [0, 1, 0], 1.1],
      ['Wall', [0, 0, 1], 1.05],
      ['Lead', [0, 1, 0], LEAD, { echo: { mix: 24 } }],
    ),
  }),
  sceneRig({
    id: 'RT-09',
    name: 'Garage Fuzz Blues',
    genres: ['Blues', 'Punk'],
    era: '2000s',
    description:
      'A woolly early-stack crunch with a raw, mid-scooped fuzz and a thick fuzz in front, for stripped-down blues-rock riffs with a lot of attitude.',
    inspiration:
      'Two-piece blues-rock built on early British-style crunch and raw fuzz pedals, with the mids put back before the amp.',
    performance:
      'Crunch is the amp alone. Fuzz is the raw Oxidal Fuzz. Muff is the thick fuzz for the early-album sound.',
    voices: [
      voice('Crunch'),
      voice('Fuzz', fuzz(70, 50, 100, -2)),
      voice('Muff', muff(0.6, 0.55, 0.5)),
    ],
    after: [nam('jtm45-crunch'), verb(BLOOM.spring, 1.4, 8)],
    scenes: blends(
      ['Crunch', [1, 0, 0], 1.25],
      ['Fuzz', [0, 1, 0], 1.1],
      ['Muff', [0, 0, 1], 1.1],
      ['Lead', [0, 1, 0], LEAD, { verb: { mix: 14 } }],
    ),
  }),
  sceneRig({
    id: 'RT-10',
    name: 'Compressed Funk Boost',
    genres: ['Funk', 'Pop'],
    era: 'Modern',
    description:
      'A bright, clean solid-state combo with a snappy compressor and an optional transparent overdrive boost for funk rhythm and short, punchy solos. A short plate for space.',
    inspiration:
      'Modern funk rhythm guitar: a clean, bright solid-state amp, a compressor for even strums and a transparent boost for solos, as documented for a modern funk rig.',
    performance:
      'Clean is the compressor and the amp. Boost adds the transparent overdrive. Push adds the boost and the level lift for a short solo. Space adds the boost and a wider plate.',
    before: [snapComp()],
    voices: [voice('Clean'), voice('Boost', fly(0.5))],
    after: [nam('jc-clean'), verb(BLOOM.plate, 1.4, 8)],
    scenes: blends(
      ['Clean', [1, 0], 1.25],
      ['Boost', [0, 1], 1.15],
      ['Push', [0, 1], LEAD, { verb: { mix: 4 } }],
      ['Space', [0, 1], 1.1, { verb: { mix: 20 } }],
    ),
  }),
  sceneRig({
    id: 'RT-11',
    name: 'Slapback Soul Rock',
    genres: ['Blues', 'Soul and R&B'],
    era: 'Modern',
    description:
      'A thick, woolly mid-heavy combo with a screamer-style overdrive, a raw fuzz and a short slapback echo. Southern soul-rock rhythm, riffs and burning leads.',
    inspiration:
      'Modern Southern soul-rock played through a thick, vintage-style combo with an overdrive, a fuzz and a short slapback, as documented for a touring rig.',
    performance:
      'Clean is the combo alone. Drive adds the screamer-style overdrive. Fuzz swaps in the raw fuzz. Slapback adds a short single echo to the drive.',
    voices: [
      voice('Clean'),
      voice('Drive', screamer(-14, 0.3)),
      voice('Fuzz', fuzz(60, 50, 100, -3)),
    ],
    after: [
      nam('orange-combo'),
      echo(ECHO.tape, 110, 12, 0),
      verb(BLOOM.room, 1, 6),
    ],
    scenes: blends(
      ['Clean', [1, 0, 0], 1.3],
      ['Drive', [0, 1, 0], 1.15],
      ['Fuzz', [0, 0, 1], 1.1],
      ['Slapback', [0, 1, 0], LEAD, { echo: { mix: 22 } }],
    ),
  }),
  sceneRig({
    id: 'RT-12',
    name: 'Two Amp Blues',
    genres: ['Blues', 'Hard rock'],
    era: '2000s',
    description:
      'A loud British stack and a boutique overdrive combo run together or apart, with a transparent overdrive for the lead. Big, rich blues-rock with the stack for body and the boutique amp for bloom.',
    inspiration:
      'Big-stage blues-rock rigs that run several amps together, here a hot British stack and a boutique overdrive combo with a pedal drive for the lead.',
    performance:
      'Stack is the British stack. Boutique is the overdrive combo. Both runs them together. Lead adds the drive pedal, the level lift and a short echo.',
    voices: [
      voice('Stack', nam('jcm800-v30')),
      voice('Boutique', nam('dumble-ods'), nam('ir-deluxe')),
      voice('Lead', fly(0.6), nam('dumble-ods'), nam('ir-deluxe')),
    ],
    after: [echo(ECHO.digital, 380, 22, 0), verb(BLOOM.room, 1.4, 8)],
    scenes: blends(
      ['Stack', [1, 0, 0], 1.2],
      ['Boutique', [0, 1, 0], 1.2],
      ['Both', [0.75, 0.75, 0], 1.1],
      ['Lead', [0.5, 0, 1], LEAD, { echo: { mix: 18 } }],
    ),
  }),
];
