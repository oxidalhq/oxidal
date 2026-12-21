// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { Button } from '@oxidal/design-system/components/button';
import { glyphFor, glyphs } from '@oxidal/design-system/lib/block-glyphs';
import {
  type OxidalSound,
  SoundCheckingAction,
  SoundReadinessPill,
  SoundRecipeRow,
} from '@oxidal/design-system/patterns/sound-browser';

import { recipeEffects } from '../../../factoryRecipes';
import { type CardHandlers, cardLine, primaryFor } from './cardActions';
import {
  type CardState,
  engineLabel,
  loadAdvisory,
  loadAdvisoryLine,
  roleLabel,
  type SoundItem,
} from './oxidalSounds.model';
import type { OxidalSounds } from './useOxidalSounds';

const chip = (
  state: Exclude<CardState, { kind: 'ready' | 'build' | 'loading' }>,
): string => {
  switch (state.kind) {
    case 'tone':
      return `${state.missing.length} ${state.missing.length === 1 ? 'tone' : 'tones'} needed`;
    case 'signed-out':
      return 'Sign-in needed';
    case 'pack':
      return `${state.packs.length} ${state.packs.length === 1 ? 'pack' : 'packs'} needed`;
    case 'unavailable':
      return 'Update needed';
  }
};

/** @see docs/factory-collection.md */
export function SoundCard({
  item,
  state,
  unit,
  handlers,
  onDetails,
  active,
}: {
  item: SoundItem;
  state: CardState;
  unit: OxidalSounds;
  handlers: CardHandlers;
  onDetails: () => void;
  active: boolean;
}) {
  const primary = primaryFor(item, state, unit, handlers);
  const advisory = loadAdvisory(item, unit.facts);
  const reason = primary?.reason;
  const blocks: OxidalSound['blocks'] = item.recipe
    ? recipeEffects(item.recipe).map((block) => {
        if ('native' in block)
          return { label: roleLabel(block.native), kind: 'amp' };
        const kind = glyphs[glyphFor('lv2', block.plugin)].kind;
        return { label: block.plugin, kind: kind === 'other' ? 'lv2' : kind };
      })
    : [];
  return (
    <SoundRecipeRow
      as="article"
      active={active}
      rowLabel={item.name}
      state={state.kind}
      sound={{
        name: item.name,
        era: item.recipe?.era,
        genres: item.meta.genres,
        description: item.description,
        blocks,
      }}
      onSelect={onDetails}
      selectLabel={`Details: ${item.name}`}
      summary={`${engineLabel(item.meta.engine)} · ${item.sceneNames.length} scenes`}
      badge={
        state.kind === 'loading' ? (
          <SoundReadinessPill readiness={{ state: 'checking' }} />
        ) : state.kind === 'ready' || state.kind === 'build' ? (
          <SoundReadinessPill readiness={{ state: 'ready' }} />
        ) : (
          <span className="rounded-full border px-2 py-0.5 text-xs">
            {chip(state)}
          </span>
        )
      }
      action={
        state.kind === 'loading' ? (
          <SoundCheckingAction />
        ) : (
          primary && (
            <Button
              size="sm"
              disabled={primary.disabled}
              aria-label={`${primary.label}: ${item.name}`}
              onClick={primary.run}
            >
              {primary.label}
            </Button>
          )
        )
      }
      feedback={
        (state.kind !== 'loading' || unit.failures[item.key]) && (
          <>
            {state.kind !== 'loading' && cardLine(item, state, unit) && (
              <span data-library-detail>{cardLine(item, state, unit)}</span>
            )}
            {reason && <span>{reason}</span>}
            {advisory && (
              <span role="status">{loadAdvisoryLine(advisory)}</span>
            )}
            {unit.failures[item.key] && (
              <p role="alert">{unit.failures[item.key]}</p>
            )}
          </>
        )
      }
    />
  );
}
