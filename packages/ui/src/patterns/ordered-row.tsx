// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { ReactNode } from 'react';

import type { useOrderedRows } from './ordered-rows';

/** Same handle, number, editable title and actions for songs and rigs. */
export function OrderedRow({
  sort,
  index,
  name,
  description,
  onEdit,
  actions,
  expanded,
  children,
}: {
  sort: ReturnType<typeof useOrderedRows>;
  index: number;
  name: string;
  description: ReactNode;
  onEdit: () => void;
  actions: ReactNode;
  expanded?: boolean;
  children?: ReactNode;
}) {
  return (
    <li
      {...sort.rowProps(
        index,
        'grid min-h-touch min-w-0 grid-cols-[auto_2rem_minmax(0,1fr)_auto] items-center gap-x-2 rounded-lg border border-border bg-card py-1.5 pr-3',
      )}
    >
      {sort.handle(index, name)}
      <span className="text-center font-mono text-md font-semibold tabular-nums">
        {index + 1}
      </span>
      <button
        type="button"
        onClick={onEdit}
        aria-expanded={expanded}
        className="grid min-w-0 gap-0.5 rounded-md py-1 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <span
          data-slot="ordered-row-name"
          title={name}
          className="line-clamp-2 text-md font-semibold [overflow-wrap:anywhere]"
        >
          {name}
        </span>{' '}
        <span className="truncate text-xs text-muted-foreground">
          {description}
        </span>
      </button>
      <span className="flex items-center gap-1">{actions}</span>
      {children}
    </li>
  );
}
