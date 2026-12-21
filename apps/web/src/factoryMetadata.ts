// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Lv2Plugin } from './api';
import { allFactoryRecipes } from './factoryCatalog.ts';
import { factoryPackFor } from './factoryPacks.ts';
import {
  factoryMissingPlugins,
  type FactoryRecipe,
  factoryRoles,
  recipeEffects,
} from './factoryRecipes.ts';
import { factoryVoices } from './factoryVoices.ts';

/**
 * Sound metadata for Oxidal sounds: the fixed genre list, engine and complexity
 * tiers, pure derivations from a recipe's own blocks, and validators. The
 * metadata travels with built presets as `PresetDetails.metadata`.
 * @see docs/factory-collection.md
 */
export const factoryGenres = [
  'Clean',
  'Folk',
  'Edge of breakup',
  'Soul and R&B',
  'Funk',
  'Blues',
  'Country',
  'Jazz',
  'Surf',
  'Pop',
  'Indie',
  'Reggae and dub',
  'Classic rock',
  'Punk',
  'Grunge',
  'Hard rock',
  'Heavy metal',
  'Thrash',
  'Modern metal',
  'Death metal',
  'Black metal',
  'Doom and sludge',
  'Progressive',
  'Shoegaze',
  'Ambient',
  'Post-rock',
  'Worship',
  'Synth',
  'Lo-fi',
  'Experimental',
  'Bass',
] as const;
export type FactoryGenre = (typeof factoryGenres)[number];
/** The period of music a sound draws on, oldest first. */
export const factoryEras = [
  '60s',
  '70s',
  '80s',
  '90s',
  '2000s',
  'Modern',
] as const;
export type FactoryEra = (typeof factoryEras)[number];
const factoryEngines = [
  'lv2',
  'tone3000-a2-lite',
  'tone3000-a2-full',
  'hybrid',
  'hybrid-a2-lite',
  'hybrid-a2-full',
] as const;
export type FactoryEngine = (typeof factoryEngines)[number];
/** Display names for the engine tiers; engine ids never appear in text. */
export const factoryEngineLabels: Record<FactoryEngine, string> = {
  lv2: 'LV2 only',
  'tone3000-a2-lite': 'TONE3000 · A2 Lite',
  'tone3000-a2-full': 'TONE3000 · A2 Full',
  hybrid: 'Hybrid',
  'hybrid-a2-lite': 'Hybrid · A2 Lite',
  'hybrid-a2-full': 'Hybrid · A2 Full',
};
const factoryComplexities = [
  'simple',
  'layered',
  'complex',
  'extreme',
] as const;
export type FactoryComplexity = (typeof factoryComplexities)[number];

export { factoryPackFor };

/** The plugin names a recipe uses, in order and without repeats. */
export function factoryPluginNames(recipe: FactoryRecipe): string[] {
  return [
    ...new Set(
      recipeEffects(recipe).flatMap((e) => ('plugin' in e ? [e.plugin] : [])),
    ),
  ];
}

const familyByPrefix: [RegExp, string][] = [
  [/^Oxidal/, 'Oxidal'],
  [/^Gx/, 'Guitarix'],
  [/^MDA/, 'MDA'],
  [/^x42/, 'x42'],
  [/^Calf/, 'Calf Studio Gear'],
  [/^Dragonfly/, 'Dragonfly'],
  [/^Invada/, 'Invada Studio'],
  [/^FOMP/, 'FOMP'],
  [/^Za[mM]/, 'ZamAudio'],
  [/^Reverse Delay/, 'SWH'],
  [
    /^(MVerb|MaGigaverb|MaFreeverb|3 Band EQ|Ping Pong Pan|Cycle Shifter|Soul Force)$/,
    'DISTRHO Ports',
  ],
  [/^LittleFly/, 'LittleFly'],
];

/** The plugin project a plugin comes from, as shown in the Library filter. */
function factoryPluginFamily(pluginName: string): string | undefined {
  return familyByPrefix.find(([pattern]) => pattern.test(pluginName))?.[1];
}

/** The plugin projects a recipe uses, in order and without repeats. */
export function factoryPluginFamilies(recipe: FactoryRecipe): string[] {
  return [
    ...new Set(
      factoryPluginNames(recipe).flatMap((name) => {
        const family = factoryPluginFamily(name);
        return family ? [family] : [];
      }),
    ),
  ];
}

