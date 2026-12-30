// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { CaretLeft, CaretRight, MagnifyingGlass } from '@phosphor-icons/react';
import { type ComponentProps, useState } from 'react';

import { Button } from '../components/ui/button';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../components/ui/collapsible';
import { Caption } from '../components/ui/text';
import { cn } from '../lib/cn';
import { ControllerSceneMode } from './controller-scene-mode';

const labels = {
  playing: 'Playing',
  ready: 'Ready',
  waiting: 'Not loaded',
  /** Waits its turn in a load that is running. */
  queued: 'Waiting',
  preparing: 'Preparing',
  failed: 'Unavailable',
};

export type GaplessEntry = {
  /** Stable bank identity, independent of list position and MIDI binding. */
  id: string;
  name: string;
  state: keyof typeof labels;
  reason?: string;
  scene?: string;
  binding?: string;
};

export function GaplessStatus({
  state,
  reason,
  compact,
}: Pick<GaplessEntry, 'state' | 'reason'> & { compact?: boolean }) {
  if (compact) return <>{labels[state]}</>;
  return (
    <span
      className={cn(
        'text-sm font-medium [overflow-wrap:anywhere] whitespace-normal',
        state === 'playing' && 'text-brand',
        state === 'failed' && 'text-danger-ink',
      )}
    >
      {labels[state]}{' '}
      {reason && <span className="font-normal"> · {reason}</span>}
    </span>
  );
}

// Screen pages are independent of the number of prepared rigs or switches.
const pageSize = 4;

