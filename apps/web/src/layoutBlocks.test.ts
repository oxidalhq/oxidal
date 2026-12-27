// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import { layoutBlocks } from './layoutBlocks';

const block = (id: string, insert = false) => ({ id, insert });

it('lists the blocks before the split and after the merge as well', () => {
  expect(
    layoutBlocks({
      stereo: true,
      head: [block('drive')],
      left: [block('amp'), block('free', true)],
      right: [block('second-amp')],
      tail: [block('room')],
    }).map((b) => b.id),
  ).toEqual(['drive', 'amp', 'second-amp', 'room']);
  expect(layoutBlocks(undefined)).toEqual([]);
});