/** Derived: effect packs the recipe needs. */
export function factoryRequiredPacks(recipe: FactoryRecipe): string[] {
  return [
    ...new Set(
      factoryPluginNames(recipe).flatMap((name) => {
        const pack = factoryPackFor(name);
        return pack ? [pack] : [];
      }),
    ),
  ];
}

/** Packs still missing for a recipe, from the plugins the device lists. */
export function factoryMissingPacks(
  recipe: FactoryRecipe,
  plugins: Lv2Plugin[],
): string[] {
  return [
    ...new Set(
      factoryMissingPlugins(recipe, plugins).flatMap((name) => {
        const pack = factoryPackFor(name);
        return pack ? [pack] : [];
      }),
    ),
  ];
}

/** Derived: TONE3000 tone ids of the named voices a recipe suggests. Generic
 * roles (clean, crunch, heavy, bass) are bound by the user, so list none. */
function factoryRequiredTones(recipe: FactoryRecipe): number[] {
  return [
    ...new Set(
      factoryRoles(recipe).flatMap((role) => {
        const voice = (
          factoryVoices as Record<string, { captures: { tone: number }[] }>
        )[role];
        return voice?.captures[0] ? [voice.captures[0].tone] : [];
      }),
    ),
  ];
}

/** Derived: processing blocks, NAM stages included. */
const factoryBlockCount = (recipe: FactoryRecipe) =>
  recipeEffects(recipe).length;

/** Derived: simultaneous NAM instances. Every capture block is one running
 * instance; cabinet and room IRs are not NAM. */
const factoryNamInstances = (recipe: FactoryRecipe) =>
  recipeEffects(recipe).filter(
    (effect) =>
      'native' in effect &&
      (factoryVoices as Record<string, { kind?: string }>)[effect.native]
        ?.kind !== 'ir',
  ).length;

/** Engine family implied by a recipe's blocks. A2 Lite versus Full is
 * authored on the recipe (voices list both sizes), so a capture-only recipe
 * derives as Lite and either TONE3000 tier is consistent with it. */
export function factoryDerivedEngine(recipe: FactoryRecipe): FactoryEngine {
  if (factoryNamInstances(recipe) === 0) return 'lv2';
  return factoryPluginNames(recipe).length > 0 ? 'hybrid' : 'tone3000-a2-lite';
}

/** A sound is a plain rig (one chain, no scenes) or has scenes. */
export type FactoryLayout = 'plain' | 'scenes';
export const factoryLayoutLabels: Record<FactoryLayout, string> = {
  plain: 'Plain rig, no scenes',
  scenes: 'With scenes',
};
export const factoryLayout = (recipe: FactoryRecipe): FactoryLayout =>
  recipe.scenes.length === 0 ? 'plain' : 'scenes';

/** How the amp is built: one capture of amp and cabinet together, an amp
 * capture followed by a separate cabinet impulse (for players who bring their
 * own impulses), or LV2 effects only. */
export type FactoryBuild = 'full-rig' | 'amp-and-cabinet' | 'lv2';
export const factoryBuildLabels: Record<FactoryBuild, string> = {
  'full-rig': 'Full rig, amp and cabinet in one capture',
  'amp-and-cabinet': 'Amp and cabinet impulse, separate',
  lv2: 'LV2 effects only',
};
export function factoryBuild(recipe: FactoryRecipe): FactoryBuild {
  if (factoryNamInstances(recipe) === 0) return 'lv2';
  const hasImpulse = recipeEffects(recipe).some(
    (effect) =>
      'native' in effect &&
      (factoryVoices as Record<string, { kind?: string }>)[effect.native]
        ?.kind === 'ir',
  );
  return hasImpulse ? 'amp-and-cabinet' : 'full-rig';
}

/** The technique tag for tight, palm-muted high-gain rhythm: "Will It Chug". */
const chugTechnique = 'Chug';
export const isChug = (techniques: readonly string[]) =>
  techniques.includes(chugTechnique);

/** The technique tag that marks a versatile all-round sound for a show band. */
const showBandTechnique = 'Show band';
export const isShowBand = (techniques: readonly string[]) =>
  techniques.includes(showBandTechnique);

/** The metadata record carried by a built preset (`PresetDetails.metadata`). */
export type FactoryMetadata = {
  genres: FactoryGenre[];
  techniques: string[];
  era?: NonNullable<FactoryRecipe['era']>;
  engine: FactoryEngine;
  complexity: FactoryComplexity;
  inspiration: string;
  performance: string;
  required_packs: string[];
  required_tones: number[];
  block_count: number;
  nam_instances: number;
};

