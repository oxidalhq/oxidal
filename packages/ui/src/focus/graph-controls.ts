// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { BlockControl, BlockModel } from '../widgets/block-editor';

export function plottable(c: BlockControl) {
  return !c.hidden && !c.toggle && Number.isFinite(c.value) && c.max > c.min;
}

export function hasGraph(model: BlockModel) {
  return !!model.bands?.length || model.controls.some(plottable);
}
