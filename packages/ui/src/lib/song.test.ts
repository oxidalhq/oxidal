// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import { formatOf, hasChords, isChordLine, parseSong } from './song';
import { insertSection } from './song-sections';

it('keeps every plain-text lyric when the Library supplies the title', () => {
  const song = parseSong(
    'My retained words\r\nSecond line',
    'text',
    'Saved title',
  );
  expect(song.title).toBe('Saved title');
  expect(song.lines).toEqual([
    { kind: 'text', text: 'My retained words' },
    { kind: 'text', text: 'Second line' },
  ]);
  expect(parseSong('Imported title\nFirst verse', 'text').title).toBe(
    'Imported title',
  );
});

it('shows a standalone matching title once and keeps a matching first lyric in its verse', () => {
  const verse = parseSong(
    'Night Drive\n\nVerse:\nFirst line',
    'text',
    'Night Drive',
  );
  expect(verse.lines[0]).toMatchObject({ kind: 'section', text: 'Verse' });
  expect(
    parseSong('Night Drive\nSecond line', 'text', 'Night Drive').lines[0],
  ).toEqual({ kind: 'text', text: 'Night Drive' });
});

it('reads ChordPro directives, sections, comments and inline chords', () => {
  const song = parseSong(
    [
      '{title: Harbour Lights}',
      '{artist: The Oxidals}',
      '{key: G}',
      '{tempo: 96}',
      '',
      '{start_of_verse}',
      '[G]Lamps along the [D]water',
      '{comment: softly}',
      '{start_of_chorus: Chorus 1}',
      'Hold on, [Em]hold [C]on',
    ].join('\n'),
    'chordpro',
  );
  expect(song).toMatchObject({
    title: 'Harbour Lights',
    artist: 'The Oxidals',
    key: 'G',
    tempo: 96,
  });
  expect(song.lines[0]).toEqual({ kind: 'section', text: 'Verse' });
  expect(song.lines[1]).toEqual({
    kind: 'lyric',
    parts: [
      { chord: 'G', text: 'Lamps along the ' },
      { chord: 'D', text: 'water' },
    ],
  });
  expect(song.lines[2]).toEqual({ kind: 'comment', text: 'softly' });
  expect(song.lines[3]).toEqual({ kind: 'section', text: 'Chorus 1' });
  expect(song.lines[4]).toEqual({
    kind: 'lyric',
    parts: [
      { chord: undefined, text: 'Hold on, ' },
      { chord: 'Em', text: 'hold ' },
      { chord: 'C', text: 'on' },
    ],
  });
});

it('reads plain text with chords over words and section labels', () => {
  const song = parseSong(
    'Night Drive\n\n[Verse]\nAm    F     C   G\nHeadlights on the hill\n\nChorus:\nF  G  Am\n',
    'text',
  );
  expect(song.title).toBe('Night Drive');
  expect(song.lines.map((l) => l.kind)).toEqual([
    'section',
    'chords',
    'text',
    'blank',
    'section',
    'chords',
  ]);
});

it('reads Markdown headings, metadata and notes', () => {
  const song = parseSong(
    '# Glass Room\n**Key**: Em\n\n## Verse\nEm  C\nWindows in the rain\n> let it ring\n',
    'markdown',
  );
  expect(song).toMatchObject({ title: 'Glass Room', key: 'Em' });
  expect(song.lines.map((l) => l.kind)).toEqual([
    'section',
    'chords',
    'text',
    'comment',
  ]);
});

it('tells chord lines from words and formats from file names', () => {
  expect(isChordLine('G  D/F#  Em7  Cadd9 | x2')).toBe(true);
  expect(isChordLine('Am I the one')).toBe(false);
  expect(isChordLine('A')).toBe(true);
  expect(formatOf('song.CHO')).toBe('chordpro');
  expect(formatOf('notes.md')).toBe('markdown');
  expect(formatOf('lyrics.txt')).toBe('text');
  expect(hasChords(parseSong('just words', 'text'))).toBe(false);
});

it.each(['chordpro', 'markdown', 'text'] as const)(
  'writes readable %s headings and leaves the caret ready for lyrics',
  (format) => {
    const added = insertSection('Intro words', format, 'Chorus', 3, 3);
    if ('error' in added) throw Error(added.error);
    const body =
      added.source.slice(0, added.caret) +
      'New words' +
      added.source.slice(added.caret);
    const lyric = (text: string) =>
      format === 'chordpro'
        ? { kind: 'lyric', parts: [{ text }] }
        : { kind: 'text', text };
    expect(parseSong(body, format, 'Song').lines).toEqual([
      lyric('Intro words'),
      { kind: 'section', text: 'Chorus' },
      lyric('New words'),
    ]);
  },
);
it('wraps full selected lines and preserves CRLF and untouched source', () => {
  const result = insertSection(
    'Top\r\nFirst\r\nSecond\r\nLast',
    'chordpro',
    'Bridge',
    6,
    17,
  );
  expect(result.source).toBe(
    'Top\r\n{start_of_bridge: Bridge}\r\nFirst\r\nSecond\r\n{end_of_bridge}\r\nLast',
  );
  expect(insertSection('\ufeffFirst\nLast', 'text', 'Part', 0, 2).source).toBe(
    '\ufeff[Part]\nFirst\nLast',
  );
});
it('avoids nested ChordPro blocks and invalid names', () => {
  expect(
    insertSection('{soc}\nHook\n{eoc}', 'chordpro', 'New', 6, 9).error,
  ).toBeTruthy();
  expect(insertSection('', 'text', 'Bad]name', 0, 0).error).toBeTruthy();
  expect(
    parseSong('{soc}\n{eoc}\n{sob}\n{eob}\n{songwriter: writer}', 'chordpro')
      .lines,
  ).toEqual([
    { kind: 'section', text: 'Chorus' },
    { kind: 'section', text: 'Bridge' },
  ]);
});
