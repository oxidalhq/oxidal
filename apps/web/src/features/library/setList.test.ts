// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it, vi } from 'vitest';

import {
  starterMessage,
  starterRecipes,
  suggestedSetMessage,
  suggestedSets,
} from './setList';

vi.mock('../../api', () => ({ libraryCatalog: vi.fn(), setOrder: vi.fn() }));

it('says what a suggested set added and which sounds wait for tones or packs', () => {
  expect(
    suggestedSetMessage('worship', { added: 3, waiting: 0, before: 0 }),
  ).toBe('Worship service: added 3 to the end of your set list.');
  expect(
    suggestedSetMessage('effects', { added: 0, waiting: 0, before: 4 }),
  ).toBe('Oxidal effects tour is already in your set list.');
  expect(
    suggestedSetMessage('effects', { added: 1, waiting: 2, before: 0 }),
  ).toBe(
    'Oxidal effects tour: added 3 to the end of your set list. 2 are waiting for tones or an effect pack. Each row says what it needs and joins the play order when it is ready.',
  );
  expect(suggestedSets.worship.ids[0]).toBe('OX-25');
});

it('the starter message counts every sound and names the ones that wait', () => {
  expect(starterMessage({ added: 0, waiting: 16, before: 0 })).toBe(
    'Starter set list added: 16 sounds. 16 are waiting for tones or an effect pack. Each row says what it needs and joins the play order when it is ready.',
  );
  expect(starterMessage({ added: 0, waiting: 0, before: 3 })).toBe(
    'The starter set list is already in your set list.',
  );
  expect(starterRecipes()).toHaveLength(16);
});
