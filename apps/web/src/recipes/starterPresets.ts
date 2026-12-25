// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  type FactoryRecipe,
  fx,
  keyed,
  leadLift,
  type SceneSettings,
  voice,
} from '../factoryRecipes.ts';

/**
 * Four presets for a player's first minutes. They use only Oxidal's own
 * pedals, so they play before any amp capture or effect pack is installed.
 * Oxidal Filter takes off the harsh top end that a cabinet would remove.
 *
 * Fuzz Level affects the dry signal too. For a fully clean intro, fade to
 * a direct path. Ramping Mix and Level together can jump in volume.
 * @see docs/factory-collection.md
 */
const scene = (name: string, controls: SceneSettings, level = 1) => ({
  name,
  mix: [1],
  level,
  controls,
});

const starter = (
  recipe: Pick<
    FactoryRecipe,
    | 'id'
    | 'name'
    | 'description'
    | 'categories'
    | 'genres'
    | 'inspiration'
    | 'performance'
    | 'scenes'
  >,
  settings: SceneSettings,
  cleanScene?: string,
): FactoryRecipe => ({
  ...recipe,
  scenes: cleanScene
    ? recipe.scenes.map((s) => ({
        ...s,
        mix: s.name === cleanScene ? [0, 10 ** (2 / 20)] : [1, 0],
      }))
    : recipe.scenes,
  techniques: ['Scene settings'],
  engine: 'lv2',
  complexity: 'simple',
  before: [],
  voices: [
    voice('Drive', keyed('fuzz', fx('Oxidal Fuzz (Stereo)', settings.fuzz))),
    ...(cleanScene ? [voice('Clean')] : []),
  ],
  after: [
    keyed('filter', fx('Oxidal Filter (Stereo)', settings.filter)),
    keyed('motion', fx('Oxidal Motion (Stereo)', settings.motion)),
    keyed('echo', fx('Oxidal Echo (Stereo)', settings.echo)),
    keyed('bloom', fx('Oxidal Bloom (Stereo)', settings.bloom)),
  ],
});

export const starterPresets: FactoryRecipe[] = [
  starter(
    {
      id: 'START-01',
      name: 'Clean Start',
      description:
        'A warm clean sound with a small room, and three scenes that add chorus, echoes or a wide cloud.',
      categories: ['Clean'],
      genres: ['Clean', 'Ambient'],
      inspiration: 'Clear pop and soul guitar, with the pedals kept light.',
      performance:
        'Start on Warm. Chorus is for picked parts, Lead adds echoes and a little level, and Cloud is for slow chords.',
      scenes: [
        scene('Warm', {}),
        scene('Chorus', { motion: { mix: 45 } }),
        scene('Lead', { echo: { mix: 24 }, bloom: { mix: 22 } }, leadLift),
        scene('Cloud', { bloom: { mode: 4, decay: 9, mix: 50 } }),
      ],
    },
    {
      fuzz: { mix: 0 },
      filter: { low_cut: 70, high_cut: 5500 },
      motion: { mode: 0, rate: 0.7, depth: 40, mix: 0 },
      echo: { mode: 1, time: 380, feedback: 28, mix: 0 },
      bloom: { mode: 0, decay: 1.2, mix: 16 },
    },
  ),
  starter(
    {
      id: 'START-02',
      name: 'Edge Start',
      description:
        'A lightly driven sound that cleans up when you play softly, with echoes, tremolo and a hall.',
      categories: ['Crunch'],
      genres: ['Blues', 'Indie'],
      inspiration: 'Small clubs, light drive and room to play dynamics.',
      performance:
        'Start on Touch. Tremolo suits slow chords, Lead pushes harder with echoes, and Hall opens the sound up.',
      scenes: [
        scene('Touch', {}),
        scene('Tremolo', { motion: { mix: 60 } }),
        scene(
          'Lead',
          { fuzz: { drive: 38, mix: 55, level: -17 }, echo: { mix: 22 } },
          leadLift,
        ),
        scene('Hall', {
          fuzz: { level: -10 },
          bloom: { mode: 1, decay: 4, mix: 38 },
        }),
      ],
    },
    {
      fuzz: { drive: 22, tone: 45, mix: 35, level: -12 },
      filter: { low_cut: 80, high_cut: 4600 },
      motion: { mode: 5, rate: 4.5, depth: 55, mix: 0 },
      echo: { mode: 1, time: 330, feedback: 25, mix: 0 },
      bloom: { mode: 3, decay: 1.8, mix: 16 },
    },
  ),
  starter(
    {
      id: 'START-03',
      name: 'Drive Start',
      description:
        'A thick driven rhythm sound with a phaser, a singing lead and a cleaner scene for verses.',
      categories: ['Crunch', 'Lead'],
      genres: ['Classic rock', 'Punk'],
      inspiration: 'Loud, simple rock rhythm with one pedal pushed hard.',
      performance:
        'Verse is the cleaner scene, Rhythm is the main one, Lead adds level and echoes, and Phase is for riffs.',
      scenes: [
        scene('Rhythm', {}),
        scene('Verse', { fuzz: { drive: 18, mix: 30, level: -8 } }),
        scene(
          'Lead',
          { fuzz: { drive: 68, level: -21 }, echo: { mix: 24 } },
          leadLift,
        ),
        scene('Phase', { motion: { mix: 50 } }),
      ],
    },
    {
      fuzz: { drive: 50, tone: 48, mix: 80, level: -20 },
      filter: { low_cut: 90, high_cut: 4200 },
      motion: { mode: 2, rate: 0.5, depth: 55, mix: 0 },
      echo: { mode: 1, time: 400, feedback: 30, mix: 0 },
      bloom: { mode: 0, decay: 1, mix: 12 },
    },
  ),
  starter(
    {
      id: 'START-04',
      name: 'Heavy Start',
      description:
        'A tight, heavy sound with the low end trimmed, a long lead and a clean scene for intros.',
      categories: ['High gain'],
      genres: ['Modern metal', 'Hard rock'],
      inspiration: 'Modern heavy rhythm: tight lows, dark highs, little room.',
      performance:
        'Start on Tight. Lead adds echoes and level, Intro is clean and wide, and Wide is a flanged sound for slow riffs.',
      scenes: [
        scene('Tight', {}),
        scene('Intro', {
          motion: { mix: 35 },
          bloom: { mode: 1, decay: 3, mix: 30 },
        }),
        scene('Lead', { echo: { mix: 26 }, bloom: { mix: 18 } }, leadLift),
        scene('Wide', {
          fuzz: { level: -22 },
          motion: { mode: 1, rate: 0.2, mix: 45 },
        }),
      ],
    },
    {
      fuzz: { drive: 85, tone: 50, mix: 100, level: -24 },
      filter: { low_cut: 120, low_slope: 2, high_cut: 4000, high_slope: 2 },
      motion: { mode: 0, rate: 0.6, depth: 45, mix: 0 },
      echo: { mode: 0, time: 420, feedback: 32, mix: 0 },
      bloom: { mode: 0, decay: 0.8, mix: 6 },
    },
    'Intro',
  ),
];

/** Short lines for a list with little room, such as first setup. */
export const starterCaptions: Record<string, string> = {
  'START-01': 'Warm, with a small room',
  'START-02': 'Light drive that follows you',
  'START-03': 'Thick rock rhythm',
  'START-04': 'Tight and dark',
};
