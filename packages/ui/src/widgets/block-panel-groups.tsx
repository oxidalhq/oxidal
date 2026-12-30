// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { ReactNode } from 'react';

import { cn } from '../lib/cn';

/**
 * The selected block's panel in Focus, for an effect or a capture. Who it is,
 * its switch and its actions are on one side; its graph and knobs share a
 * group on the other. The groups replace dividing lines. In one column the
 * knobs come first.
 * @see docs/interface.md
 */
export function BlockPanelGroups({
  identity,
  power,
  actions,
  scope,
  children,
  className,
}: {
  /** The picture, name and maker, and a capture's model list. */
  identity: ReactNode;
  /** The on and off switch, in a `BlockPower` row. */
  power?: ReactNode;
  actions: ReactNode;
  /** Which scenes the knobs change, in a preset with scenes. */
  scope?: ReactNode;
  /** The graph, knobs and settings. */
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      data-slot="block-panel-groups"
      className={cn(
        'grid min-w-0 gap-3 pt-3 @min-[570px]:grid-cols-2',
        className,
      )}
    >
      <div className="grid min-w-0 content-start gap-2">
        {identity}
        {power}
        <div className="flex flex-wrap gap-2">{actions}</div>
      </div>
      <div
        data-slot="block-panel-settings"
        className="order-first grid min-w-0 content-center gap-1 rounded-lg border border-border bg-background px-3 py-2 @min-[570px]:order-none"
      >
        {scope}
        {children}
      </div>
    </div>
  );
}

/** The block's switch in a row of its own, with its state in words. */
export function BlockPower({
  on,
  children,
}: {
  on: boolean;
  /** The switch, which carries its own name. */
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-1 text-sm font-medium">
      <span aria-hidden="true">{on ? 'Block on' : 'Bypassed'}</span>
      {children}
    </div>
  );
}
