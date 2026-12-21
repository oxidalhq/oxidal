// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  DotsSixVertical,
  DotsThree,
  Microphone,
  TextAa,
  TextB,
  TextItalic,
  TextStrikethrough,
  TextUnderline,
  Trash,
} from '@phosphor-icons/react';
import { type PointerEvent, useEffect, useRef, useState } from 'react';

import { Button } from '../components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../components/ui/dropdown-menu';
import { cn } from '../lib/cn';
import {
  formatNote,
  type NoteMark,
  plainNote,
  toggleMark,
} from '../lib/note-format';
import { NOTE_WIDTH } from '../lib/note-space';
import { useRest } from '../lib/use-rest';
import {
  NOTE_MAX_CHARS,
  NOTE_TONE_CLASS as TONE_CLASS,
  NOTE_TONES,
  type NoteTone,
  takeFreshNote,
} from './canvas-note-state';

const MARKS: [NoteMark, string, string, typeof TextB][] = [
  ['bold', 'Bold', 'Meta+B', TextB],
  ['italic', 'Italic', 'Meta+I', TextItalic],
  ['underline', 'Underline', 'Meta+U', TextUnderline],
  ['strike', 'Strike through', 'Meta+Shift+X', TextStrikethrough],
];

const TONE_NAMES: Record<NoteTone, string> = {
  paper: 'Paper',
  sage: 'Sage',
  rose: 'Rose',
  sky: 'Sky',
};

/**
 * A note on the rig canvas: a reminder, a riff, a lyric, a to-do. It is
 * saved with the preset, changes no sound, and stays off Perform unless
 * shown there. It stays where it was put, apart from the chain.
 */
export type CanvasNoteData = {
  id: string;
  text: string;
  tone: NoteTone;
  /** Position on the canvas, in canvas units. */
  x: number;
  y: number;
  /** Size set by the player, in canvas units; otherwise it fits its text. */
  w?: number;
  h?: number;
  /** Shown on Perform too. */
  perform?: boolean;
  /** Fixed-width text, so chords stay above the words they belong to. */
  fixed?: boolean;
};

/**
 * One note. Drag its grip to move it; press its text to edit, Escape or a
 * press outside to finish. Its ⋯ menu changes the colour, shows it on
 * Perform and removes it. Left alone
 * it rests like a dock, and the pointer coming near brings it back.
 * @see docs/interface.md
 */
