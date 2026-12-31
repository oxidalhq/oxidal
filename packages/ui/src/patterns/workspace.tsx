// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { CaretRight } from '@phosphor-icons/react';
import { type ReactNode, useContext, useEffect, useRef } from 'react';

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import { Description } from '../components/ui/text';
import { cn } from '../lib/cn';
import { CompactWorkspace } from '../lib/use-media';

export type Section = {
  id: string;
  label: string;
  icon?: ReactNode;
  description?: string;
};

/** A section directory on wide screens and a compact picker on phones. */
export function Workspace({
  sections,
  current,
  onSelect,
  title,
  label,
  showTitle = true,
  pickerAction,
  children,
  className,
}: {
  sections: readonly Section[];
  current: string;
  onSelect: (id: string) => void;
  title?: ReactNode;
  label: string;
  showTitle?: boolean;
  /** A small control beside the section picker, where the picker shows. */
  pickerAction?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const compact = useContext(CompactWorkspace);
  const titleId = `${label.toLowerCase()}-section-title`;
  const section = sections.find((s) => s.id === current);
  const root = useRef<HTMLDivElement>(null);
  const shown = useRef(current);
  // A newly chosen section starts at its top, whichever way it was opened.
  useEffect(() => {
    if (shown.current === current) return;
    shown.current = current;
    for (let e = root.current?.parentElement; e; e = e.parentElement) {
      const { overflowY } = getComputedStyle(e);
      if (/auto|scroll/.test(overflowY) && e.scrollHeight > e.clientHeight) {
        e.scrollTop = 0;
        return;
      }
    }
  }, [current]);
  return (
    <div
      ref={root}
      data-slot="workspace"
      className={cn(
        'grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 px-page',
        !compact && 'md:grid-cols-[13rem_minmax(0,1fr)] md:gap-8',
        className,
      )}
    >
      <div
        className={cn(
          'flex min-w-0 items-center gap-2 [&>[data-slot=select-trigger]]:min-w-0 [&>[data-slot=select-trigger]]:flex-1',
          !compact && 'md:hidden',
        )}
      >
        <Select value={current} onValueChange={onSelect}>
          <SelectTrigger aria-label={`${label} section`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {sections.map((s) => (
              <SelectItem key={s.id} value={s.id}>
                {s.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {pickerAction}
      </div>
      <nav
        aria-label={`${label} sections`}
        className={cn('hidden content-start gap-0.5', !compact && 'md:grid')}
      >
        {sections.map((s) => (
          <button
            key={s.id}
            type="button"
            aria-current={s.id === current ? 'page' : undefined}
            onClick={() => onSelect(s.id)}
            className="grid min-h-touch grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 rounded-lg px-3 text-left text-sm font-medium text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring aria-[current=page]:bg-foreground aria-[current=page]:text-background [&_svg]:size-4"
          >
            {s.icon ?? <span />}
            <span className="truncate">{s.label}</span>
            <CaretRight className="opacity-50 aria-[current=page]:opacity-100" />
          </button>
        ))}
      </nav>
      <section
        aria-labelledby={titleId}
        className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-5"
      >
        <h2
          id={titleId}
          data-library-detail
          className={cn(
            'm-0 font-display text-2xl font-semibold tracking-tight',
            // The picker already shows this name just above it.
            !showTitle || (compact && !title)
              ? 'sr-only'
              : !title && 'max-md:sr-only',
          )}
        >
          {title ?? section?.label}
        </h2>
        {section?.description && (
          <div data-library-detail>
            <Description>{section.description}</Description>
          </div>
        )}
        {children}
      </section>
    </div>
  );
}
