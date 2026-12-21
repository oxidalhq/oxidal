// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  CheckCircle,
  Lightning,
  MagnifyingGlass,
  Sliders,
  Users,
  X,
} from '@phosphor-icons/react';
import type { ReactNode } from 'react';

import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '../components/ui/popover';
import { Segment, SegmentedControl } from '../components/ui/segmented';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import { Toggle } from '../components/ui/toggle';

/** One filter that narrows a list: a label, its choices and the current one. */
export type SoundFilter = {
  id: string;
  label: string;
  /** The group it sits in inside the Filters panel. */
  group: string;
  value: string;
  options: [value: string, text: string][];
};

/** A yes-or-no filter, kept in view as a pill. */
export type QuickFilter = {
  id: string;
  label: string;
  pressed: boolean;
  /** Which small icon goes with it. */
  kind?: 'ready' | 'band' | 'chug';
};

const ICONS: Record<NonNullable<QuickFilter['kind']>, ReactNode> = {
  ready: <CheckCircle aria-hidden="true" weight="bold" />,
  band: <Users aria-hidden="true" weight="bold" />,
  chug: <Lightning aria-hidden="true" weight="bold" />,
};

/** The pill size shared by the quick filters and the removable chips. */
const PILL =
  'h-6 gap-1 rounded-full px-2.5 text-xs font-medium [&_svg]:size-3.5';

/**
 * The Library › Oxidal sounds filters, redrawn. Nine dropdowns and three
 * switches in one wrapped row looked like a form; this works in layers:
 *
 * 1. One row: search, the three yes-or-no filters as pills, and a Filters
 *    button. On a phone the search takes the first row and the rest wrap.
 * 2. The Filters panel holds every other filter in labelled groups.
 * 3. Only when a panel filter is narrowing the list, a second row names it as
 *    a chip you can remove, so a filtered list is never mistaken for the
 *    whole one. Pills need no row: a dark pill is on.
 *
 * How the list is grouped is a view choice, not a filter, so it lives with
 * the count (see `SoundGroupBy`).
 */
export function SoundFilters({
  query,
  onQuery,
  filters,
  onFilter,
  quick,
  onQuick,
  onClear,
}: {
  query: string;
  onQuery: (query: string) => void;
  filters: SoundFilter[];
  onFilter: (id: string, value: string) => void;
  quick: QuickFilter[];
  onQuick: (id: string, pressed: boolean) => void;
  onClear: () => void;
}) {
  const active = filters.filter((f) => f.value !== 'all');
  const groups = [...new Set(filters.map((f) => f.group))];
  const textFor = (f: SoundFilter) =>
    f.options.find(([value]) => value === f.value)?.[1] ?? f.value;
  return (
    <div data-slot="sound-filters" className="grid gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Search Oxidal sounds</span>
          <MagnifyingGlass
            aria-hidden="true"
            className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => onQuery(event.target.value)}
            placeholder="Search by name, style or era"
            className="min-h-touch w-full rounded-md border border-input bg-background pr-3 pl-9 text-sm focus-visible:outline-2 focus-visible:outline-ring"
          />
        </label>
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" className="shrink-0">
              <Sliders aria-hidden="true" />
              Filters
              {active.length > 0 && <Badge size="sm">{active.length}</Badge>}
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            className="grid max-h-[var(--radix-popover-content-available-height)] w-[min(34rem,calc(100vw-2rem))] gap-4 overflow-y-auto"
          >
            {groups.map((group) => (
              <fieldset key={group} className="m-0 grid gap-2 border-0 p-0">
                <legend className="mb-1 p-0 small-caps text-xs font-medium text-muted-foreground">
                  {group}
                </legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {filters
                    .filter((f) => f.group === group)
                    .map((f) => (
                      <label key={f.id} className="grid gap-1 text-sm">
                        {f.label}
                        <Select
                          value={f.value}
                          onValueChange={(value) => onFilter(f.id, value)}
                        >
                          <SelectTrigger
                            aria-label={f.label}
                            className={
                              f.value !== 'all'
                                ? 'h-control w-full border-foreground'
                                : 'h-control w-full'
                            }
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="all">Any</SelectItem>
                            {f.options.map(([value, text]) => (
                              <SelectItem key={value} value={value}>
                                {text}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </label>
                    ))}
                </div>
              </fieldset>
            ))}
            <div className="flex justify-end">
              <Button
                variant="ghost"
                size="sm"
                disabled={active.length === 0}
                onClick={onClear}
              >
                Reset filters
              </Button>
            </div>
          </PopoverContent>
        </Popover>
      </div>
      <div
        role="group"
        aria-label="Quick filters"
        className="flex flex-wrap items-center gap-1.5"
      >
        {quick.map((q) => (
          <Toggle
            key={q.id}
            size="xs"
            className={PILL}
            pressed={q.pressed}
            onPressedChange={(on) => onQuick(q.id, on)}
          >
            {q.kind && ICONS[q.kind]}
            {q.label}
          </Toggle>
        ))}
      </div>

      {active.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="small-caps text-xs text-muted-foreground">
            Narrowed by
          </span>
          <ul
            aria-label="Active filters"
            className="m-0 flex list-none flex-wrap items-center gap-1.5 p-0"
          >
            {active.map((f) => (
              <li key={f.id}>
                <Button
                  size="xs"
                  variant="outline"
                  className={`${PILL} bg-accent`}
                  onClick={() => onFilter(f.id, 'all')}
                >
                  <span className="sr-only">Remove filter</span>{' '}
                  <span className="text-muted-foreground">{f.label}</span>{' '}
                  {textFor(f)}
                  <X aria-hidden="true" />
                </Button>
              </li>
            ))}
            <li>
              <Button
                size="xs"
                variant="ghost"
                className="h-6 rounded-full px-2 text-xs"
                onClick={onClear}
              >
                Clear all
              </Button>
            </li>
          </ul>
        </div>
      )}
    </div>
  );
}

/** How the list is grouped: a view choice that sits beside the count. */
export function SoundGroupBy({
  value,
  onValue,
}: {
  value: 'genre' | 'engine';
  onValue: (value: 'genre' | 'engine') => void;
}) {
  return (
    <SegmentedControl
      value={value}
      aria-label="Group by"
      onValueChange={(next) => {
        if (next === 'genre' || next === 'engine') onValue(next);
      }}
    >
      <Segment value="genre">Genre</Segment>
      <Segment value="engine">Engine</Segment>
    </SegmentedControl>
  );
}
