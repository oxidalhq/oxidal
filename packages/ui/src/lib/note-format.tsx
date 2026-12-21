// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { ReactNode } from 'react';

/**
 * Light formatting for canvas notes, kept as plain-text markers so a note
 * copies, pastes and saves as text: **bold**, *italic*, __underline__ and
 * ~~struck through~~. Markers work within one line.
 */
export type NoteMark = 'bold' | 'italic' | 'underline' | 'strike';

export const NOTE_MARKS: Record<NoteMark, string> = {
  bold: '**',
  italic: '*',
  underline: '__',
  strike: '~~',
};

// Two-character markers are tried before the single asterisk.
const PATTERN =
  /\*\*(?=\S)(.+?)(?<=\S)\*\*|__(?=\S)(.+?)(?<=\S)__|~~(?=\S)(.+?)(?<=\S)~~|\*(?=[^\s*])([^*\n]+?)(?<=\S)\*/;

/** The note's text without its markers, for names read aloud. */
export function plainNote(text: string): string {
  let out = text;
  for (;;) {
    const m = PATTERN.exec(out);
    if (!m) return out;
    const inner = m[1] ?? m[2] ?? m[3] ?? m[4] ?? '';
    out = out.slice(0, m.index) + inner + out.slice(m.index + m[0].length);
  }
}

/** The note's text with its markers drawn as formatting. */
export function formatNote(text: string, key = 'n'): ReactNode[] {
  const out: ReactNode[] = [];
  let rest = text;
  let i = 0;
  while (rest) {
    const m = PATTERN.exec(rest);
    if (!m) {
      out.push(rest);
      break;
    }
    if (m.index) out.push(rest.slice(0, m.index));
    const k = `${key}-${i++}`;
    const [, bold, underline, strike, italic] = m;
    if (bold !== undefined)
      out.push(<strong key={k}>{formatNote(bold, k)}</strong>);
    else if (underline !== undefined)
      out.push(
        <u key={k} className="underline-offset-2">
          {formatNote(underline, k)}
        </u>,
      );
    else if (strike !== undefined)
      out.push(<s key={k}>{formatNote(strike, k)}</s>);
    else out.push(<em key={k}>{formatNote(italic!, k)}</em>);
    rest = rest.slice(m.index + m[0].length);
  }
  return out;
}

/**
 * Wraps the selection in a mark, or removes the mark when the selection is
 * already wrapped. With nothing selected it leaves the cursor between a new
 * pair of markers.
 */
export function toggleMark(
  text: string,
  start: number,
  end: number,
  mark: NoteMark,
): { text: string; start: number; end: number } {
  const m = NOTE_MARKS[mark];
  const before = text.slice(0, start);
  const inside = text.slice(start, end);
  const after = text.slice(end);
  if (before.endsWith(m) && after.startsWith(m))
    return {
      text: before.slice(0, -m.length) + inside + after.slice(m.length),
      start: start - m.length,
      end: end - m.length,
    };
  return {
    text: before + m + inside + m + after,
    start: start + m.length,
    end: end + m.length,
  };
}
