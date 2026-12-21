// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { SongFormat } from './song';

/** A textarea reports offsets with CRLF counted as one character. @see docs/media.md#chord-sheets */
export function insertSection(
  source: string,
  format: SongFormat,
  title: string,
  start: number,
  end: number,
) {
  const name = title.trim();
  if (!name || /[\r\n{}[\]]/.test(name))
    return {
      error: 'Enter a section name without brackets or braces.',
    } as const;
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const offset = (index: number) => {
    let raw = 0;
    for (let i = 0; i < index && raw < source.length; i++)
      raw += source.startsWith('\r\n', raw) ? 2 : 1;
    return raw;
  };
  const selected = start !== end;
  const from = selected
    ? Math.max(
        source.startsWith('\ufeff') ? 1 : 0,
        start === 0 ? 0 : source.lastIndexOf('\n', offset(start) - 1) + 1,
      )
    : source.length;
  const after = selected ? source.indexOf('\n', offset(end) - 1) : -1;
  const to =
    after < 0 ? source.length : after - (source[after - 1] === '\r' ? 1 : 0);
  const before = source.slice(0, from);
  const words = source.slice(from, to);
  const part = /^chorus\b/i.test(name)
    ? 'chorus'
    : /^bridge\b/i.test(name)
      ? 'bridge'
      : 'verse';
  if (format === 'chordpro') {
    const markers = /^\s*\{\s*(start_of_\w+|end_of_\w+|so[cvbt]|eo[cvbt])\b/gim;
    const last = [...before.matchAll(markers)].at(-1)?.[1];
    if ((last && /^s/i.test(last)) || markers.test(words))
      return {
        error:
          'Select lyrics outside existing ChordPro sections, or close the open section first.',
      } as const;
  }
  const heading =
    format === 'markdown'
      ? '## ' + name
      : format === 'text'
        ? '[' + name + ']'
        : '{start_of_' + part + ': ' + name + '}';
  const prefix =
    before +
    (before && before !== '\ufeff' && !before.endsWith('\n') ? eol : '') +
    heading +
    eol;
  const tail = format === 'chordpro' ? eol + '{end_of_' + part + '}' : '';
  return {
    source: prefix + words + tail + source.slice(to),
    caret: (prefix + words).replace(/\r\n/g, '\n').length,
  } as const;
}
