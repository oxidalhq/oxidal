// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useRef, useState } from 'react';

import type { CanvasNoteData } from '@oxidal/design-system/widgets/canvas-note';

import { type CanvasNotes, canvasNotes, saveCanvasNotes } from '../../api';
import { friendlyError } from '../../lib/friendlyError';

/** Typing pauses this long before a note is saved. */
const SAVE_AFTER = 600;

const toView = (notes: CanvasNotes['notes']): CanvasNoteData[] =>
  notes.map(({ w, h, ...note }) => ({
    ...note,
    w: w ?? undefined,
    h: h ?? undefined,
  }));

/**
 * The notes kept beside the playing preset. Edits show at once and save a
 * moment after the last change, never marking the preset unsaved. A save
 * that meets a newer set from another screen loads that set instead of
 * overwriting it.
 * @see docs/interface.md
 */
export function useCanvasNotes(revision: string | null | undefined) {
  const [notes, setNotes] = useState<CanvasNoteData[] | null>(null);
  const [error, setError] = useState('');
  const seen = useRef('');
  const pending = useRef<CanvasNoteData[] | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const saving = useRef(false);
  const showing = useRef(revision);

  useEffect(() => {
    showing.current = revision;
    window.clearTimeout(timer.current);
    pending.current = null;
    if (!revision) return;
    const controller = new AbortController();
    // Any failure, even one thrown before the request, reads as an error.
    Promise.resolve()
      .then(() => canvasNotes(revision, controller.signal))
      .then((read) => {
        seen.current = read.revision;
        setNotes(toView(read.notes));
        setError('');
      })
      .catch((cause) => {
        if (!controller.signal.aborted)
          setError(friendlyError(cause, 'read the notes'));
      });
    return () => controller.abort();
  }, [revision]);

  // Reads only refs, so a timer may call any render's copy.
  async function flush() {
    const next = pending.current;
    const revision = showing.current;
    if (!next || !revision || saving.current) return;
    pending.current = null;
    saving.current = true;
    try {
      const saved = await saveCanvasNotes(revision, {
        expected: seen.current,
        notes: next,
      });
      seen.current = saved.revision;
      setError('');
    } catch (cause) {
      // Another screen saved first, or Protect is on: show what is kept.
      setError(friendlyError(cause, 'save the notes'));
      if (showing.current === revision)
        await canvasNotes(revision)
          .then((read) => {
            seen.current = read.revision;
            setNotes(toView(read.notes));
          })
          .catch(() => {});
    } finally {
      saving.current = false;
      if (pending.current)
        timer.current = window.setTimeout(() => void flush(), SAVE_AFTER);
    }
  }

  useEffect(() => () => window.clearTimeout(timer.current), []);

  return {
    /** Null until the device has said which notes this preset has. */
    notes: revision ? notes : null,
    error,
    change: (next: CanvasNoteData[]) => {
      setNotes(next);
      pending.current = next;
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void flush(), SAVE_AFTER);
    },
  };
}