/** Only a confirmed ready rig may be recalled. Playing always comes from the device. */
export function GaplessBank({
  entries,
  onRecall,
  disabled,
  collapsed,
  onCollapsedChange,
  nextSong,
  controllers,
  setup,
  className,
}: {
  entries: readonly GaplessEntry[];
  onRecall: (id: string) => void;
  disabled?: boolean;
  collapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
  nextSong?: string;
  controllers?: readonly {
    label: string;
    scenes: readonly string[];
    hint?: string;
    mode?: ComponentProps<typeof ControllerSceneMode>;
  }[];
  setup?: string;
  className?: string;
}) {
  const [page, setPage] = useState(0);
  const [query, setQuery] = useState('');
  const search = query.trim().toLowerCase();
  const results = search
    ? entries.filter((entry) =>
        [entry.name, entry.scene].some((value) =>
          value?.toLowerCase().includes(search),
        ),
      )
    : entries;
  const pages = Math.max(1, Math.ceil(results.length / pageSize));
  const current = Math.min(pages - 1, page);
  const start = current * pageSize;
  const ready = entries.filter((entry) => entry.state === 'ready').length;

  return (
    <Collapsible
      asChild
      defaultOpen
      open={collapsed === undefined ? undefined : !collapsed}
      onOpenChange={(open) => onCollapsedChange?.(!open)}
    >
      <section
        className={cn('@container min-w-0', className)}
        aria-label="Gapless Bank"
      >
        <CollapsibleTrigger className="flex-wrap gap-y-0">
          Gapless Bank{' '}
          <Caption as="span" className="font-normal tabular-nums">
            {entries.length} total · {ready} ready
          </Caption>
          {nextSong && (
            <Caption
              as="span"
              className="ml-auto min-w-0 truncate font-normal"
              title={nextSong}
            >
              Next · {nextSong}
            </Caption>
          )}
        </CollapsibleTrigger>
        <CollapsibleContent className="grid min-w-0 gap-2">
          {(entries.length > pageSize || query) && (
            <div className="flex min-w-0 flex-wrap items-center gap-1">
              <label className="flex min-w-0 flex-1 basis-32 items-center gap-2 rounded-lg border border-input px-2 focus-within:ring-2 focus-within:ring-ring">
                <MagnifyingGlass
                  aria-hidden="true"
                  className="size-4 shrink-0 text-muted-foreground"
                />
                <input
                  type="search"
                  aria-label="Search Gapless Bank"
                  placeholder="Find a rig or scene"
                  className="min-h-touch min-w-0 flex-1 bg-transparent text-sm placeholder:text-muted-foreground focus:outline-none"
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setPage(0);
                  }}
                />
              </label>
              {pages > 1 && (
                <div className="ml-auto flex items-center">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Previous bank page"
                    disabled={current === 0}
                    onClick={() => setPage(current - 1)}
                  >
                    <CaretLeft aria-hidden="true" />
                  </Button>
                  <Caption as="span" className="tabular-nums" role="status">
                    {current + 1} / {pages}
                  </Caption>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Next bank page"
                    disabled={current === pages - 1}
                    onClick={() => setPage(current + 1)}
                  >
                    <CaretRight aria-hidden="true" />
                  </Button>
                </div>
              )}
            </div>
          )}
          {results.length === 0 ? (
            <Caption role="status">
              {entries.length
                ? 'No matching rigs.'
                : 'Add rigs in Library → Gapless Bank.'}
            </Caption>
          ) : (
            <div className="grid min-w-0 gap-2 @2xs:grid-cols-2 @2xl:grid-cols-4">
              {results.slice(start, start + pageSize).map((entry) => {
                const playing = entry.state === 'playing';
                return (
                  <Button
                    key={entry.id}
                    type="button"
                    variant="outline"
                    aria-pressed={playing}
                    disabled={disabled || entry.state !== 'ready'}
                    onClick={() => onRecall(entry.id)}
                    title={entry.name}
                    className={cn(
                      'min-w-0 flex-col items-start gap-0.5 px-3 py-2 text-left [overflow-wrap:anywhere] whitespace-normal',
                      playing && 'border-brand bg-card disabled:opacity-100',
                      entry.state !== 'ready' &&
                        !playing &&
                        'border-dashed text-muted-foreground disabled:opacity-100',
                    )}
                  >
                    <span className="flex w-full min-w-0 items-baseline gap-2">
                      {entry.binding && (
                        <span className="max-w-[45%] shrink-0 font-mono [overflow-wrap:normal]">
                          {entry.binding}
                        </span>
                      )}{' '}
                      <span className="line-clamp-2 min-w-0">{entry.name}</span>
                    </span>{' '}
                    {entry.scene && <Caption as="span">{entry.scene}</Caption>}{' '}
                    <GaplessStatus state={entry.state} reason={entry.reason} />
                  </Button>
                );
              })}
            </div>
          )}
          {controllers?.map((controller, i) => (
            <div
              key={i}
              className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-1"
            >
              <div
                role="status"
                className="@container flex min-w-0 flex-1 basis-80 flex-wrap items-baseline gap-x-4 gap-y-1 text-sm"
              >
                <strong className="min-w-0 [overflow-wrap:anywhere]">
                  {controller.label}
                </strong>
                {!!controller.scenes.length && (
                  <div
                    role="group"
                    aria-label="Controller scene assignments"
                    className="grid min-w-0 flex-auto grid-cols-2 gap-x-3 gap-y-1 @lg:grid-cols-4"
                  >
                    {controller.scenes.map((scene) => (
                      <span
                        className="min-w-0 [overflow-wrap:anywhere]"
                        key={scene}
                      >
                        {scene}
                      </span>
                    ))}
                  </div>
                )}
                {controller.hint && (
                  <span className="text-muted-foreground">
                    {controller.hint}
                  </span>
                )}
              </div>
              {controller.mode && (
                <ControllerSceneMode
                  {...controller.mode}
                  disabled={disabled || controller.mode.disabled}
                />
              )}
            </div>
          ))}
          {setup && (
            <p role="status" className="text-sm">
              {setup}{' '}
              <a
                className="font-medium underline underline-offset-2"
                href="#settings/midi"
              >
                MIDI settings
              </a>
            </p>
          )}
          {entries.length > 0 &&
            entries.every((row) => row.state === 'waiting') && (
              <p className="text-sm">
                To load these rigs, choose{' '}
                <strong>Prepare &amp; restart audio</strong> in Library →
                Gapless Bank.
              </p>
            )}
        </CollapsibleContent>
      </section>
    </Collapsible>
  );
}
