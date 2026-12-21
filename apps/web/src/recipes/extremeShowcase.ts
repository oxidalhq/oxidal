// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { FactoryEngine, FactoryGenre } from '../factoryMetadata.ts';
import {
  type FactoryRecipe,
  fx,
  keyed,
  nam,
  type RecipeScene,
  type RoutedPath,
  type SceneSettings,
} from '../factoryRecipes.ts';

/**
 * Large, performance-focused rigs for the Extreme filter. Each graph keeps at
 * least five NAM captures and five LV2 plugins resident, so scene changes can
 * re-balance an already prepared graph instead of loading another rig.
 *
 * The pairings follow common multi-amp practice: a fast clean under a chiming
 * or driven voice, complementary classic and hot-rodded stacks, and a focused
 * boost captured in series with the amp it is meant to tighten. Shared delay
 * and reverb stay after the path mixer so their tails survive scene changes.
 *
 * @see docs/factory-collection.md
 */

const MOTION = {
  chorus: 0,
  phaser: 2,
  vibe: 3,
  rotary: 4,
  tremolo: 5,
  harmonic: 6,
};
const ECHO = { digital: 0, tape: 1, bucket: 3, duck: 5, ping: 7 };
const BLOOM = { room: 0, hall: 1, plate: 2, spring: 3, cloud: 4, shimmer: 6 };
const SUSTAIN = { normal: 0, mix: 2 };

const compressor = () =>
  fx('x42 Compressor Stereo', {
    threshold: -24,
    Ratio: 0.5,
    attack: 0.015,
    release: 0.25,
  });
const sustain = () =>
  keyed(
    'sustain',
    fx('Oxidal Sustain (Stereo)', { on: 0, mode: SUSTAIN.normal, drive: 55 }),
  );
const motion = () =>
  keyed(
    'motion',
    fx('Oxidal Motion (Stereo)', {
      mode: MOTION.chorus,
      rate: 0.7,
      depth: 45,
      mix: 0,
    }),
  );
const echo = () =>
  keyed(
    'echo',
    fx('Oxidal Echo (Stereo)', {
      mode: ECHO.digital,
      time: 380,
      feedback: 28,
      mix: 0,
    }),
  );
const bloom = () =>
  keyed(
    'bloom',
    fx('Oxidal Bloom (Stereo)', {
      mode: BLOOM.room,
      decay: 0.8,
      mix: 12,
    }),
  );
const pitch = (semitones: number) =>
  fx('Oxidal Pitch (Stereo)', { semitones, window: 1, input_mode: 0 });
const swell = (time = 1300) =>
  fx('Oxidal Swell (Stereo)', {
    threshold: -45,
    sensitivity: 60,
    time,
    release: 500,
    curve: 55,
    mix: 100,
  });
const hold = () =>
  keyed(
    'hold',
    fx('Oxidal Hold (Stereo)', {
      dry: 0,
      level: -9,
      attack: 700,
      release: 3500,
      focus: 85,
      width: 70,
    }),
  );
const autoWah = () =>
  fx('FOMP Auto-wah', {
    drive: 3,
    decay: 0.22,
    range: 0.65,
    freq: 0.35,
    mix: 0.6,
  });

const path = (name: string, pan: number, steps: RoutedPath['steps']) => ({
  name,
  pan,
  steps,
});

const controls = (
  motionMode = MOTION.chorus,
  motionMix = 0,
  echoMode = ECHO.digital,
  echoMix = 0,
  bloomMode = BLOOM.room,
  bloomMix = 12,
  sustainOn = 0,
): SceneSettings => ({
  sustain: { on: sustainOn, mode: sustainOn ? SUSTAIN.mix : SUSTAIN.normal },
  motion: { mode: motionMode, mix: motionMix },
  echo: { mode: echoMode, mix: echoMix },
  bloom: { mode: bloomMode, mix: bloomMix, freeze: 0 },
});

const scene = (
  name: string,
  weights: number[],
  settings: SceneSettings,
  lead = false,
): RecipeScene => {
  const power = lead ? 1 : 0.64;
  const sum = weights.reduce((total, weight) => total + weight * weight, 0);
  const scale = Math.sqrt(power / sum);
  return {
    name,
    mix: weights.map((weight) => Math.round(weight * scale * 1000) / 1000),
    controls: settings,
  };
};

