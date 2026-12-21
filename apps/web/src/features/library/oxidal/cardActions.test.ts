// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import { cardLine } from './cardActions';
import type { CardState, SoundItem } from './oxidalSounds.model';
import type { OxidalSounds } from './useOxidalSounds';

const ready = { kind: 'ready' } as CardState;
const unit = {} as OxidalSounds;
const sound = (sceneNames: string[]) => ({ sceneNames }) as SoundItem;

it('lists the scenes of a ready sound and leaves the line out without any', () => {
  expect(cardLine(sound(['Clean', 'Lead']), ready, unit)).toMatch(/^Scenes: /);
  expect(cardLine(sound([]), ready, unit)).toBe('');
});
