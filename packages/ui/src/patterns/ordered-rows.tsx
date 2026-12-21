// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { DotsSixVertical } from '@phosphor-icons/react';
import { type PointerEvent, useId, useRef, useState } from 'react';

import { cn } from '../lib/cn';
import { useFlip } from '../lib/use-flip';

/** Pointer and keyboard sorting shared by Set list and Gapless Bank.
 * Only mounted rows are targets, even on a later page of a long bank. */
export function useOrderedRows(
  keys: string[],
  disabled: boolean,
  move: (from: number, to: number) => void,
) {
  const hint = useId();
  const list = useRef<HTMLOListElement>(null);
  const order = keys.join('|');
  const flip = useFlip(list, order);
  const [drag, setDrag] = useState<{
    id: string;
    pointer: number;
    start: number;
    order: string;
    over: number;
  } | null>(null);
  const rows = useRef(new Map<string, HTMLLIElement>());
  function finish(commit: boolean) {
    if (!drag) return;
    const row = rows.current.get(drag.id);
    if (commit) flip.snapshot();
    if (row) row.style.translate = '';
    setDrag(null);
    const from = keys.indexOf(drag.id);
    if (
      commit &&
      !disabled &&
      drag.order === order &&
      from >= 0 &&
      from !== drag.over
    )
      move(from, drag.over);
  }
  function track(event: PointerEvent<HTMLOListElement>) {
    if (!drag || drag.pointer !== event.pointerId) return;
    if (disabled || drag.order !== order) {
      finish(false);
      return;
    }
    const row = rows.current.get(drag.id);
    if (!row) return;
    row.style.translate = `0 ${event.clientY - drag.start}px`;
    const from = keys.indexOf(drag.id);
    let over = from;
    for (const [key, node] of rows.current) {
      if (key === drag.id) continue;
      const index = keys.indexOf(key);
      const box = node.getBoundingClientRect();
      const middle = box.top + box.height / 2;
      if (index < from && event.clientY < middle) over = Math.min(over, index);
      if (index > from && event.clientY > middle) over = Math.max(over, index);
    }
    if (over !== drag.over) setDrag({ ...drag, over });
  }
  return {
    hint,
    listProps: {
      ref: list,
      onPointerMove: track,
      onPointerUp: (e: PointerEvent) => {
        if (e.pointerId === drag?.pointer) finish(true);
      },
      onPointerCancel: (e: PointerEvent) => {
        if (e.pointerId === drag?.pointer) finish(false);
      },
      onLostPointerCapture: (e: PointerEvent) => {
        if (e.pointerId === drag?.pointer) finish(false);
      },
    },
    rowProps(index: number, className: string) {
      const id = keys[index]!;
      const dragging = drag?.id === id;
      const target = drag && !dragging && drag.over === index;
      return {
        ref: (el: HTMLLIElement | null) => {
          if (el) rows.current.set(id, el);
          else rows.current.delete(id);
        },
        'data-flip': id,
        'data-dragging': dragging || undefined,
        className: cn(
          'relative',
          className,
          dragging && 'z-10 rounded-lg bg-raised shadow-raised',
          target &&
            'before:absolute before:inset-x-0 before:h-0.5 before:bg-foreground',
          target &&
            (index < keys.indexOf(drag.id)
              ? 'before:-top-px'
              : 'before:-bottom-px'),
        ),
      };
    },
    handle(index: number, name: string) {
      return (
        <button
          type="button"
          aria-label={`Move ${name}, position ${index + 1} of ${keys.length}`}
          aria-describedby={hint}
          aria-disabled={disabled || undefined}
          onPointerDown={(event) => {
            if (disabled || drag || event.button !== 0 || !event.isPrimary)
              return;
            event.currentTarget.setPointerCapture(event.pointerId);
            setDrag({
              id: keys[index]!,
              pointer: event.pointerId,
              start: event.clientY,
              order,
              over: index,
            });
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              finish(false);
              return;
            }
            if (
              disabled ||
              drag ||
              !['ArrowUp', 'ArrowDown'].includes(event.key)
            )
              return;
            event.preventDefault();
            const to = index + (event.key === 'ArrowUp' ? -1 : 1);
            if (to >= 0 && to < keys.length) move(index, to);
          }}
          className="inline-flex size-touch cursor-grab touch-none items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring active:cursor-grabbing"
        >
          <DotsSixVertical
            weight="bold"
            className="size-5"
            aria-hidden="true"
          />
        </button>
      );
    },
  };
}
