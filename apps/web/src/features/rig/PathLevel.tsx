// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { type ReactNode, useEffect, useRef, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import {
  PATH_OFF,
  PathRow,
  type PathSetting,
} from '@oxidal/design-system/widgets/path-row';

import { mixGains, type PathMix, pathMix } from '../../rigRoute';

/**
 * A silent path's gains are 0 and 0, which cannot carry its polarity or pan.
 * They are remembered here by path while the page is open, so a path taken to
 * 0 and raised again is still inverted and still panned.
 */
const silent = new Map<string, PathMix>();

const toDb = (gain: number) =>
  gain > 0 ? Math.max(PATH_OFF, 20 * Math.log10(gain)) : PATH_OFF;
const toGain = (db: number) => (db <= PATH_OFF ? 0 : 10 ** (db / 20));

/**
 * A path's level into its merge, set on both channels when released (7.26).
 * Live and unsaved until Save, like every other control.
 * @see docs/interface.md
 */
export function PathLevel({
  id,
  path,
  left,
  right,
  maximum = 2,
  selected,
  disabled,
  onCommit,
  children,
}: {
  /** The path's merge and port, to remember its polarity and pan at level 0. */
  id?: string;
  path: number;
  /** The path's left and right merge gains. */
  left: number;
  right: number;
  /** The highest gain the device accepts. */
  maximum?: number;
  selected?: boolean;
  disabled: boolean;
  onCommit: (left: number, right: number) => Promise<void>;
  children?: ReactNode;
}) {
  // Shown until the device answers, then the device's own value again.
  const [sent, setSent] = useState<PathMix | null>(null);
  const latest = useRef<PathMix | null>(null);
  const read = pathMix(left, right);
  useEffect(() => {
    // A path heard again was set elsewhere: what was remembered is stale.
    if (id && read.level !== 0) silent.delete(id);
  }, [id, read.level]);
  const kept = id && read.level === 0 ? silent.get(id) : undefined;
  const mix = sent ?? (kept ? { ...kept, level: 0 } : read);
  const shown = toDb(mix.level);
  const commit = async (next: PathSetting) => {
    const to: PathMix = {
      pan: next.pan,
      invert: next.invert,
      // Keep the exact gain when only the pan or polarity changed.
      level: next.level === shown ? mix.level : toGain(next.level),
    };
    const [l, r] = mixGains(to);
    if (id && to.level === 0) silent.set(id, to);
    // A second move can come while the first is on its way: go on from that.
    const [fromLeft, fromRight] = sent ? mixGains(sent) : [left, right];
    setSent(to);
    latest.current = to;
    try {
      if (Math.abs(l - fromLeft) > 0.0001 || Math.abs(r - fromRight) > 0.0001)
        await onCommit(l, r);
    } finally {
      if (latest.current === to) setSent(null);
    }
  };
  const max = Math.floor(toDb(maximum) * 2) / 2;
  const steps = [
    ['−', `Lower path ${path} level`, { level: Math.max(PATH_OFF, shown - 1) }],
    ['+', `Raise path ${path} level`, { level: Math.min(max, shown + 1) }],
    ['L', `Pan path ${path} left`, { pan: Math.max(-1, mix.pan - 0.1) }],
    ['R', `Pan path ${path} right`, { pan: Math.min(1, mix.pan + 0.1) }],
  ] as const;
  const setting = { level: shown, pan: mix.pan, invert: mix.invert };
  return (
    <div className="min-w-0">
      <PathRow
        path={path}
        value={setting}
        max={max}
        selected={selected}
        disabled={disabled}
        onCommit={(next) => void commit(next)}
      >
        {children}
      </PathRow>
      {/* Step buttons for E-paper, where dragging is slow to redraw. */}
      <div className="hidden justify-end gap-1 [[data-display=epaper]_&]:flex">
        {steps.map(([sign, label, change]) => (
          <Button
            key={label}
            variant="outline"
            size="icon"
            aria-label={label}
            disabled={disabled}
            onClick={() => void commit({ ...setting, ...change })}
          >
            {sign}
          </Button>
        ))}
      </div>
    </div>
  );
}