export function factoryMetadata(recipe: FactoryRecipe): FactoryMetadata {
  return {
    genres: recipe.genres,
    techniques: recipe.techniques ?? [],
    ...(recipe.era ? { era: recipe.era } : {}),
    engine: recipe.engine,
    complexity: recipe.complexity,
    inspiration: recipe.inspiration,
    performance: recipe.performance,
    required_packs: factoryRequiredPacks(recipe),
    required_tones: factoryRequiredTones(recipe),
    block_count: factoryBlockCount(recipe),
    nam_instances: factoryNamInstances(recipe),
  };
}

/** Shortest text that can name a style and an era, and that can say what
 * each scene is for. */
const minimumInspiration = 40;
const minimumPerformance = 60;
const placeholderText = /\b(todo|tbd|fixme|placeholder|lorem ipsum)\b/i;
const unfinishedText = (text: string, minimum: number) =>
  text.trim().length < minimum || placeholderText.test(text);

/** Problems with a recipe's authored metadata; empty when it is valid. */
export function validateFactoryMetadata(recipe: FactoryRecipe): string[] {
  const problems: string[] = [];
  const genres: readonly string[] = factoryGenres;
  if (recipe.genres.length < 1 || recipe.genres.length > 3)
    problems.push('Use one to three genres');
  if (new Set(recipe.genres).size !== recipe.genres.length)
    problems.push('Genres repeat');
  for (const genre of recipe.genres)
    if (!genres.includes(genre)) problems.push(`Unknown genre ${genre}`);
  const techniques = recipe.techniques ?? [];
  if (
    techniques.length > 8 ||
    techniques.some((t) => !t.trim() || t.length > 48 || t.includes(','))
  )
    problems.push('Invalid techniques');
  if (!(factoryComplexities as readonly string[]).includes(recipe.complexity))
    problems.push('Unknown complexity');
  if (
    recipe.complexity === 'extreme' &&
    recipe.engine !== 'hybrid-a2-lite' &&
    recipe.engine !== 'hybrid-a2-full'
  )
    problems.push('Extreme needs an explicit Hybrid A2 size');
  if (
    recipe.complexity === 'extreme' &&
    (recipe.topology !== 'routed' ||
      factoryNamInstances(recipe) < 5 ||
      factoryPluginNames(recipe).length < 5)
  )
    problems.push(
      'Extreme needs parallel routing, at least five NAM instances and five LV2 plugins',
    );
  if (
    recipe.complexity !== 'extreme' &&
    (recipe.engine === 'hybrid-a2-lite' || recipe.engine === 'hybrid-a2-full')
  )
    problems.push('Sized Hybrid engines are reserved for Extreme sounds');
  if (!(factoryEngines as readonly string[]).includes(recipe.engine))
    problems.push('Unknown engine');
  else {
    const namStages = factoryNamInstances(recipe);
    if ((recipe.engine === 'lv2') !== (namStages === 0))
      problems.push('Engine disagrees with the NAM roles');
    if (
      recipe.engine.startsWith('hybrid') &&
      factoryPluginNames(recipe).length === 0
    )
      problems.push('Hybrid needs LV2 blocks');
  }
  const effects = recipeEffects(recipe);
  const voiceOf = (effect: (typeof effects)[number]) =>
    'native' in effect
      ? (factoryVoices as Record<string, { kind?: string; form?: string }>)[
          effect.native
        ]
      : undefined;
  if (
    effects.some((effect) => voiceOf(effect)?.form === 'head') &&
    !effects.some((effect) => voiceOf(effect)?.kind === 'ir')
  )
    problems.push('An amp head needs a cabinet impulse after it');
  if (recipe.inspiration.length > 600) problems.push('Inspiration too long');
  if (recipe.performance.length > 800) problems.push('Performance too long');
  if (unfinishedText(recipe.inspiration, minimumInspiration))
    problems.push('Inspiration is missing or a placeholder');
  if (unfinishedText(recipe.performance, minimumPerformance))
    problems.push('Performance is missing or a placeholder');
  return problems;
}

export const allFactoryMetadataProblems = () =>
  allFactoryRecipes.flatMap((recipe) =>
    validateFactoryMetadata(recipe).map((p) => `${recipe.id}: ${p}`),
  );
