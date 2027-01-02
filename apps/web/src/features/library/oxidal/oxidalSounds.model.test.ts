// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { describe, expect, it } from 'vitest';

import { allFactoryRecipes } from '../../../factoryCatalog';
import { factoryPluginNames } from '../../../factoryMetadata';
import { type FactoryRecipe, factoryRoles } from '../../../factoryRecipes';
import { factoryVoices, isFactoryVoice } from '../../../factoryVoices';
import {
  bufferThatFits,
  CAPTURE_BUDGET,
  captureLimit,
  cardState,
  filterItems,
  genreOptions,
  groupItems,
  loadAdvisory,
  missingTones,
  noFilters,
  sceneLine,
  type SoundItem,
  soundItems,
  summaryLine,
  type UnitFacts,
} from './oxidalSounds.model';

it('finds artist-inspired factory sounds without changing their displayed names', () => {
  const sounds = soundItems(allFactoryRecipes, [], []);
  for (const [query, names] of [
    ['joe', ['Starlit Lead']],
    ['satriani', ['Starlit Lead']],
    ['vai', ['Vocal Lead']],
    ['mayer', ['Boutique Air', 'Stacked Drives']],
    ['guns n roses', ['Sunset Riff']],
    ['acdc', ['Three Chords Loud']],
    ['petrucci', ['Odd Meter Suite', 'Beefy Blues Stack · Brutal']],
    ['piezo', ['Beefy Blues Stack · Brutal']],
    ['pantera', ['Texas Scoop · Broad Wah', 'Southern Grind']],
    ['watson', ['Porch Run']],
    ['los mirlos', ['Amazon Groove']],
    ['khun narin', ['Parade Echo']],
    ['lettieri', ['Low Pocket']],
    ['pixies', ['Bare Wire']],
    ['pat metheny', ['Bare Wire']],
    ['the killers', ['Corner Lights']],
    ['jimmy eat world', ['Corner Lights']],
    ['steckel', ['Blue Hammer · Half Step', 'Beefy Blues Stack · Brutal']],
    ['radiohead', ['Cold Echo Clean']],
  ] as const) {
    const results = filterItems(sounds, { ...noFilters, query });
    expect(results.map((sound) => sound.name)).toEqual(
      expect.arrayContaining([...names]),
    );
  }
});

it('filters the four-scene collection by style and keeps the artist out of the title', () => {
  const sounds = soundItems(allFactoryRecipes, [], []);
  for (const [genre, name] of [
    ['Cumbia', 'Amazon Groove'],
    ['Psychedelic', 'Parade Echo'],
    ['Bluegrass', 'Porch Run'],
    ['Jazz Fusion', 'Low Pocket'],
    ['Alternative', 'Bare Wire'],
    ['Emo', 'Corner Lights'],
    ['Dance Rock', 'Corner Lights'],
    ['Power Pop', 'Corner Lights'],
    ['Blues Metal', 'Blue Hammer · Half Step'],
  ] as const) {
    expect(genreOptions).toContain(genre);
    const sound = filterItems(sounds, { ...noFilters, genre }).find(
      (item) => item.name === name,
    );
    expect(sound?.sceneNames, name).toHaveLength(4);
    expect(
      filterItems(sounds, { ...noFilters, query: genre }).map((i) => i.name),
    ).toContain(name);
  }
  const hammer = sounds.find(
    (item) => item.name === 'Blue Hammer · Half Step',
  )!;
  expect(hammer.recipe?.before).toMatchObject([
    { plugin: 'Oxidal Gate (Stereo)', controls: { depth: 0 } },
    { plugin: 'Oxidal Pitch (Stereo)', controls: { semitones: -1, mix: 1 } },
    { plugin: 'Oxidal Wah (Stereo)', controls: { mix: 0 } },
    { plugin: 'Oxidal Filter (Stereo)', controls: { level: 0 } },
  ]);
  expect(hammer.recipe?.scenes.slice(0, 3).every((s) => !s.controls?.wah)).toBe(
    true,
  );
  expect(hammer.recipe?.scenes[3]?.controls?.wah).toEqual({ mix: 50 });
  expect(hammer.sceneNames).toEqual(['Thick', 'Blues', 'Brutal', 'Lead']);
  expect(hammer.recipe?.scenes.map((scene) => scene.mix)).toEqual([
    [1, 0, 0],
    [0, 0.7, 0],
    [0, 0, 1],
    [1, 0, 0],
  ]);
  expect(hammer.recipe?.scenes[3]?.controls?.echo?.mix).toBeGreaterThan(0);
  expect(
    factoryRoles(sounds.find((item) => item.name === 'Porch Run')!.recipe!),
  ).toEqual([]);
});

