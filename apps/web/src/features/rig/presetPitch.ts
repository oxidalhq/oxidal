// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { interval } from '@oxidal/design-system/lib/transpose';

import type { RigControl, RigDocument } from '../../api';

/** Only add the intervals when every input goes directly through the
 * same fully wet block. Never infer a tuning from a preset name. */
export function presetPitch(
  host: RigDocument['manifest']['oxidal'],
  controls: readonly Pick<RigControl, 'target' | 'value'>[],
  global: number,
) {
  if (!host || !global) return;
  const { nodes, edges } = host.graph;
  const inputs = nodes.filter((n) => n.kind === 'input');
  const shifted: string[] = [];
  for (const node of nodes) {
    if (node.kind !== 'lv2') continue;
    const block = host.lv2.find((b) => b.id === node.instance);
    if (
      !block ||
      !/^urn:oxidal:plugin:pitch#(mono|stereo)$/.test(block.pluginUri)
    )
      continue;
    const values = { ...block.controls };
    let bypass = node.bypassed;
    for (const { target, value } of controls) {
      if (target.kind === 'bypass' && target.node === node.id)
        bypass = value >= 0.5;
      if (target.kind === 'lv2' && target.node === node.id)
        values[target.symbol] = value;
    }
    if (bypass || (values.enabled ?? 1) < 0.5 || (values.mix ?? 1) <= 0)
      continue;
    const raw = values.semitones ?? 0;
    const amount =
      (values.step ?? 1) >= 0.5
        ? Math.sign(raw) * Math.round(Math.abs(raw))
        : raw;
    if (!amount) continue;
    const whole =
      inputs.length > 0 &&
      inputs.every((input) => {
        const feeds = edges.filter((e) => e.from.node === input.id);
        return feeds.length > 0 && feeds.every((e) => e.to.node === node.id);
      }) &&
      (values.mix ?? 1) === 1 &&
      (values.tonality ?? 20000) >= 20000;
    if (whole)
      return (
        'Preset Pitch ' +
        interval(amount) +
        ' · After the first block ' +
        interval(global + amount)
      );
    shifted.push(interval(amount));
  }
  return shifted.length
    ? 'Preset Pitch on individual paths or blends · ' + shifted.join(', ')
    : undefined;
}
