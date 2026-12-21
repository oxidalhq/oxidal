// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { Plus } from '@phosphor-icons/react';
import { type RefObject, useRef, useState } from 'react';

import { Button } from '../components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '../components/ui/popover';
import { Caption } from '../components/ui/text';
import type { SongFormat } from '../lib/song';
import { insertSection } from '../lib/song-sections';

/** Write ordinary section headings into the existing draft. @see docs/media.md#chord-sheets */
export function SongSectionEditor({
  editor,
  source,
  format,
  disabled,
  change,
}: {
  editor: RefObject<HTMLTextAreaElement | null>;
  source: string;
  format: SongFormat;
  disabled: boolean;
  change: (next: string) => void;
}) {
  const [open, show] = useState(false);
  const [name, setName] = useState('');
  const [selection, select] = useState([0, 0] as [number, number]);
  const [error, report] = useState('');
  const caret = useRef<number | null>(null);
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next && editor.current) {
          select([editor.current.selectionStart, editor.current.selectionEnd]);
          setName('');
          report('');
        }
        show(next);
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" disabled={disabled}>
          <Plus />
          Add section
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label="Add section"
        className="max-h-[var(--radix-popover-content-available-height)] w-80 overflow-y-auto"
        onCloseAutoFocus={(event) => {
          if (caret.current != null && editor.current) {
            event.preventDefault();
            const element = editor.current;
            element.focus();
            element.setSelectionRange(caret.current, caret.current);
            if (selection[0] === selection[1])
              element.scrollTo?.({ top: element.scrollHeight });
            caret.current = null;
          }
        }}
      >
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (disabled) return;
            const next = insertSection(source, format, name, ...selection);
            if (next.error !== undefined) {
              report(next.error);
              return;
            }
            caret.current = next.caret;
            change(next.source);
            show(false);
          }}
        >
          <label className="grid gap-1 text-sm font-medium">
            Section name
            <input
              value={name}
              maxLength={80}
              placeholder="Verse 1"
              onChange={(e) => {
                setName(e.target.value);
                report('');
              }}
              className="min-h-touch min-w-0 rounded-lg border border-input bg-background px-3"
            />
          </label>
          <div className="flex flex-wrap gap-1">
            {['Intro', 'Verse', 'Chorus', 'Bridge', 'Solo', 'Outro'].map(
              (part) => (
                <Button
                  type="button"
                  variant={name === part ? 'secondary' : 'outline'}
                  size="sm"
                  key={part}
                  onClick={() => {
                    setName(part);
                    report('');
                  }}
                >
                  {part}
                </Button>
              ),
            )}
          </div>
          <Caption>
            {selection[0] !== selection[1]
              ? 'Includes the full lines you selected.'
              : 'Adds a section at the end. To use existing lyrics, select them first.'}
          </Caption>
          {error && (
            <p className="text-sm text-brand" role="alert">
              {error}
            </p>
          )}
          <Button type="submit" disabled={!name.trim() || disabled}>
            Insert section
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}
