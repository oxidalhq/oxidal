// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { MapTrifold, Microphone, NotePencil } from '@phosphor-icons/react';

import { Button } from '../components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '../components/ui/popover';
import { cn } from '../lib/cn';
import { formatNote, plainNote } from '../lib/note-format';
import type { CanvasNoteData } from './canvas-note';
import { NOTE_TONE_CLASS } from './canvas-note-state';

/**
 * The canvas notes where the Map is not drawn, such as the Tree: a quiet
 * button that lists them to read. Notes are placed and edited on the Map.
 * @see docs/interface.md
 */
export function CanvasNoteList({
  notes,
  onShowMap,
  className,
}: {
  notes: CanvasNoteData[];
  /** Switch to the Map, where notes are moved and edited. */
  onShowMap?: () => void;
  className?: string;
}) {
  if (!notes.length) return null;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className={cn('bg-card/90', className)}
          aria-label={`Notes · ${notes.length}`}
        >
          <NotePencil aria-hidden="true" />
          Notes · {notes.length}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        aria-label="Canvas notes"
        className="grid max-h-[70dvh] w-[min(22rem,92vw)] gap-2 overflow-auto"
      >
        <ul className="m-0 grid list-none gap-2 p-0">
          {notes.map((note) => (
            <li
              key={note.id}
              aria-label={'Note: ' + plainNote(note.text).split('\n')[0]}
              className={cn(
                'rounded-lg border border-border/70 p-2 text-sm wrap-anywhere whitespace-pre-wrap',
                NOTE_TONE_CLASS[note.tone],
                note.fixed && 'font-mono wrap-normal whitespace-pre',
              )}
            >
              {note.perform && (
                <Microphone
                  role="img"
                  aria-label="Shown on Perform"
                  className="float-right size-3.5 text-muted-foreground"
                />
              )}
              {note.text ? (
                formatNote(note.text)
              ) : (
                <span className="text-muted-foreground">Empty note</span>
              )}
            </li>
          ))}
        </ul>
        {onShowMap && (
          <Button variant="ghost" size="sm" onClick={onShowMap}>
            <MapTrifold aria-hidden="true" />
            Show on Map to move or edit
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}
