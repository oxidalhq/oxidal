// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

/** The paper colours a note can take; quiet enough to sit beside the chain. */
export const NOTE_TONES = ['paper', 'sage', 'rose', 'sky'] as const;
export type NoteTone = (typeof NOTE_TONES)[number];

/** Room for a song's lyrics with chords; keeps a preset quick to load. */
export const NOTE_MAX_CHARS = 20000;

/** How many notes one preset keeps. */
export const NOTES_PER_PRESET = 100;

/** The paper colour of each tone, mixed into the card colour. */
export const NOTE_TONE_CLASS: Record<NoteTone, string> = {
  paper: 'bg-[color-mix(in_oklab,var(--color-card)_70%,oklch(0.95_0.06_95))]',
  sage: 'bg-[color-mix(in_oklab,var(--color-card)_70%,oklch(0.93_0.05_150))]',
  rose: 'bg-[color-mix(in_oklab,var(--color-card)_70%,oklch(0.93_0.05_20))]',
  sky: 'bg-[color-mix(in_oklab,var(--color-card)_70%,oklch(0.93_0.05_240))]',
};

// Notes made in this tab open ready for typing; notes loaded with a preset,
// including empty ones, open as they are drawn.
const fresh = new Set<string>();
/** A new note id whose note opens for typing the first time it is drawn. */
export function newNoteId(): string {
  const id = `note-${Date.now()}`;
  fresh.add(id);
  return id;
}
/** True once, for a note made with `newNoteId` in this tab. */
export function takeFreshNote(id: string): boolean {
  return fresh.delete(id);
}
