// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { factoryPackFor } from '../factoryPacks.ts';
import { type FactoryRecipe, nam, recipeEffects } from '../factoryRecipes.ts';
import type { FactoryVoiceId } from '../factoryVoices.ts';

/**
 * Amp and cabinet for the older effects-only rigs.
 *
 * An effects-only rig sends a bare guitar to the output, which sounds thin and
 * fizzy with any drive in front of it. The Pi and the Jogg have no effects
 * loop, so the amp and the cabinet have to sit in the rig's own chain. Each
 * rig below keeps its pedals and effects, gets an amp capture first on the
 * shared chain, and ends with a cabinet impulse as the last block. Turn that
 * last block off to play the rig through a real cabinet.
 *
 * The ambient, swell, synth and lo-fi rigs get one too, chosen by sound: a
 * solid-state clean for synths and pads, a spacious Fender-style clean for
 * reverb washes, a chiming class-A clean for post-rock and worship, and a warm
 * small-combo clean for lo-fi. The Raspberry Pi is the multi-effects unit and
 * its output goes to a full-range speaker or a PA, where a bare guitar through
 * effects sounds thin.
 *
 * @see docs/factory-collection.md
 */
/** A null cabinet means the amp capture already includes its cabinet. */
const rigs: Record<
  string,
  [amp: FactoryVoiceId, cabinet: FactoryVoiceId | null]
> = {
  L03: ['jc-warm', 'ir-jc'],
  L04: ['jc-warm', 'ir-jc'],
  L25: ['jc-glass', 'ir-jc'],
  L26: ['jc-warm', 'ir-jc'],
  'OX-39': ['jc-glass', 'ir-jc'],
  'OX-42': ['jc-warm', 'ir-jc'],
  S02: ['jc-warm', 'ir-jc'],
  S03: ['jc-glass', 'ir-jc'],
  S05: ['jc-warm', 'ir-jc'],
  P06: ['jc-glass', 'ir-jc'],
  X05: ['jc-glass', 'ir-jc'],
  X06: ['jc-warm', 'ir-jc'],
  L01: ['twin-wash', 'ir-twin'],
  L02: ['jc-glass', 'ir-jc'],
  L12: ['ac30-pad', null],
  L24: ['twin-wash', 'ir-twin'],
  L08: ['deluxe-open', 'ir-deluxe'],
  'OX-01': ['twin-wash', 'ir-twin'],
  'OX-02': ['ac30-pad', null],
  'OX-07': ['jc-glass', 'ir-jc'],
  'OX-13': ['deluxe-open', 'ir-deluxe'],
  'OX-26': ['ac30-pad', null],
  'OX-38': ['ac30-pad', null],
  'OX-41': ['deluxe-open', 'ir-deluxe'],
  'OX-43': ['jc-glass', 'ir-jc'],
  A01: ['twin-wash', 'ir-twin'],
  A03: ['ac30-pad', null],
  A06: ['deluxe-open', 'ir-deluxe'],
  X04: ['jc-glass', 'ir-jc'],
  X08: ['ac30-pad', null],
  L07: ['deluxe-open', 'ir-deluxe'],
  L05: ['jc-warm', 'ir-jc'],
  L06: ['hiwatt', 'ir-vox'],
  L09: ['badcat', 'ir-vox'],
  L10: ['jc-warm', 'ir-jc'],
  L11: ['prs-archon', 'ir-greenback'],
  L13: ['jc-warm', 'ir-jc'],
  L14: ['svt-head', 'ir-ampeg-810'],
  L15: ['svt-head', 'ir-ampeg-810'],
  L16: ['steel-drive', 'ir-twin'],
  L17: ['steel-clean', 'ir-twin'],
  L18: ['bja-low', 'ir-greenback'],
  L19: ['ac15', 'ir-vox'],
  L20: ['jc-warm', 'ir-jc'],
  L21: ['badcat', 'ir-vox'],
  L22: ['bja-high', 'ir-greenback'],
  L23: ['prs-archon', 'ir-greenback'],
  L27: ['ac15', 'ir-vox'],
  L28: ['jc-warm', 'ir-jc'],
  L29: ['jc-warm', 'ir-jc'],
  'OX-08': ['orange-dark', 'ir-orange-v30'],
  'OX-14': ['ac30-edge', null],
  'OX-19': ['jc-warm', 'ir-jc'],
  'OX-20': ['steel-clean', 'ir-twin'],
  'OX-28': ['ac15', 'ir-vox'],
  'OX-30': ['jc-warm', 'ir-jc'],
  'OX-32': ['badcat', 'ir-vox'],
};

/**
 * Rigs that already had an amp head but no cabinet: only the cabinet impulse
 * is added, as the last block.
 */
const cabinetOnly: Record<string, FactoryVoiceId> = {
  'OX-36': 'ir-recto-heavy',
  'OX-40': 'ir-ampeg-810',
};

/** Ids of the rigs that gain an amp and a cabinet. */
export const ampAndCabRigs = new Set(Object.keys(rigs));

const SENTENCE =
  ' An amp capture and a cabinet impulse close the chain; turn the cabinet off to play through a real one.';
const FULL_RIG_SENTENCE =
  ' A capture of an amp with its cabinet follows the effects, so this sound is made for a full-range speaker or a PA.';

/**
 * Gives the listed rigs their amp and cabinet, in place, so each recipe stays
 * the same object everywhere it is imported.
 */
export function giveAmpAndCab(recipes: FactoryRecipe[]) {
  for (const recipe of recipes) {
    const cabinet = cabinetOnly[recipe.id];
    if (cabinet) recipe.after = [...recipe.after, nam(cabinet)];
    const pair = rigs[recipe.id];
    if (!pair) continue;
    const [amp, cab] = pair;
    recipe.after = [nam(amp), ...recipe.after, ...(cab ? [nam(cab)] : [])];
    // Third-party effects make it a hybrid; captures with Oxidal's own effects
    // only are the TONE3000 tier.
    recipe.engine = recipeEffects(recipe).some(
      (effect) => 'plugin' in effect && factoryPackFor(effect.plugin),
    )
      ? 'hybrid'
      : 'tone3000-a2-lite';
    const sentence = cab ? SENTENCE : FULL_RIG_SENTENCE;
    if (!recipe.description.includes(sentence)) recipe.description += sentence;
  }
}

/**
 * The effects-only chain a rig had before its amp and cabinet were added.
 * The effects-only way of saving and playing a sound is still supported, and
 * its tests use this.
 */
export function effectsOnly(recipe: FactoryRecipe): FactoryRecipe {
  const pair = rigs[recipe.id];
  if (!pair) return recipe;
  return {
    ...recipe,
    after: recipe.after.slice(1, pair[1] ? -1 : undefined),
    engine: 'lv2',
    description: recipe.description
      .replace(SENTENCE, '')
      .replace(FULL_RIG_SENTENCE, ''),
  };
}
