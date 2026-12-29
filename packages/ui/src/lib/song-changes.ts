// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

/**
 * What the rig and the song do from one moment on. Each change holds the whole
 * state, so jumping anywhere in the song always gives the same result.
 */
export type SongChange = {
  id: string;
  /** Seconds from the start of the song. */
  at: number;
  preset: string;
  scene: string;
  /** Keep the original version when splitting or moving a saved cue. */
  savedPreset?: { id: string; name: string; revision: string };
  morphTarget?: string;
  /** Parts of the track that make room: muted, or turned down by so many dB. */
  room: Record<string, 'mute' | number>;
  /** Nothing to play: the guitar is silent and the track plays every part. */
  rest: boolean;
  /** Seconds to blend from the part before. 0 is the shortest blend, not a cut. */
  fade: number;
};

export const inOrder = (changes: SongChange[]) =>
  [...changes].sort((a, b) => a.at - b.at);
/** The change in force at a time, or undefined before the first one. */
export const changeAt = (changes: SongChange[], time: number) =>
  inOrder(changes)
    .filter((change) => change.at <= time)
    .at(-1);

/** The shortest clip, in seconds. */
export const APART = 0.1;

/** To the millisecond, which hides the noise of adding fractions. */
export const toMs = (time: number) => Math.round(time * 1000) / 1000;

/** 3:00, or 3:00.250 when it is not a whole second. `exact` always shows it. */
export function fineTime(time: number, exact = false) {
  const ms = Math.round(time * 1000);
  const whole = Math.floor(ms / 1000);
  const text = `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
  return exact || ms % 1000
    ? `${text}.${String(ms % 1000).padStart(3, '0')}`
    : text;
}

/** Reads 3:00.25, 180.25 or 3:00. Undefined for anything else. */
export function readTime(text: string) {
  const parts = /^(?:(\d+):)?(\d+(?:[.,]\d+)?)$/.exec(text.trim());
  if (!parts) return undefined;
  return toMs(Number(parts[1] ?? 0) * 60 + Number(parts[2]!.replace(',', '.')));
}

/** The roundest step that a pointer can place at this zoom. */
export const stepFor = (pixelsPerSecond: number) =>
  [0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5].find(
    (step) => step * pixelsPerSecond >= 1,
  ) ?? 1;

/**
 * Gives one part of the song its own change. It starts as a copy of what plays
 * there now, and the song goes back to what it had when the part ends.
 */
export function changePart(
  changes: SongChange[],
  part: { from: number; to: number },
  duration: number,
  start: Pick<SongChange, 'preset' | 'scene'>,
  newId: () => string,
) {
  const all = changeAt(changes, 0)
    ? changes
    : [
        { ...start, id: newId(), at: 0, room: {}, rest: false, fade: 0 },
        ...changes,
      ];
  const id = newId();
  const kept = all.filter((c) => c.at < part.from || c.at >= part.to);
  const next = [
    ...kept,
    { ...changeAt(all, part.from)!, id, at: part.from, fade: 0 },
  ];
  const returns =
    part.to <= duration - APART &&
    !kept.some((c) => c.at >= part.to && c.at < part.to + APART);
  if (returns)
    next.push({
      ...changeAt(all, part.to)!,
      id: newId(),
      at: part.to,
      fade: 0,
    });
  return { id, changes: inOrder(next) };
}

/** Cuts the clip under a time in two equal sounds. Null where it is too tight. */
export function splitAt(changes: SongChange[], time: number, id: string) {
  const clip = changeAt(changes, time);
  if (!clip || changes.some((c) => Math.abs(c.at - time) < APART - 1e-9))
    return null;
  return inOrder([...changes, { ...clip, id, at: time, fade: 0 }]);
}

/** The clip before grows over the gap; for the first clip, the next one does. */
export function removeClip(changes: SongChange[], id: string) {
  const [first, ...rest] = inOrder(changes.filter((c) => c.id !== id));
  return first ? [{ ...first, at: 0 }, ...rest] : [];
}

const list = (parts: string[]) =>
  new Intl.ListFormat('en', { type: 'conjunction' }).format(
    parts.map((part) => part.toLowerCase()),
  );
export const quieter = (db: number) => `−${Math.abs(db)} dB`;
export function whoPlays(change?: Pick<SongChange, 'room' | 'rest'>) {
  if (change?.rest) return 'Your guitar is silent';
  const parts = Object.entries(change?.room ?? {});
  const muted = parts.filter(([, level]) => level === 'mute');
  const text = parts
    .filter(([, level]) => level !== 'mute')
    .map(([part, level]) => `${part.toLowerCase()} at ${quieter(+level)}`);
  if (muted.length) text.unshift(`You play ${list(muted.map(([p]) => p))}`);
  if (!text.length) return 'The track plays every part';
  const [first, ...rest] = text;
  return [first![0]!.toUpperCase() + first!.slice(1), ...rest].join(' · ');
}
