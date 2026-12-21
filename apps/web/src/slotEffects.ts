// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Lv2Plugin } from './api';
import type { RigPublish } from './generated/contract';
import {
  lv2Effect,
  type NativeDraft,
  parallelRig,
  serialRig,
  terminalEffect,
} from './rigDraft';

/** Where an effect goes around a TONE3000 chain, which it cannot enter. */
export type Placement = 'before' | 'after' | 'split';

/** "Oxidal Hold (Stereo)" → "Hold": short enough for a preset name. */
export function effectShortName(plugin: Lv2Plugin) {
  return plugin.name
    .replace(/\s*\((mono|stereo)\)\s*$/i, '')
    .replace(/^Oxidal\s+/, '')
    .trim();
}

/**
 * Compose a TONE3000 chain with the optional effect before, after or beside it.
 * @see docs/interface.md
 */
export function presetWithEffect({
  tone,
  name,
  plugin,
  placement,
  profile,
}: {
  tone: { preset: NativeDraft['preset']; source: NativeDraft['source'] };
  name: string;
  plugin?: Lv2Plugin;
  placement?: Placement;
  profile: string;
}): { name: string; publish: RigPublish } {
  const native: NativeDraft = {
    id: `native-${crypto.randomUUID()}`,
    kind: 'native',
    name,
    preset: tone.preset,
    source: tone.source,
  };
  if (!plugin) {
    return {
      name,
      publish: serialRig(crypto.randomUUID(), name, [native], profile, false),
    };
  }
  const effect =
    placement === 'after' ? terminalEffect(plugin) : lv2Effect(plugin);
  const title = `${name} + ${effectShortName(plugin)}`.slice(0, 80);
  const id = crypto.randomUUID();
  const publish =
    placement === 'split'
      ? parallelRig(id, title, [], [[native], [effect]], profile, false)
      : serialRig(
          id,
          title,
          placement === 'before' ? [effect, native] : [native, effect],
          profile,
          false,
        );
  return { name: title, publish };
}
