// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { ReactNode } from 'react';

import { cn } from '../lib/cn';
import type { EffectSummary } from '../lib/effect-summary';
import { BlockSummary } from './block-summary';

/**
 * Who a block is, at the top of its settings: a picture or its icon, then the
 * provider's mark, the name, the maker and what it is. A TONE3000 capture and
 * an LV2 effect use the same places, so a player looks for each in one spot.
 * @see docs/interface.md
 */
export function BlockIdentity({
  picture,
  icon,
  mark,
  title,
  summary,
  details,
  children,
  className,
}: {
  /** A photo or drawing of the gear. Without one, its icon takes the place. */
  picture?: ReactNode;
  icon?: ReactNode;
  mark?: ReactNode;
  title: string;
  /** What it does, in a line or two. */
  summary?: EffectSummary;
  /** What it is, such as "Reverb · LV2 · AGPL-3.0". */
  details: (string | null | undefined | false)[];
  /** The maker and its links. */
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div
      data-slot="block-identity"
      // Start at the top: a line that arrives later is added below, so the
      // name and picture never move.
      className={cn('flex min-w-0 items-start gap-3', className)}
    >
      {picture ?? (
        <span
          aria-hidden="true"
          className="grid size-20 shrink-0 place-items-center rounded-xl border border-border bg-muted text-muted-foreground @min-[570px]:size-28 [&_svg]:size-9 @min-[570px]:[&_svg]:size-12"
        >
          {icon}
        </span>
      )}
      <div className="grid min-w-0 content-start justify-items-start gap-1 text-xs wrap-anywhere">
        {mark}
        <strong className="text-sm">{title}</strong>
        {summary && <BlockSummary summary={summary} />}
        {children}
        <span className="text-muted-foreground">
          {details.filter(Boolean).join(' · ')}
        </span>
      </div>
    </div>
  );
}
