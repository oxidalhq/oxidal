// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { ModelChoice } from '@oxidal/design-system/patterns/model-browser';

import type { LocalModel } from '../../api';
import { choiceOf, GEAR_LABEL } from './useToneCatalogue';

/** TONE3000 gear types the shared browser filters by. */
const GEARS = new Set([
  'amp',
  'amp-cab',
  'pedal',
  'outboard',
  'cab',
  'space',
  'experimental',
]);

/**
 * A capture or IR on this unit as the shared browser shows it, in the
 * Library and in the rig's model picker alike: its gear in TONE3000's own
 * types, its folder, and for an IR its sample rate.
 */
export function deviceChoice(model: LocalModel): ModelChoice {
  const tone = model.provider_tone;
  const ir = model.format === 'ir';
  const gear = GEARS.has(model.gear ?? '')
    ? (model.gear as NonNullable<ModelChoice['gear']>)
    : ir
      ? 'cab'
      : undefined;
  const kind: ModelChoice['kind'] =
    ir || gear === 'cab' || gear === 'space'
      ? 'cab'
      : gear === 'pedal' || gear === 'outboard'
        ? 'pedal'
        : 'amp';
  const rate = model.audio?.sample_rate
    ? `${+(model.audio.sample_rate / 1000).toFixed(1)} kHz`
    : undefined;
  return {
    id: model.id,
    label: model.title,
    caption: [
      gear ? GEAR_LABEL[gear] : 'Capture',
      ir ? rate : 'NAM',
      model.name && model.name.replace(/\.(nam|wav)$/i, '') !== model.title
        ? model.name
        : null,
    ]
      .filter(Boolean)
      .join(' · '),
    kind,
    gear,
    folder: model.folder || undefined,
    size: rate,
    from: 'mine',
    origin: tone ? choiceOf(tone, true).origin : undefined,
  };
}
