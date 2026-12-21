// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { RigControl } from '../../api';
import { panLabel } from '../../lib/panLabel';
import { controlDisplay, controlLabel } from '../../lv2Control';
import { rigNodeLabel } from '../../rigDraft';
import { pathMix } from '../../rigRoute';
import type { RigViewProps } from './useMixedRigSession';

type MergeControl = RigControl & {
  target: Extract<RigControl['target'], { kind: 'merge' }>;
};

type ChangeValue = {
  target: RigControl['target'];
  saved: number;
  current: number;
};

/** One thing that differs from the saved preset, with how to put it back. */
export type RigChange = {
  key: string;
  text: string;
  values: ChangeValue[];
};

const unitOf = (display: string) =>
  /^[-+]?[\d.,]+\s*(.*)$/.exec(display.trim())?.[1] ?? '';
const number = (value: number) =>
  Number.isInteger(value) ? String(value) : value.toFixed(2);
const percent = (value: number) => `${Number((value * 100).toFixed(2))}%`;

// The engine stores controls as float32 but older replies compare against the
// manifest's double-precision scene values. Compare at the device's precision.
const differs = (c: RigControl) =>
  c.saved != null && Math.fround(c.saved) !== Math.fround(c.value);

function mixText(values: number[]) {
  const [left, right] = values;
  if (left === undefined) return '';
  if (right === undefined) return percent(left);
  const { level, pan, invert } = pathMix(left, right);
  return [percent(level), panLabel(pan), invert ? 'inverted' : null]
    .filter(Boolean)
    .join(', ');
}

function mergeGroup(node: string, port: number, label?: string) {
  const feed =
    /^scene-feed-(\d+)-[01]$/.exec(node) ??
    /^scene-feed-(?:left|right)-(\d+)$/.exec(node);
  if (feed) {
    const path = Number(feed[1]);
    return { key: `feed:${path}`, label: label ?? `Path ${path + 1}` };
  }
  if (/^scene-level-[01]$/.test(node))
    return { key: 'scene-level', label: 'Scene output' };
  const merge = node.replace(/-(left|right)$/, '');
  return { key: `merge:${merge}:${port}`, label: `Path ${port + 1}` };
}

/** The per-control changes reported by the sounding rig, grouped by path. */
export function useRigChanges({ rig, vm }: RigViewProps): RigChange[] {
  const controls = vm.state.control?.controls ?? [];
  const nodes = rig.matching?.manifest.oxidal?.graph.nodes ?? [];
  const nameOf = (id: string) => {
    const node = nodes.find((n) => n.id === id);
    return node ? vm.describeNode(node).label : id;
  };
  const changes: RigChange[] = [];
  const merges = new Map<string, { label: string; controls: MergeControl[] }>();
  for (const c of controls) {
    const t = c.target;
    if (t.kind === 'merge') {
      const group = mergeGroup(
        t.node,
        t.port,
        rigNodeLabel(rig.matching, t.node),
      );
      const found = merges.get(group.key);
      if (found) found.controls.push({ ...c, target: t });
      else
        merges.set(group.key, {
          label: group.label,
          controls: [{ ...c, target: t }],
        });
      continue;
    }
    if (!differs(c) || c.saved == null) continue;
    let text: string;
    if (t.kind === 'bypass') {
      text = `${nameOf(t.node)} · ${c.value === 1 ? 'bypassed' : 'turned on'}`;
    } else if (t.kind === 'lv2') {
      const unit = unitOf(c.display);
      text = `${nameOf(t.node)} · ${controlLabel(c.label)} ${number(c.saved)}${unit ? ` ${unit}` : ''} → ${controlDisplay(c)}`;
    } else if (t.kind === 'native') {
      const owner = nameOf(t.node);
      const label = controlLabel(c.label);
      text = `${label.startsWith(owner) ? '' : `${owner} · `}${label} → ${controlDisplay(c)}`;
    } else continue;
    changes.push({
      key: JSON.stringify(t),
      text,
      values: [{ target: t, saved: c.saved, current: c.value }],
    });
  }
  for (const [key, group] of merges) {
    const ordered = group.controls.sort((a, b) =>
      a.target.node.localeCompare(b.target.node),
    );
    const values = ordered.flatMap((c) =>
      c.saved != null && differs(c)
        ? [{ target: c.target, saved: c.saved, current: c.value }]
        : [],
    );
    if (!values.length) continue;
    const saved = mixText(ordered.map((c) => c.saved ?? c.value));
    const current = mixText(ordered.map((c) => c.value));
    changes.push({
      key,
      text:
        saved === current
          ? `${group.label} mix adjusted`
          : `${group.label} mix ${saved} → ${current}`,
      values,
    });
  }
  return changes;
}