/** @see docs/factory-collection.md */
const facts = (patch: Partial<UnitFacts> = {}): UnitFacts => ({
  ready: true,
  plugins: [],
  captures: new Set(),
  bindings: {},
  signedIn: true,
  protectOn: false,
  audioRunning: false,
  frames: 96,
  installedPacks: new Set(),
  ...patch,
});
const item = (
  patch: Partial<SoundItem['meta']> = {},
  name = 'Test',
): SoundItem => ({
  key: name,
  name,
  description: 'A test sound.',
  sceneNames: ['A', 'B'],
  meta: {
    genres: ['Funk'],
    techniques: [],
    layout: 'scenes',
    showBand: false,
    chug: false,
    engine: 'tone3000-a2-full',
    complexity: 'simple',
    inspiration: '',
    performance: '',
    requiredPacks: [],
    namInstances: 3,
    blockCount: 4,
    ...patch,
  },
  built: undefined,
});

describe('capture budget', () => {
  it('allows 4 Lite and 3 Full NAM instances at 96 frames', () => {
    expect(captureLimit('tone3000-a2-lite', CAPTURE_BUDGET.frames)).toBe(4);
    expect(captureLimit('tone3000-a2-full', CAPTURE_BUDGET.frames)).toBe(3);
    expect(captureLimit('hybrid', 96)).toBe(4);
    expect(captureLimit('hybrid-a2-lite', 96)).toBe(4);
    expect(captureLimit('hybrid-a2-full', 96)).toBe(3);
  });
  it('names the smallest buffer that carries a heavy sound', () => {
    expect(bufferThatFits('tone3000-a2-full', 4)).toBe(128);
    expect(bufferThatFits('tone3000-a2-full', 99)).toBeNull();
  });
  it('warns about Pi guidance without blocking an unbuilt sound', () => {
    const large = item({ namInstances: 4 });
    expect(cardState(large, facts()).kind).toBe('build');
    expect(loadAdvisory(large, facts())).toEqual({
      count: 4,
      frames: 96,
      piGuide: 3,
      suggestedFrames: 128,
      tryLite: true,
    });
    expect(loadAdvisory(large, facts({ frames: 128 }))).toBeNull();
  });
  it('keeps Play available for a built sound above Pi guidance', () => {
    const built = {
      ...item({ namInstances: 4 }),
      built: { name: 'Test', revision: 'r', scenes: [] },
    };
    expect(cardState(built, facts()).kind).toBe('ready');
    expect(loadAdvisory(built, facts())).not.toBeNull();
  });
  it('offers missing tones regardless of the Pi guidance', () => {
    const recipe = allFactoryRecipes.find(
      (candidate) =>
        candidate.engine === 'tone3000-a2-full' &&
        factoryPluginNames(candidate).length === 0,
    )!;
    const sound = {
      ...item({ engine: recipe.engine, namInstances: 1 }),
      recipe,
    };
    expect(cardState(sound, facts({ frames: 16 })).kind).toBe('tone');
  });
});

