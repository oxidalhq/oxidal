// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { CaretRight } from '@phosphor-icons/react';
import type { ReactNode } from 'react';

import { cn } from '../lib/cn';

/** Cards side by side where they fit, one under another where they do not. */
export function ActionCards({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-2">
      {children}
    </div>
  );
}

/** Smaller tools under the cards. They wrap, so none is ever out of sight. */
export function ToolRow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex min-w-0 flex-wrap gap-1.5"
    >
      {children}
    </div>
  );
}

/** A button that opens a tool, with a picture and a line saying what it does. */
export function ActionCard({
  icon,
  title,
  value,
  active = false,
  children,
  className,
  ...props
}: Omit<React.ComponentProps<'button'>, 'value'> & {
  icon: ReactNode;
  title: string;
  /** Where the tool stands now, such as "67%". */
  value?: string;
  active?: boolean;
  /** What it does, in one short line. */
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      data-slot="action-card"
      className={cn(
        'grid min-h-14 min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 rounded-lg border border-border bg-card px-3 py-2 text-left hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50',
        active && 'border-brand',
        className,
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        className={cn(
          'grid size-9 place-items-center rounded-md bg-secondary [&_svg]:size-5',
          active && 'text-brand',
        )}
      >
        {icon}
      </span>
      <span className="grid min-w-0">
        <span className="flex items-baseline gap-2 text-sm font-semibold">
          {title}
          {value && (
            <span className="font-mono text-xs font-normal text-brand tabular-nums">
              {value}
            </span>
          )}
        </span>{' '}
        <span className="text-xs text-pretty text-muted-foreground">
          {children}
        </span>
      </span>
      <CaretRight aria-hidden="true" className="size-4 text-muted-foreground" />
    </button>
  );
}