type ExtremeSpec = {
  id: string;
  name: string;
  description: string;
  genres: FactoryGenre[];
  categories: string[];
  techniques: string[];
  engine: Extract<FactoryEngine, 'hybrid-a2-lite' | 'hybrid-a2-full'>;
  inspiration: string;
  performance: string;
  paths: RoutedPath[];
  scenes: RecipeScene[];
  openingScene?: FactoryRecipe['openingScene'];
};

const extreme = (spec: ExtremeSpec): FactoryRecipe => {
  const { paths, ...recipe } = spec;
  return {
    ...recipe,
    complexity: 'extreme',
    topology: 'routed',
    before: [],
    voices: [],
    route: [compressor(), sustain(), { paths }],
    after: [motion(), echo(), bloom()],
  };
};

export const extremeShowcaseRecipes: FactoryRecipe[] = [
  extreme({
    id: 'EXT-01',
    name: 'All-Night Atlas',
    description:
      'Ten A2 Lite NAM captures form eight parallel stage voices, from fast clean and chime to paired classic stacks and a driven singing lead, with eight scenes for a full showband set.',
    categories: ['Showband', 'Parallel routing', 'Multi-amp'],
    genres: ['Pop', 'Classic rock', 'Hard rock'],
    techniques: [
      'Parallel routing',
      'Multi-amp blend',
      'Captured drive chains',
      'Gapless scenes',
      'Shared delay tails',
      'Shared reverb tails',
    ],
    engine: 'hybrid-a2-lite',
    inspiration:
      'All-night showband and function-band rigs: a small set of dependable clean, edge, crunch, rhythm and lead jobs that can cover a broad set without changing the prepared graph.',
    performance:
      'Studio Clean is the neutral bed. Funk stays fast and dry. Chime adds upper-mid movement. Edge blends a light captured drive chain with combo bark. Classic Rock pairs vocal crunch with the classic stack. Modern Rock brings in the tighter stack. Lead uses the transparent-drive singing chain with a small stack blend and level lift. Big Finish opens four complementary voices with delay and hall.',
    paths: [
      path('Fast clean', 0, [nam('jc-clean')]),
      path('Wide clean', -0.25, [nam('two-rock-clean')]),
      path('Chime', 0.25, [nam('ac30-chime')]),
      path('Driven combo', -0.55, [
        nam('drive-morning-glory'),
        nam('super-reverb-65'),
      ]),
      path('Vocal crunch', 0.45, [nam('bluesbreaker-crunch')]),
      path('Classic stack', -0.7, [nam('jcm800-v30')]),
      path('Hot stack', 0.7, [nam('friedman-be100')]),
      path('Singing lead', 0, [
        nam('drive-kot'),
        nam('dumble-ods'),
        nam('ir-twin'),
      ]),
    ],
    scenes: [
      scene('Studio Clean', [0.9, 0.35, 0, 0, 0, 0, 0, 0], controls()),
      scene(
        'Funk',
        [1, 0, 0.18, 0, 0, 0, 0, 0],
        controls(MOTION.chorus, 8, ECHO.digital, 0, BLOOM.room, 8),
      ),
      scene(
        'Chime',
        [0.2, 0.3, 0.9, 0, 0, 0, 0, 0],
        controls(MOTION.chorus, 18, ECHO.digital, 14, BLOOM.hall, 18),
      ),
      scene(
        'Edge',
        [0.12, 0, 0.18, 0.85, 0.32, 0, 0, 0],
        controls(MOTION.vibe, 12, ECHO.tape, 10, BLOOM.spring, 14),
      ),
      scene(
        'Classic Rock',
        [0, 0, 0, 0, 0.58, 0.78, 0, 0],
        controls(MOTION.phaser, 10, ECHO.tape, 10, BLOOM.room, 10),
      ),
      scene(
        'Modern Rock',
        [0, 0, 0, 0, 0, 0.45, 0.82, 0],
        controls(MOTION.chorus, 8, ECHO.duck, 10, BLOOM.room, 9),
      ),
      scene(
        'Lead',
        [0, 0, 0, 0, 0, 0.12, 0.28, 1],
        controls(MOTION.phaser, 15, ECHO.tape, 26, BLOOM.plate, 22, 1),
        true,
      ),
      scene(
        'Big Finish',
        [0.18, 0, 0.22, 0, 0.18, 0.4, 0.58, 0.38],
        controls(MOTION.chorus, 24, ECHO.ping, 24, BLOOM.hall, 30),
      ),
    ],
  }),
  extreme({
    id: 'EXT-02',
    name: 'Four-Circuit Studio',
    description:
      'Four A2 Full captured pedal-and-amp chains stay ready together: clean push, open edge, classic rhythm and smooth lead.',
    categories: ['Studio', 'Captured drive chains', 'Parallel routing'],
    genres: ['Blues', 'Pop', 'Classic rock'],
    techniques: [
      'Parallel routing',
      'Captured drive chains',
      'Four-channel rig',
      'Multi-amp blend',
      'Shared delay tails',
    ],
    engine: 'hybrid-a2-full',
    inspiration:
      'Studio pedalboards feeding several prepared amplifiers: every gain stage has a clear job, and adjacent channels can be blended when one sound needs more attack or body.',
    performance:
      'Clean Push and Open Edge cover quiet parts. Bark adds a firmer combo attack. Rhythm is the main stack. Singing moves to the rounded lead chain. Wide Lead keeps some rhythm definition. Airy Clean blends the first two circuits into time effects. Full Band uses all four at restrained levels.',
    paths: [
      path('Clean push', -0.35, [nam('drive-centaur'), nam('two-rock-clean')]),
      path('Open edge', 0.35, [
        nam('drive-morning-glory'),
        nam('super-reverb-65'),
      ]),
      path('Classic rhythm', -0.55, [nam('drive-ts9'), nam('jcm800-v30')]),
      path('Smooth lead', 0.55, [
        nam('drive-kot'),
        nam('dumble-ods'),
        nam('ir-twin'),
      ]),
    ],
    scenes: [
      scene('Clean Push', [1, 0, 0, 0], controls()),
      scene('Open Edge', [0.2, 1, 0, 0], controls(MOTION.vibe, 10)),
      scene(
        'Bark',
        [0.25, 0.8, 0.25, 0],
        controls(MOTION.chorus, 8, ECHO.tape, 8, BLOOM.spring, 12),
      ),
      scene('Rhythm', [0, 0.12, 1, 0], controls()),
      scene(
        'Singing',
        [0, 0, 0.15, 1],
        controls(MOTION.phaser, 12, ECHO.tape, 22, BLOOM.plate, 20, 1),
        true,
      ),
      scene(
        'Wide Lead',
        [0, 0, 0.48, 0.88],
        controls(MOTION.chorus, 18, ECHO.ping, 24, BLOOM.plate, 22, 1),
      ),
      scene(
        'Airy Clean',
        [0.7, 0.45, 0, 0.18],
        controls(MOTION.chorus, 22, ECHO.digital, 20, BLOOM.hall, 28),
      ),
      scene(
        'Full Band',
        [0.3, 0.3, 0.5, 0.45],
        controls(MOTION.chorus, 16, ECHO.duck, 16, BLOOM.hall, 20),
      ),
    ],
  }),
  extreme({
    id: 'EXT-03',
    name: 'Clean Constellation',
    description:
      'Eight A2 Lite clean and edge-of-breakup NAM voices cover dry funk, broad studio clean, chime, jazz and wide dual-amp blends.',
    categories: ['Clean', 'Funk', 'Multi-amp'],
    genres: ['Clean', 'Funk', 'Jazz'],
    techniques: [
      'Parallel routing',
      'Multi-amp blend',
      'Stereo',
      'Gapless scenes',
      'Shared reverb tails',
    ],
    engine: 'hybrid-a2-lite',
    inspiration:
      'Clean multi-amp studio rigs: a fast solid-state attack, deep tube headroom, class-A chime and a darker jazz voice blended for the part rather than stacked at full level.',
    performance:
      'Dry Studio is neutral. Funk is the quickest voice. Chime pairs sparkle with a firm centre. Wide Clean spans two complementary amps. Jazz uses the round voice. Edge adds the amp that barks under the pick. Ambient opens the wide pair into delay and hall. Chorus Finale combines four cleans without a level jump.',
    paths: [
      path('Fast clean', -0.15, [nam('jc-clean')]),
      path('Deep clean', 0.15, [nam('two-rock-clean')]),
      path('Chime', -0.5, [nam('ac30-chime')]),
      path('Shimmer clean', 0.5, [nam('match-brave')]),
      path('Open clean', -0.7, [nam('pro-reverb')]),
      path('Barking clean', 0.7, [nam('super-reverb-65')]),
      path('Bell clean', -0.3, [nam('blackface-clean')]),
      path('Round clean', 0.3, [nam('polytone-jazz')]),
    ],
    scenes: [
      scene('Dry Studio', [0.45, 0.75, 0, 0, 0, 0, 0.3, 0], controls()),
      scene('Funk', [1, 0, 0.12, 0, 0, 0, 0, 0], controls()),
      scene(
        'Chime',
        [0.18, 0.22, 0.8, 0.42, 0, 0, 0, 0],
        controls(MOTION.chorus, 14, ECHO.digital, 10, BLOOM.room, 12),
      ),
      scene(
        'Wide Clean',
        [0, 0.48, 0, 0.62, 0.48, 0, 0, 0],
        controls(MOTION.chorus, 20, ECHO.digital, 12, BLOOM.hall, 18),
      ),
      scene('Jazz', [0, 0.28, 0, 0, 0, 0, 0, 1], controls()),
      scene(
        'Edge',
        [0.15, 0, 0.18, 0, 0, 0.9, 0.28, 0],
        controls(MOTION.vibe, 10, ECHO.tape, 8, BLOOM.spring, 14),
      ),
      scene(
        'Ambient',
        [0, 0.45, 0.25, 0.55, 0.2, 0, 0, 0.15],
        controls(MOTION.chorus, 28, ECHO.ping, 30, BLOOM.cloud, 42, 1),
        true,
      ),
      scene(
        'Chorus Finale',
        [0.24, 0.4, 0.32, 0.4, 0.25, 0, 0.18, 0],
        controls(MOTION.chorus, 32, ECHO.digital, 18, BLOOM.hall, 24),
      ),
    ],
  }),
  extreme({
    id: 'EXT-04',
    name: 'Classic Gain Board',
    description:
      'Eight A2 Full captures make four complete drive-and-amp circuits for roots breakup, thick crunch, hard-rock rhythm and a hot lead.',
    categories: ['Classic rock', 'Captured drive chains', 'Multi-amp'],
    genres: ['Blues', 'Classic rock', 'Hard rock'],
    techniques: [
      'Parallel routing',
      'Captured drive chains',
      'Four-channel rig',
      'Multi-amp blend',
      'Shared delay tails',
    ],
    engine: 'hybrid-a2-full',
    inspiration:
      'A large analogue gain board feeding several classic amplifier voices, arranged as four complete channels rather than one generic distortion sound with different effect settings.',
    performance:
      'Roots is the lightest chain. Small Combo adds raw breakup. Thick Crunch is the vocal mid-gain circuit. Rock Rhythm moves to the tighter stack. Hot Rhythm adds the final circuit. Lead blends hot and vocal voices. Slow Solo adds sustain and tape echo. Finale keeps three gain colours below unity.',
    paths: [
      path('Roots drive', -0.45, [
        nam('drive-centaur'),
        nam('bluesbreaker-crunch'),
      ]),
      path('Small combo', 0.45, [
        nam('drive-morning-glory'),
        nam('tweed-crunch'),
      ]),
      path('Rock rhythm', -0.65, [nam('drive-ts9'), nam('jcm800-v30')]),
      path('Hot lead', 0.65, [nam('drive-kot'), nam('friedman-be100')]),
    ],
    scenes: [
      scene('Roots', [1, 0, 0, 0], controls(MOTION.vibe, 8)),
      scene('Small Combo', [0.2, 1, 0, 0], controls(MOTION.tremolo, 12)),
      scene(
        'Thick Crunch',
        [0.72, 0.5, 0.18, 0],
        controls(MOTION.phaser, 8, ECHO.tape, 8, BLOOM.spring, 12),
      ),
      scene('Rock Rhythm', [0, 0.15, 1, 0], controls()),
      scene('Hot Rhythm', [0, 0, 0.25, 1], controls()),
      scene(
        'Lead',
        [0.18, 0, 0.35, 0.9],
        controls(MOTION.phaser, 14, ECHO.tape, 22, BLOOM.plate, 20, 1),
        true,
      ),
      scene(
        'Slow Solo',
        [0.32, 0, 0, 0.85],
        controls(MOTION.vibe, 18, ECHO.tape, 30, BLOOM.hall, 28, 1),
      ),
      scene(
        'Finale',
        [0.28, 0.22, 0.52, 0.48],
        controls(MOTION.chorus, 18, ECHO.ping, 18, BLOOM.hall, 22),
      ),
    ],
  }),
  extreme({
    id: 'EXT-05',
    name: 'Heavy Quadrant',
    openingScene: 'Tight Rhythm',
    description:
      'Eight A2 Lite captures provide a clean break, three boosted high-gain circuits and a hot stack, with scenes for tight, wide, breakdown and lead parts.',
    categories: ['Modern metal', 'Hard rock', 'Captured drive chains'],
    genres: ['Hard rock', 'Modern metal', 'Progressive'],
    techniques: [
      'Parallel routing',
      'Captured drive chains',
      'Multi-amp blend',
      'Pitch',
      'Gapless scenes',
      'Shared delay tails',
    ],
    engine: 'hybrid-a2-lite',
    inspiration:
      'Modern heavy studio rigs where differently voiced high-gain amplifiers share the work: one supplies attack, one supplies width, and one supplies the focused lead midrange.',
    performance:
      'Tight Rhythm opens on the first captured boost chain. Clean Break is the dry clean scene. Hot Crunch is the unboosted stack. Modern Rhythm is the driest circuit. Wide Rhythm blends two complementary high-gain paths. Breakdown adds an octave-under copy to the focused circuit. Lead uses the mid-forward chain with sustain and echo. Airy Break returns to clean with a long tail.',
    paths: [
      path('Clean break', 0, [nam('two-rock-clean')]),
      path('Tight circuit', -0.7, [nam('drive-sd1'), nam('peavey-5150-rig')]),
      path('Modern circuit', 0.7, [
        nam('drive-fortin'),
        nam('stealth-5150-rig'),
      ]),
      path('Focused circuit', -0.35, [nam('drive-ts9'), nam('vh4-high')]),
      path('Hot stack', 0.35, [nam('friedman-be100'), pitch(-12)]),
    ],
    scenes: [
      scene('Clean Break', [1, 0, 0, 0, 0], controls(MOTION.chorus, 18)),
      scene('Hot Crunch', [0, 0, 0, 0, 1], controls()),
      scene('Tight Rhythm', [0, 1, 0, 0, 0], controls()),
      scene('Modern Rhythm', [0, 0, 1, 0, 0], controls()),
      scene('Wide Rhythm', [0, 0.7, 0.7, 0, 0], controls()),
      scene(
        'Breakdown',
        [0, 0.45, 0.55, 0, 0.2],
        controls(MOTION.chorus, 6, ECHO.duck, 6, BLOOM.room, 6),
      ),
      scene(
        'Lead',
        [0, 0.12, 0, 1, 0],
        controls(MOTION.phaser, 12, ECHO.tape, 24, BLOOM.plate, 18, 1),
        true,
      ),
      scene(
        'Airy Break',
        [1, 0, 0, 0, 0],
        controls(MOTION.chorus, 28, ECHO.ping, 28, BLOOM.cloud, 38, 1),
      ),
    ],
  }),
  extreme({
    id: 'EXT-06',
    name: 'Ambient Choir',
    description:
      'Six A2 Full clean, chime and singing NAM voices feed swell, hold, modulation, echo and long reverb for layered ambient scenes.',
    categories: ['Ambient', 'Post-rock', 'Multi-amp'],
    genres: ['Ambient', 'Post-rock', 'Clean'],
    techniques: [
      'Parallel routing',
      'Multi-amp blend',
      'Swell',
      'Hold',
      'Sustain',
      'Shared reverb tails',
    ],
    engine: 'hybrid-a2-full',
    inspiration:
      'Ambient and post-rock arrangements built from several distinct amplifier colours: a clear attack, chiming upper voice, swelling pad, held drone and singing centre.',
    performance:
      'Near is the dry opening. Chime adds the bright pair. Swell brings in the slow open-clean path. Cloud layers three clean colours into long delay and reverb. Frozen captures the round path when Hold is pressed. Shimmer uses the chime and swell voices. Singing Lead raises the overdrive voice. Full Sky spreads every role at a controlled level.',
    paths: [
      path('Clear centre', 0, [nam('two-rock-clean')]),
      path('Shimmer left', -0.65, [nam('match-brave')]),
      path('Chime right', 0.65, [nam('ac30-chime')]),
      path('Swell pad', -0.35, [nam('super-reverb-77'), swell(1500)]),
      path('Singing centre', 0.25, [nam('dumble-ods'), nam('ir-twin')]),
      path('Held round', 0.35, [nam('polytone-jazz'), hold()]),
    ],
    scenes: [
      scene('Near', [1, 0, 0, 0, 0, 0], controls()),
      scene(
        'Chime',
        [0.35, 0.55, 0.55, 0, 0, 0],
        controls(MOTION.chorus, 22, ECHO.digital, 16, BLOOM.hall, 22),
      ),
      scene(
        'Swell',
        [0.2, 0, 0, 1, 0, 0],
        controls(MOTION.chorus, 30, ECHO.ping, 28, BLOOM.cloud, 42, 1),
      ),
      scene(
        'Cloud',
        [0.28, 0.35, 0.35, 0.58, 0, 0],
        controls(MOTION.rotary, 26, ECHO.ping, 34, BLOOM.cloud, 50, 1),
      ),
      scene('Frozen', [0.35, 0, 0, 0, 0, 1], {
        ...controls(MOTION.chorus, 20, ECHO.digital, 20, BLOOM.hall, 35),
        hold: { hold: 1 },
      }),
      scene(
        'Shimmer',
        [0, 0.5, 0.5, 0.6, 0, 0],
        controls(MOTION.chorus, 32, ECHO.ping, 32, BLOOM.shimmer, 48, 1),
      ),
      scene(
        'Singing Lead',
        [0.2, 0.15, 0, 0, 1, 0],
        controls(MOTION.vibe, 18, ECHO.tape, 28, BLOOM.plate, 28, 1),
        true,
      ),
      scene(
        'Full Sky',
        [0.25, 0.3, 0.3, 0.38, 0.22, 0.2],
        controls(MOTION.chorus, 35, ECHO.ping, 36, BLOOM.cloud, 52, 1),
      ),
    ],
  }),
  extreme({
    id: 'EXT-07',
    name: 'Progressive Array',
    description:
      'Eight A2 Lite captures combine a pristine clean, three boosted rhythm circuits and a smooth octave lead for complex arrangements without changing rigs.',
    categories: ['Progressive', 'Modern metal', 'Pitch'],
    genres: ['Progressive', 'Modern metal', 'Ambient'],
    techniques: [
      'Parallel routing',
      'Captured drive chains',
      'Multi-amp blend',
      'Pitch',
      'Sustain',
      'Gapless scenes',
    ],
    engine: 'hybrid-a2-lite',
    inspiration:
      'Progressive stage rigs that keep pristine clean, tight rhythm, alternate heavy colour and octave lead voices available inside one song-length graph.',
    performance:
      'Glass is the clean intro. Pulse adds a subtle upper octave. Tight and Modern choose separate boosted rhythm circuits. Wide Riff combines their attack and body. Odd Lead uses the focused circuit with a quiet octave. Singing Lead uses the smooth path with sustain. End Credits returns to clean with the smooth voice under a long tail.',
    paths: [
      path('Glass clean', 0, [nam('two-rock-clean')]),
      path('Tight rhythm', -0.7, [nam('drive-fortin'), nam('peavey-5150-rig')]),
      path('Modern rhythm', 0.7, [nam('drive-sd1'), nam('stealth-5150-rig')]),
      path('Focused lead', -0.3, [
        nam('drive-ts9'),
        nam('vh4-high'),
        pitch(12),
      ]),
      path('Smooth lead', 0.3, [nam('dumble-ods'), nam('ir-twin')]),
    ],
    scenes: [
      scene('Glass', [1, 0, 0, 0, 0], controls()),
      scene(
        'Pulse',
        [0.85, 0, 0, 0.18, 0],
        controls(MOTION.tremolo, 24, ECHO.digital, 14, BLOOM.hall, 18),
      ),
      scene('Tight', [0, 1, 0, 0, 0], controls()),
      scene('Modern', [0, 0, 1, 0, 0], controls()),
      scene('Wide Riff', [0, 0.72, 0.72, 0, 0], controls()),
      scene(
        'Odd Lead',
        [0, 0.12, 0, 1, 0],
        controls(MOTION.phaser, 16, ECHO.duck, 22, BLOOM.plate, 18, 1),
      ),
      scene(
        'Singing Lead',
        [0, 0, 0.15, 0, 1],
        controls(MOTION.vibe, 14, ECHO.tape, 28, BLOOM.plate, 24, 1),
        true,
      ),
      scene(
        'End Credits',
        [0.6, 0, 0, 0, 0.38],
        controls(MOTION.chorus, 30, ECHO.ping, 34, BLOOM.cloud, 45, 1),
      ),
    ],
  }),
  extreme({
    id: 'EXT-08',
    name: 'Funk And Soul Grid',
    description:
      'Six A2 Full clean NAM voices cover dry pocket playing, auto-wah, chime, chorus, octave-down fills, jazz and wide disco rhythm.',
    categories: ['Funk', 'Soul', 'Pitch'],
    genres: ['Funk', 'Pop', 'Clean'],
    techniques: [
      'Parallel routing',
      'Multi-amp blend',
      'Auto-wah',
      'Pitch',
      'Stereo',
      'Gapless scenes',
    ],
    engine: 'hybrid-a2-full',
    inspiration:
      'Function-band clean guitar: a dry percussive centre, envelope-filter colour, chiming open chords, a darker jazz option and a wide modulated rhythm for disco parts.',
    performance:
      'Dry Pocket is compressed and close. Auto Wah uses the filtered clean. Chime opens the class-A voice. Chorus brings in a second clean at the sides. Octave Fill lowers the round voice for short single-note fills. Jazz is warm and centred. Soul Lead adds delay and a small lift. Disco Wide spreads four clean colours with modulation.',
    paths: [
      path('Dry pocket', 0, [nam('jc-clean')]),
      path('Filtered clean', -0.35, [nam('blackface-clean'), autoWah()]),
      path('Chime', 0.35, [nam('ac30-chime')]),
      path('Open clean', -0.65, [nam('pro-reverb')]),
      path('Deep clean', 0.65, [nam('two-rock-clean')]),
      path('Round octave', 0, [nam('polytone-jazz'), pitch(-12)]),
    ],
    scenes: [
      scene('Dry Pocket', [1, 0, 0, 0, 0, 0], controls()),
      scene('Auto Wah', [0.25, 1, 0, 0, 0, 0], controls()),
      scene('Chime', [0.3, 0, 1, 0, 0, 0], controls(MOTION.chorus, 10)),
      scene(
        'Chorus',
        [0.45, 0, 0, 0.55, 0.55, 0],
        controls(MOTION.chorus, 28, ECHO.digital, 8, BLOOM.room, 10),
      ),
      scene('Octave Fill', [0.65, 0, 0, 0, 0, 0.35], controls()),
      scene('Jazz', [0.22, 0, 0, 0, 0.55, 0.6], controls()),
      scene(
        'Soul Lead',
        [0.45, 0, 0.2, 0, 0.7, 0],
        controls(MOTION.vibe, 14, ECHO.tape, 22, BLOOM.plate, 20, 1),
        true,
      ),
      scene(
        'Disco Wide',
        [0.34, 0.24, 0.3, 0.38, 0.38, 0],
        controls(MOTION.chorus, 38, ECHO.digital, 12, BLOOM.hall, 16),
      ),
    ],
  }),
  extreme({
    id: 'EXT-09',
    name: 'Dual-Range Stage',
    description:
      'Nine A2 Lite NAM instances keep four guitar voices, two pitch-down bass circuits and a driven lead ready for duo, looping and arrangement work.',
    categories: ['Guitar and bass', 'Pitch', 'Parallel routing'],
    genres: ['Bass', 'Pop', 'Hard rock'],
    techniques: [
      'Parallel routing',
      'Guitar and bass split',
      'Captured drive chains',
      'Pitch',
      'Multi-amp blend',
      'Gapless scenes',
    ],
    engine: 'hybrid-a2-lite',
    inspiration:
      'Two-piece and looping arrangements where one guitar supplies normal-range rhythm, a pitch-down bass foundation and a separate lead colour from one prepared graph.',
    performance:
      'Clean Guitar and Chime are normal-range voices. Crunch and Rock cover driven rhythm. Round Bass pitches into the tube bass head. Driven Bass uses the captured bass-driver circuit. Guitar And Bass combines rock and low foundation. Lead Stack adds the final driven chain with delay while the bass stays underneath.',
    paths: [
      path('Clean guitar', -0.2, [nam('jc-clean')]),
      path('Chime guitar', 0.2, [nam('ac30-chime')]),
      path('Crunch guitar', -0.55, [nam('bluesbreaker-crunch')]),
      path('Rock guitar', 0.55, [nam('jcm800-v30')]),
      path('Round bass', 0, [pitch(-12), nam('svt-head'), nam('ir-ampeg-810')]),
      path('Driven bass', 0, [
        pitch(-12),
        nam('drive-sansamp'),
        nam('darkglass-rig'),
      ]),
      path('Lead guitar', 0, [
        nam('drive-kot'),
        nam('dumble-ods'),
        nam('ir-twin'),
      ]),
    ],
    scenes: [
      scene('Clean Guitar', [1, 0, 0, 0, 0, 0, 0], controls()),
      scene(
        'Chime Guitar',
        [0.2, 1, 0, 0, 0, 0, 0],
        controls(MOTION.chorus, 14),
      ),
      scene('Crunch', [0, 0, 1, 0, 0, 0, 0], controls()),
      scene('Rock', [0, 0, 0.25, 1, 0, 0, 0], controls()),
      scene('Round Bass', [0, 0, 0, 0, 1, 0, 0], controls()),
      scene('Driven Bass', [0, 0, 0, 0, 0.45, 0.85, 0], controls()),
      scene(
        'Guitar And Bass',
        [0, 0, 0.18, 0.7, 0.52, 0.2, 0],
        controls(MOTION.chorus, 8, ECHO.duck, 8, BLOOM.room, 8),
      ),
      scene(
        'Lead Stack',
        [0, 0, 0, 0.22, 0.28, 0, 1],
        controls(MOTION.phaser, 14, ECHO.tape, 26, BLOOM.plate, 22, 1),
        true,
      ),
    ],
  }),
  extreme({
    id: 'EXT-10',
    name: 'Octave Orchestra',
    description:
      'Six A2 Full NAM voices carry dry, octave-up, octave-down, fifth-up, singing and held parts for arranged textures from one guitar.',
    categories: ['Pitch', 'Ambient', 'Arrangement'],
    genres: ['Experimental', 'Ambient', 'Pop'],
    techniques: [
      'Parallel routing',
      'Multi-amp blend',
      'Pitch',
      'Hold',
      'Sustain',
      'Shared reverb tails',
    ],
    engine: 'hybrid-a2-full',
    inspiration:
      'Layered studio guitar arrangements reduced to one playable graph: a direct centre, upper and lower octaves, a fifth, a singing lead and a held harmonic bed.',
    performance:
      'Direct is the unshifted centre. High Octave and Low Octave introduce one arranged voice at a time. Fifths combines the chiming upper voices. Wide Choir spreads direct, octave and fifth paths. Singing Lead uses the overdrive voice above the layers. Held Bed captures the round path when Hold is pressed. Orchestra balances all six roles under a long hall.',
    paths: [
      path('Direct centre', 0, [nam('two-rock-clean')]),
      path('High octave', -0.55, [nam('ac30-chime'), pitch(12)]),
      path('Low octave', 0.55, [nam('super-reverb-77'), pitch(-12)]),
      path('Fifth voice', -0.3, [nam('match-brave'), pitch(7)]),
      path('Singing voice', 0.3, [nam('dumble-ods'), nam('ir-twin')]),
      path('Held voice', 0, [nam('polytone-jazz'), hold()]),
    ],
    scenes: [
      scene('Direct', [1, 0, 0, 0, 0, 0], controls()),
      scene(
        'High Octave',
        [0.7, 0.38, 0, 0, 0, 0],
        controls(MOTION.chorus, 14),
      ),
      scene('Low Octave', [0.72, 0, 0.3, 0, 0, 0], controls()),
      scene(
        'Fifths',
        [0.5, 0.28, 0, 0.45, 0, 0],
        controls(MOTION.chorus, 20, ECHO.digital, 18, BLOOM.hall, 22),
      ),
      scene(
        'Wide Choir',
        [0.45, 0.28, 0.22, 0.3, 0, 0],
        controls(MOTION.chorus, 30, ECHO.ping, 24, BLOOM.cloud, 38, 1),
      ),
      scene(
        'Singing Lead',
        [0.22, 0.12, 0, 0, 1, 0],
        controls(MOTION.vibe, 14, ECHO.tape, 28, BLOOM.plate, 24, 1),
        true,
      ),
      scene('Held Bed', [0.3, 0, 0, 0.15, 0, 1], {
        ...controls(MOTION.chorus, 22, ECHO.digital, 20, BLOOM.hall, 35),
        hold: { hold: 1 },
      }),
      scene(
        'Orchestra',
        [0.3, 0.24, 0.2, 0.24, 0.22, 0.18],
        controls(MOTION.chorus, 34, ECHO.ping, 32, BLOOM.cloud, 48, 1),
      ),
    ],
  }),
];

export const extremeShowcaseIds = extremeShowcaseRecipes.map(
  (recipe) => recipe.id,
);
