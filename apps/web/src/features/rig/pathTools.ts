// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

/**
 * Turns what the device heard on each path of a split into changes: Align
 * paths sets delays and polarity, Match paths sets levels. Nothing here talks
 * to the device.
 * @see docs/interface.md
 */
import type { PathReading } from '../../generated/contract';

/** A path's left and right merge gains. */
export type Sides = readonly [number, number];

/** What Align paths or Match paths did last. */
export type PathNote = {
  note: string;
  split: string;
  /** The rig the note is about. A later version makes it stale. */
  revision?: string;
  /** Undo goes back one version, or puts these levels back. */
  undo?: 'version' | (Sides | null)[];
};

/** Two paths less alike than this are left alone: a shift would be a guess. */
const ALIKE = 0.5;
/** Half a sample at 48 kHz: below this nothing audible moves. */
const SAME_MS = 0.0105;
/** Nobody hears a smaller step in level. */
const SAME_DB = 0.5;

const loudest = ([l, r]: Sides) => Math.max(Math.abs(l), Math.abs(r));
const turned = ([l, r]: Sides) => l + r < 0;
const ms = (value: number) => `${value.toFixed(2)} ms`;
const list = (words: string[]) =>
  words.length < 2
    ? (words[0] ?? '')
    : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
const sentence = (text: string) => text[0]!.toUpperCase() + text.slice(1);
const ONE_PATH = 'Only one path plays here. Choose a scene that plays both.';

/** "Path 1 waits 0.15 ms", or nothing when no path is held back. */
export function heldText(delays: readonly number[] | undefined): string {
  const held = (delays ?? []).flatMap((d, i) =>
    d > 0 ? [`path ${i + 1} waits ${ms(d)}`] : [],
  );
  return held.length ? sentence(list(held)) : '';
}

export type AlignPlan = {
  /** The delay of each path in milliseconds, or null to change nothing. */
  change: { delays: number[]; flip: boolean[] } | null;
  note: string;
};

/** Path 1 is the reference. The latest path sets the time the others wait. */
export function alignPlan(
  heard: readonly PathReading[],
  gains: readonly Sides[],
  delays: readonly number[] = [],
): AlignPlan {
  const plays = heard.map(
    (path, i) => path.lufs != null && loudest(gains[i] ?? [0, 0]) > 0,
  );
  if (!plays[0] || plays.filter(Boolean).length < 2)
    return { change: null, note: ONE_PATH };
  const alike = heard.map((path, i) => plays[i]! && path.alike >= ALIKE);
  const strange = plays.flatMap((on, i) => (on && !alike[i] ? [i + 1] : []));
  const differs = strange.length
    ? `${sentence(list(strange.map((n) => `path ${n}`)))} ${
        strange.length > 1 ? 'sound' : 'sounds'
      } too different from path 1 to line up.`
    : '';
  if (alike.filter(Boolean).length < 2)
    return { change: null, note: `${differs} Nothing changed.` };
  const latest = Math.max(
    ...heard.flatMap((path, i) => (alike[i] ? [path.later_ms] : [])),
  );
  const next = heard.map((path, i) =>
    alike[i]
      ? Math.round((latest - path.later_ms) * 1e4) / 1e4
      : (delays[i] ?? 0),
  );
  const flip = heard.map(
    (path, i) =>
      i > 0 &&
      alike[i]! &&
      (turned(gains[i]!) !== turned(gains[0]!)) !== path.inverted,
  );
  const moved = next.some((d, i) => Math.abs(d - (delays[i] ?? 0)) > SAME_MS);
  if (!moved && !flip.some(Boolean))
    return {
      change: null,
      note: differs || 'These paths already line up.',
    };
  const flipped = flip.flatMap((on, i) => (on ? [`path ${i + 1}`] : []));
  const parts = [
    flipped.length ? `Flipped ${list(flipped)}.` : '',
    // The saved delay has its own line beside this note.
    differs || 'The paths line up now.',
  ];
  return {
    change: {
      delays: moved ? next : heard.map((_, i) => delays[i] ?? 0),
      flip,
    },
    note: parts.filter(Boolean).join(' '),
  };
}

export type MatchPlan = {
  /** New gains by path; null leaves a path as it is. */
  change: (Sides | null)[] | null;
  note: string;
};

/** The louder paths come down to the quietest one. Pan and polarity stay. */
export function matchPlan(
  heard: readonly PathReading[],
  gains: readonly Sides[],
): MatchPlan {
  const level = heard.map((path, i) => {
    const gain = loudest(gains[i] ?? [0, 0]);
    return path.lufs == null || gain === 0
      ? null
      : path.lufs + 20 * Math.log10(gain);
  });
  const sounding = level.filter((v) => v !== null);
  if (sounding.length < 2) return { change: null, note: ONE_PATH };
  const quiet = Math.min(...sounding);
  const down = level.map((v) =>
    v !== null && v - quiet >= SAME_DB ? v - quiet : 0,
  );
  const named = down.flatMap((db, i) =>
    db ? [`path ${i + 1} down ${db.toFixed(1)} dB`] : [],
  );
  if (!named.length)
    return { change: null, note: 'These paths are already equally loud.' };
  return {
    change: down.map((db, i) => {
      const by = 10 ** (-db / 20);
      return db ? [gains[i]![0] * by, gains[i]![1] * by] : null;
    }),
    note: `Turned ${list(named)}. The paths are equally loud.`,
  };
}
