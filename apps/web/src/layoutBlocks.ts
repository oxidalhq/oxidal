// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { ChainBlock, ChainLayout } from './generated/contract';

/**
 * Every block of a native rig that holds a model, in signal order: before the
 * split, Left, Right, then after the merge. Empty positions are left out.
 * @see docs/native-tone3000.md
 */
export function layoutBlocks(layout?: ChainLayout | null): ChainBlock[] {
  if (!layout) return [];
  return [
    ...(layout.head ?? []),
    ...(layout.left ?? []),
    ...(layout.right ?? []),
    ...(layout.tail ?? []),
  ].filter((block) => !block.insert);
}