export function CanvasNote({
  note,
  scale,
  readable,
  editable,
  restAfter,
  onChange,
  onRemove,
}: {
  note: CanvasNoteData;
  /** The canvas zoom, so a drag follows the pointer at any zoom. */
  scale: number;
  /** How much larger than the canvas zoom the note is drawn, to stay legible. */
  readable?: number;
  editable: boolean;
  restAfter?: number;
  onChange: (note: CanvasNoteData) => void;
  onRemove: () => void;
}) {
  const [editing, setEditing] = useState(() => takeFreshNote(note.id));
  const [draft, setDraft] = useState(note.text);
  const field = useRef<HTMLTextAreaElement>(null);
  const rest = useRest<HTMLDivElement>(!!restAfter && !editing, restAfter ?? 0);
  useEffect(() => {
    if (editing) field.current?.focus();
  }, [editing]);
  const finish = () => {
    setEditing(false);
    // A note left empty is not kept.
    if (!draft.trim()) {
      onRemove();
      return;
    }
    if (draft !== note.text) onChange({ ...note, text: draft.trim() });
  };
  const mark = (kind: NoteMark) => {
    const el = field.current;
    if (!el) return;
    const next = toggleMark(draft, el.selectionStart, el.selectionEnd, kind);
    if (next.text.length > NOTE_MAX_CHARS) return;
    setDraft(next.text);
    requestAnimationFrame(() => el.setSelectionRange(next.start, next.end));
  };
  const box = useRef<HTMLDivElement | null>(null);
  // Follow one pointer from a grip; `dx` and `dy` are in canvas units.
  const track =
    (
      apply: (dx: number, dy: number) => CanvasNoteData,
      per = scale,
      cursor: 'move' | 'nwse-resize' = 'move',
    ) =>
    (start: PointerEvent) => {
      if (!editable) return;
      start.stopPropagation();
      const target = start.currentTarget as HTMLElement;
      target.setPointerCapture(start.pointerId);
      // The whole page shows the drag cursor until the pointer is released,
      // so it does not flicker back when the pointer outruns the grip.
      const root = document.documentElement;
      root.dataset.pointerDrag = cursor;
      const move = (e: globalThis.PointerEvent) =>
        onChange(
          apply(
            (e.clientX - start.clientX) / per,
            (e.clientY - start.clientY) / per,
          ),
        );
      const up = () => {
        delete root.dataset.pointerDrag;
        target.removeEventListener('pointermove', move);
        target.removeEventListener('pointerup', up);
        target.removeEventListener('pointercancel', up);
      };
      target.addEventListener('pointermove', move);
      target.addEventListener('pointerup', up);
      target.addEventListener('pointercancel', up);
    };
  const drag = track((dx, dy) => ({ ...note, x: note.x + dx, y: note.y + dy }));
  const resize = (start: PointerEvent) => {
    // Start from the drawn size, so a note that grew with its text resizes
    // from where it is.
    const drawn = box.current?.getBoundingClientRect();
    const w = note.w ?? NOTE_WIDTH;
    // A note drawn larger than the canvas zoom resizes at its drawn scale.
    const drawnScale = scale * (readable ?? 1);
    const h = note.h ?? (drawn ? drawn.height / drawnScale : 96);
    track(
      (dx, dy) => ({
        ...note,
        // No upper limit: the canvas has room. Never small enough to lose.
        w: Math.round(Math.max(140, w + dx)),
        h: Math.round(Math.max(72, h + dy)),
      }),
      drawnScale,
      'nwse-resize',
    )(start);
  };
  return (
    <div
      {...rest}
      ref={(el) => {
        box.current = el;
        rest.ref(el);
      }}
      role="note"
      aria-label={
        note.text ? 'Note: ' + plainNote(note.text).split('\n')[0] : 'New note'
      }
      data-slot="canvas-note"
      data-tone={note.tone}
      // A press on a note never pans the canvas underneath.
      onPointerDown={(e) => e.stopPropagation()}
      className={cn(
        // Its own cursors: the canvas's hand never shows through a note.
        'relative grid cursor-default grid-rows-[auto_minmax(0,1fr)] rounded-lg border border-border/70 text-foreground shadow-[0_6px_18px_rgb(0_0_0/0.08)]',
        TONE_CLASS[note.tone],
      )}
      style={{ width: note.w ?? NOTE_WIDTH, height: note.h }}
    >
      <div
        // The whole header row moves the note, not just its grip; its own
        // buttons (the menu) keep their clicks.
        onPointerDown={(e) => {
          // Presses in the note's menu reach here through React's portal
          // bubbling; only a press on the header itself moves the note.
          if (!editable || !e.currentTarget.contains(e.target as Node)) return;
          const hit = (e.target as HTMLElement).closest('button');
          if (hit && hit.title !== 'Drag to move') return;
          drag(e);
        }}
        className={cn(
          'flex items-center gap-0.5 px-1 pt-1 text-foreground [&_svg]:size-3.5',
          editable && 'cursor-move touch-none',
        )}
      >
        {editable && (
          <button
            type="button"
            aria-label="Move note"
            title="Drag to move"
            className="rounded grid size-6 cursor-move touch-none place-items-center"
          >
            <DotsSixVertical />
          </button>
        )}
        <span className="min-w-0 flex-1 truncate small-caps text-2xs">
          Note
        </span>
        {note.perform && (
          <Microphone
            role="img"
            aria-label="Shown on Perform"
            className="shrink-0"
          >
            <title>Shown on Perform</title>
          </Microphone>
        )}
        {editable && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-xs" aria-label="Note options">
                <DotsThree />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>Colour</DropdownMenuLabel>
              {NOTE_TONES.map((tone) => (
                <DropdownMenuItem
                  key={tone}
                  onSelect={() => onChange({ ...note, tone })}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'size-3 rounded-full border border-border',
                      TONE_CLASS[tone],
                    )}
                  />
                  {TONE_NAMES[tone]}
                  {note.tone === tone && ' ✓'}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => onChange({ ...note, perform: !note.perform })}
              >
                <Microphone />
                {note.perform ? 'Hide on Perform' : 'Show on Perform'}
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => onChange({ ...note, fixed: !note.fixed })}
              >
                <TextAa />
                {note.fixed ? 'Ordinary text' : 'Fixed-width text, for chords'}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem destructive onSelect={onRemove}>
                <Trash />
                Remove note
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {editing ? (
        <div
          className="grid min-h-0"
          // Editing ends when focus leaves the text and its format buttons.
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) finish();
          }}
        >
          <textarea
            ref={field}
            aria-label="Note text"
            value={draft}
            rows={Math.min(8, Math.max(3, draft.split('\n').length + 1))}
            placeholder="A reminder, a riff, a lyric…"
            maxLength={NOTE_MAX_CHARS}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                finish();
                return;
              }
              if (!(e.metaKey || e.ctrlKey)) return;
              const kind =
                e.shiftKey && e.key.toLowerCase() === 'x'
                  ? 'strike'
                  : !e.shiftKey &&
                    ({ b: 'bold', i: 'italic', u: 'underline' } as const)[
                      e.key.toLowerCase() as 'b' | 'i' | 'u'
                    ];
              if (kind) {
                e.preventDefault();
                mark(kind);
              }
            }}
            className={cn(
              'rounded mx-2 mb-2 min-h-0 resize-none border border-border bg-background/70 p-1.5 text-sm outline-none focus-visible:outline-2 focus-visible:outline-ring',
              note.fixed && 'font-mono whitespace-pre',
            )}
          />
          {/* While editing: four faint format buttons and the count. */}
          <div
            role="toolbar"
            aria-label="Format note"
            className="mx-2 -mt-1 mb-1.5 flex items-center gap-0.5 text-muted-foreground [&_svg]:size-3.5"
          >
            {MARKS.map(([kind, label, keys, Icon]) => (
              <button
                key={kind}
                type="button"
                aria-label={label}
                title={label}
                aria-keyshortcuts={keys}
                // Keep the text field focused, so editing does not end.
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => mark(kind)}
                className="rounded grid size-6 place-items-center opacity-60 outline-none hover:bg-background/50 hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring"
              >
                <Icon />
              </button>
            ))}
            <span
              role="status"
              className={cn(
                'ml-auto text-2xs tabular-nums',
                draft.length > NOTE_MAX_CHARS * 0.9 && 'text-foreground',
              )}
            >
              {draft.length >= NOTE_MAX_CHARS
                ? 'Full. Keep a whole song in the Songbook.'
                : `${draft.length.toLocaleString()} / ${NOTE_MAX_CHARS.toLocaleString()}`}
            </span>
          </div>
        </div>
      ) : (
        <button
          type="button"
          disabled={!editable}
          onClick={() => {
            setDraft(note.text);
            setEditing(true);
          }}
          className={cn(
            'rounded mx-2 mb-2 grid min-h-8 content-start overflow-auto px-1 py-0.5 text-left text-sm wrap-anywhere whitespace-pre-wrap outline-none focus-visible:outline-2 focus-visible:outline-ring enabled:cursor-text enabled:hover:bg-background/40',
            note.fixed && 'font-mono wrap-normal whitespace-pre',
          )}
        >
          {note.text ? (
            <span>{formatNote(note.text)}</span>
          ) : (
            <span className="text-muted-foreground">Empty note</span>
          )}
        </button>
      )}
      {editable && (
        <button
          type="button"
          aria-label="Resize note"
          title="Drag to resize"
          onPointerDown={resize}
          className="absolute right-0 bottom-0 size-4 cursor-nwse-resize touch-none rounded-br-lg bg-[linear-gradient(135deg,transparent_55%,var(--color-border)_55%,var(--color-border)_65%,transparent_65%,transparent_75%,var(--color-border)_75%,var(--color-border)_85%,transparent_85%)] opacity-60 hover:opacity-100"
        />
      )}
    </div>
  );
}
