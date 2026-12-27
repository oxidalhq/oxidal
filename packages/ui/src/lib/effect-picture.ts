// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { BlockControl } from '../widgets/block-editor';

export type Picture = 'echo' | 'bloom' | 'motion' | 'fuzz' | 'gate';

/** The graph an effect has, if its settings can draw one. */
export function pictureFor(
  role: string | undefined,
  name: string,
  controls: BlockControl[],
): Picture | undefined {
  const has = (...ids: string[]) =>
    ids.every((id) => controls.some((c) => c.id.toLowerCase() === id));
  if (role === 'delay' && has('time', 'feedback', 'mix')) return 'echo';
  if (role === 'reverb' && has('decay', 'mix')) return 'bloom';
  if (role === 'mod' && has('rate', 'depth')) return 'motion';
  if (/\bfuzz\b/i.test(name) && has('drive')) return 'fuzz';
  if (role === 'gate' && has('threshold')) return 'gate';
}