describe('card states', () => {
  it('is loading until the unit has been read', () => {
    expect(cardState(item(), facts({ ready: false })).kind).toBe('loading');
  });
  it('is ready when built', () => {
    const built = {
      ...item({ namInstances: 0, engine: 'lv2' }),
      built: { name: 'Test', revision: 'r', scenes: [] },
    };
    expect(cardState(built, facts()).kind).toBe('ready');
  });
  it('needs a pack for a built-only sound whose pack is missing', () => {
    const state = cardState(
      item({ namInstances: 0, engine: 'lv2', requiredPacks: ['calf'] }),
      facts(),
    );
    expect(state).toEqual({ kind: 'pack', packs: ['calf'] });
    expect(
      cardState(
        item({ namInstances: 0, engine: 'lv2', requiredPacks: ['calf'] }),
        facts({ installedPacks: new Set(['calf']) }),
      ).kind,
    ).toBe('build');
  });
});

describe('filters, groups and summary', () => {
  const items = [
    item({ genres: ['Funk'], engine: 'lv2', complexity: 'simple' }, 'Pocket'),
    item(
      {
        genres: ['Ambient', 'Post-rock'],
        engine: 'lv2',
        complexity: 'complex',
      },
      'Slow Weather',
    ),
    item(
      { genres: ['Hard rock'], engine: 'hybrid', complexity: 'layered' },
      'Brown',
    ),
    item(
      {
        genres: ['Progressive'],
        engine: 'hybrid-a2-lite',
        complexity: 'extreme',
      },
      'All-Night Atlas',
    ),
  ];
  it('filters by genre, engine, complexity and search together', () => {
    expect(filterItems(items, { ...noFilters, genre: 'Funk' })).toHaveLength(1);
    expect(filterItems(items, { ...noFilters, engine: 'lv2' })).toHaveLength(2);
    expect(
      filterItems(items, { ...noFilters, complexity: 'complex' })[0]!.name,
    ).toBe('Slow Weather');
    expect(
      filterItems(items, { ...noFilters, complexity: 'extreme' })[0]!.name,
    ).toBe('All-Night Atlas');
    expect(
      filterItems(items, { ...noFilters, query: 'post-rock' }),
    ).toHaveLength(1);
    expect(
      filterItems(items, { ...noFilters, engine: 'lv2', query: 'brown' }),
    ).toHaveLength(0);
  });
  it('groups by genre in list order or by engine tier', () => {
    expect(groupItems(items, 'genre').map((g) => g.label)).toEqual([
      'Funk',
      'Hard rock',
      'Progressive',
      'Ambient',
    ]);
    expect(groupItems(items, 'engine').map((g) => g.label)).toEqual([
      'LV2 only',
      'Hybrid',
      'Hybrid · A2 Lite',
    ]);
  });
  it('writes the summary line', () => {
    expect(
      summaryLine(2, [
        { kind: 'ready' },
        { kind: 'build' },
        { kind: 'pack', packs: ['calf'] },
      ]),
    ).toBe('Showing 2 of 3 · 2 ready to play · 1 need a tone or pack');
  });
  it('shortens long scene lists', () => {
    expect(sceneLine(['1', '2', '3', '4', '5', '6', '7', '8'])).toBe(
      '1 · 2 · 3 · 4 · 5 · 6 · +2',
    );
  });
});

describe('tones a sound still needs', () => {
  it('counts a downloaded tone for a voice that leaves the model open', () => {
    // Factory sounds pin their models; a voice may still leave it open.
    const openRole = Object.keys(factoryVoices).find(
      (role) =>
        isFactoryVoice(role) &&
        factoryVoices[role].captures[0]?.model === undefined,
    )!;
    const recipe = {
      ...allFactoryRecipes[0]!,
      before: [],
      after: [],
      voices: [{ name: 'Rig', effects: [{ native: openRole }] }],
      scenes: [],
    } as FactoryRecipe;
    expect(factoryRoles(recipe)).toContain(openRole);
    const sound: SoundItem = { ...item(), recipe };
    const before = missingTones(sound, facts());
    const open = before.find((t) => t.named && t.model === undefined)!;
    expect(open).toBeDefined();
    const tone = (open as { tone: number }).tone;
    const after = missingTones(
      sound,
      facts({ captures: new Set([`${tone}:424242`]) }),
    );
    expect(after.some((t) => t.role === open.role)).toBe(false);
  });
});
