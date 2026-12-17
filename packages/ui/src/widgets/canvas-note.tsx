import {
  DotsSixVertical,
  DotsThree,
  LinkSimple,
  LinkSimpleBreak,
  Microphone,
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
import { useRest } from '../lib/use-rest';
import { NOTE_TONES, NOTE_WIDTH, type NoteTone } from './canvas-note.data';

const TONE_NAMES: Record<NoteTone, string> = {
  paper: 'Paper',
  sage: 'Sage',
  rose: 'Rose',
  sky: 'Sky',
};

/**
 * A note on the rig canvas: a reminder, a riff, a lyric, a to-do. It is
 * saved with the preset, changes no sound, and stays off Perform unless
 * shown there. Pinned to a block it moves with that block; otherwise it
 * stays where it was put on the canvas.
 */
export type CanvasNoteData = {
  id: string;
  text: string;
  tone: NoteTone;
  /** Canvas position, or the offset from `block` when pinned to one. */
  x: number;
  y: number;
  /** The block it follows, by id. */
  block?: string;
  /** Shown on Perform too. */
  perform?: boolean;
};

const TONE_CLASS: Record<NoteTone, string> = {
  paper: 'bg-[color-mix(in_oklab,var(--color-card)_70%,oklch(0.95_0.06_95))]',
  sage: 'bg-[color-mix(in_oklab,var(--color-card)_70%,oklch(0.93_0.05_150))]',
  rose: 'bg-[color-mix(in_oklab,var(--color-card)_70%,oklch(0.93_0.05_20))]',
  sky: 'bg-[color-mix(in_oklab,var(--color-card)_70%,oklch(0.93_0.05_240))]',
};

/**
 * One note. Drag its grip to move it; press its text to edit, Escape or a
 * press outside to finish. Its ⋯ menu changes the colour, pins it to the
 * nearest block or frees it, shows it on Perform and removes it. Left alone
 * it rests like a dock, and the pointer coming near brings it back.
 * @see docs/interface.md
 */
export function CanvasNote({
  note,
  scale,
  editable,
  blockName,
  canPin,
  restAfter,
  onChange,
  onRemove,
  onPin,
}: {
  note: CanvasNoteData;
  /** The canvas zoom, so a drag follows the pointer at any zoom. */
  scale: number;
  editable: boolean;
  /** The name of the block it follows, when pinned. */
  blockName?: string;
  /** A block is near enough to pin to. */
  canPin?: boolean;
  restAfter?: number;
  onChange: (note: CanvasNoteData) => void;
  onRemove: () => void;
  onPin: (pin: boolean) => void;
}) {
  const [editing, setEditing] = useState(!note.text);
  const [draft, setDraft] = useState(note.text);
  const field = useRef<HTMLTextAreaElement>(null);
  const rest = useRest<HTMLDivElement>(!!restAfter && !editing, restAfter ?? 0);
  useEffect(() => {
    if (editing) field.current?.focus();
  }, [editing]);
  const finish = () => {
    setEditing(false);
    if (draft !== note.text) onChange({ ...note, text: draft.trim() });
  };
  const drag = (start: PointerEvent) => {
    if (!editable) return;
    start.stopPropagation();
    const target = start.currentTarget as HTMLElement;
    target.setPointerCapture(start.pointerId);
    const from = { x: start.clientX, y: start.clientY, nx: note.x, ny: note.y };
    const move = (e: globalThis.PointerEvent) =>
      onChange({
        ...note,
        x: from.nx + (e.clientX - from.x) / scale,
        y: from.ny + (e.clientY - from.y) / scale,
      });
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
  };
  return (
    <div
      {...rest}
      role="note"
      aria-label={note.text ? 'Note: ' + note.text.split('\n')[0] : 'New note'}
      data-slot="canvas-note"
      data-tone={note.tone}
      // A press on a note never pans the canvas underneath.
      onPointerDown={(e) => e.stopPropagation()}
      className={cn(
        'grid rounded-lg border border-border/70 text-foreground shadow-[0_6px_18px_rgb(0_0_0/0.08)]',
        TONE_CLASS[note.tone],
      )}
      style={{ width: NOTE_WIDTH }}
    >
      <div className="flex items-center gap-0.5 px-1 pt-1 text-muted-foreground [&_svg]:size-3.5">
        {editable && (
          <button
            type="button"
            aria-label="Move note"
            title="Drag to move"
            onPointerDown={drag}
            className="rounded grid size-6 cursor-grab touch-none place-items-center active:cursor-grabbing"
          >
            <DotsSixVertical />
          </button>
        )}
        <span className="min-w-0 flex-1 truncate small-caps text-2xs">
          {blockName ? (
            <span className="inline-flex items-center gap-1">
              <LinkSimple aria-hidden="true" />
              {blockName}
            </span>
          ) : (
            'Note'
          )}
          {note.perform && ' · on Perform'}
        </span>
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
              {note.block ? (
                <DropdownMenuItem onSelect={() => onPin(false)}>
                  <LinkSimpleBreak />
                  Unpin from {blockName ?? 'its block'}
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem
                  disabled={!canPin}
                  onSelect={() => onPin(true)}
                >
                  <LinkSimple />
                  Pin to the nearest block
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                onSelect={() => onChange({ ...note, perform: !note.perform })}
              >
                <Microphone />
                {note.perform ? 'Hide on Perform' : 'Show on Perform'}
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
        <textarea
          ref={field}
          aria-label="Note text"
          value={draft}
          rows={Math.min(8, Math.max(3, draft.split('\n').length + 1))}
          placeholder="A reminder, a riff, a lyric…"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={finish}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              finish();
            }
          }}
          className="rounded mx-2 mb-2 resize-none border border-border bg-background/70 p-1.5 text-sm outline-none focus-visible:outline-2 focus-visible:outline-ring"
        />
      ) : (
        <button
          type="button"
          disabled={!editable}
          onClick={() => {
            setDraft(note.text);
            setEditing(true);
          }}
          className="rounded mx-2 mb-2 min-h-8 px-1 py-0.5 text-left text-sm wrap-anywhere whitespace-pre-wrap outline-none focus-visible:outline-2 focus-visible:outline-ring enabled:hover:bg-background/40"
        >
          {note.text || (
            <span className="text-muted-foreground">Empty note</span>
          )}
        </button>
      )}
    </div>
  );
}
