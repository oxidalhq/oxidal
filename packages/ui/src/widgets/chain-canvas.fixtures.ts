// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { ChainGraph } from '../lib/chain-graph';

export const SERIAL: ChainGraph = {
  nodes: [
    { id: 'in', kind: 'cap', name: 'IN', col: 0, row: 0 },
    { id: 'gate', kind: 'block', glyph: 'gate', name: 'Gate', col: 1, row: 0 },
    {
      id: 'amp',
      kind: 'block',
      glyph: 'amp',
      name: 'Fender Super Reverb 1977',
      col: 2,
      row: 0,
    },
    {
      id: 'delay',
      kind: 'block',
      glyph: 'delay',
      name: 'Delay',
      col: 3,
      row: 0,
    },
    {
      id: 'verb',
      kind: 'block',
      glyph: 'reverb',
      name: 'Reverb',
      col: 4,
      row: 0,
    },
    { id: 'out', kind: 'cap', name: 'OUT', col: 5, row: 0 },
  ],
  edges: [
    ['in', 'gate'],
    ['gate', 'amp'],
    ['amp', 'delay'],
    ['delay', 'verb'],
    ['verb', 'out'],
  ],
};
