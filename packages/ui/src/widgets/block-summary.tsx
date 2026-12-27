// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useRef, useState } from 'react';

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '../components/ui/popover';
import type { EffectSummary } from '../lib/effect-summary';

/**
 * What a block does, in two lines at most. When there is more to read, a mouse
 * shows all of it on hover, and a tap or the keyboard opens the same text.
 */
export function BlockSummary({ summary }: { summary: EffectSummary }) {
  const { short, full } = summary;
  const text = useRef<HTMLSpanElement>(null);
  const [cut, setCut] = useState(false);
  const [open, setOpen] = useState(false);
  // A click keeps the text open; hover alone closes it when the mouse leaves.
  const [kept, setKept] = useState(false);
  const timer = useRef(0);
  const soon = (next: boolean) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(next), next ? 300 : 150);
  };
  const change = (next: boolean) => {
    window.clearTimeout(timer.current);
    setOpen(next);
    setKept(next);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const more = cut || full !== short;
  useEffect(() => {
    const line = text.current;
    if (!line) return;
    const measure = () => setCut(line.scrollHeight > line.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(line);
    return () => observer.disconnect();
  }, [short, more]);

  const line = (
    <span ref={text} className="line-clamp-2">
      {short}
    </span>
  );
  if (!more) return line;
  const hover = {
    onPointerEnter: (event: React.PointerEvent) => {
      if (event.pointerType === 'mouse') soon(true);
    },
    onPointerLeave: (event: React.PointerEvent) => {
      if (event.pointerType === 'mouse' && !kept) soon(false);
    },
  };
  return (
    <Popover open={open} onOpenChange={change}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="flex items-center rounded-sm text-left underline decoration-wire decoration-dotted underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring [@media(pointer:coarse)]:min-h-touch"
          {...hover}
          onClick={(event) => {
            event.preventDefault();
            change(!kept);
          }}
        >
          {line}
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        aria-label="Full description"
        className="max-h-60 overflow-y-auto text-sm whitespace-pre-line"
        // Reading on hover leaves the keyboard where it was.
        onOpenAutoFocus={(event) => event.preventDefault()}
        {...hover}
      >
        {full}
      </PopoverContent>
    </Popover>
  );
}
