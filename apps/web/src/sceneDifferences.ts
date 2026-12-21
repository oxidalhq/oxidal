// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { RigDocument } from './api';
import type { Control, Scene } from './generated/contract';
import { rigNodeLabel } from './rigDraft';

function settings(
  scene: Scene,
  controls: Control[],
  rig: RigDocument | null = null,
) {
  const entries = new Map<
    string,
    { label: string; value: string; raw: number | boolean }
  >();
  function add(
    kind: string,
    node: string,
    field: string | number,
    value: number | boolean,
    label: string,
    control?: Control,
  ) {
    const key = JSON.stringify([kind, node, field]);
    const named = control?.scale_points?.find((p) => p.value === value)?.label;
    const text =
      typeof value === 'boolean'
        ? value
          ? 'Bypassed'
          : 'On'
        : (named ?? (control?.toggle ? (value ? 'On' : 'Off') : String(value)));
    entries.set(key, {
      label:
        (rigNodeLabel(rig, node) ?? node) + ' · ' + (control?.label || label),
      value: text,
      raw: value,
    });
  }
  for (const g of scene.gains)
    add('gain', g.node, g.port, g.value, 'Path ' + (g.port + 1) + ' gain');
  for (const b of scene.bypass ?? [])
    add('bypass', b.node, '', b.value, 'Block');
  for (const b of scene.native_bypass ?? [])
    add('native bypass', b.node, b.block, b.value, b.block);
  for (const c of scene.controls ?? [])
    add(
      'lv2',
      c.node,
      c.symbol,
      c.value,
      c.symbol,
      controls.find(
        ({ target: t }) =>
          t.kind === 'lv2' && t.node === c.node && t.symbol === c.symbol,
      ),
    );
  for (const c of scene.native_controls ?? [])
    add(
      'native',
      c.node,
      c.parameter,
      c.value,
      c.parameter,
      controls.find(
        ({ target: t }) =>
          t.kind === 'native' &&
          t.node === c.node &&
          t.parameter === c.parameter,
      ),
    );
  return entries;
}

/** Only compare settings specified by the scenes. @see docs/interface.md */
export function sceneDifferences(
  a: Scene,
  b: Scene,
  controls: Control[],
  rig: RigDocument | null = null,
) {
  const left = settings(a, controls, rig),
    right = settings(b, controls, rig);
  return [...new Set([...left.keys(), ...right.keys()])].flatMap((key) => {
    const x = left.get(key),
      y = right.get(key);
    return x?.raw === y?.raw
      ? []
      : [
          {
            key,
            label: x?.label ?? y!.label,
            left: x?.value ?? 'Not set',
            right: y?.value ?? 'Not set',
          },
        ];
  });
}
