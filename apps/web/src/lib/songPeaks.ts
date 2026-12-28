// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { songPeaks } from '../api';

/** Bars in one piece of the picture. */
const BARS = 512;
/** The finest bar, in seconds. */
const FINEST = 0.001;
/** Enough for every zoom step of one song. */
const MOST_PIECES = 400;

/**
 * The waveform of one track, fetched in pieces as they come into view. Each
 * piece belongs to a zoom level that halves the time of a bar. Until a piece
 * arrives, a coarser one that covers the same time stands in for it.
 */
export function peakStore(
  asset: string,
  rate: number,
  duration: number,
  changed: () => void,
) {
  const coarsest = Math.max(
    0,
    Math.ceil(Math.log2(duration / (BARS * FINEST))),
  );
  const pieces = new Map<string, Uint8Array | null>();
  let running = 0;
  const waiting: [level: number, index: number][] = [];

  function next() {
    while (running < 2 && waiting.length) {
      // The newest view first; the player has moved on from the oldest.
      const [level, index] = waiting.pop()!;
      const bar = FINEST * 2 ** level;
      const from = Math.round(index * BARS * bar * rate);
      const end = Math.min(duration, (index + 1) * BARS * bar);
      const to = Math.round(end * rate);
      const count = Math.max(
        1,
        Math.min(BARS, Math.ceil((end - index * BARS * bar) / bar)),
      );
      const key = `${level}:${index}`;
      running += 1;
      songPeaks(asset, from, to, count)
        .then((got) => {
          pieces.set(key, Uint8Array.from(got.peaks));
          if (pieces.size > MOST_PIECES) {
            const oldest = [...pieces.keys()].find(
              (k) => !k.startsWith(`${coarsest}:`),
            );
            if (oldest) pieces.delete(oldest);
          }
          changed();
        })
        // Asked again when it comes into view the next time.
        .catch(() => pieces.delete(key))
        .finally(() => {
          running -= 1;
          next();
        });
    }
  }
  function want(level: number, index: number) {
    const key = `${level}:${index}`;
    if (pieces.has(key)) return;
    pieces.set(key, null);
    waiting.push([level, index]);
    // Never while React is drawing.
    queueMicrotask(next);
  }
  /** The height at a time, from this level or the nearest coarser one. */
  function height(time: number, level: number) {
    for (let at = level; at <= coarsest; at += 1) {
      const bar = Math.floor(time / (FINEST * 2 ** at) + 1e-6);
      const piece = pieces.get(`${at}:${Math.floor(bar / BARS)}`);
      if (piece) return piece[Math.min(piece.length - 1, bar % BARS)]! / 255;
    }
    return 0;
  }
  return {
    peaks(from: number, to: number, count: number) {
      const step = (to - from) / count;
      const level = Math.max(
        0,
        Math.min(coarsest, Math.floor(Math.log2(step / FINEST) + 1e-6)),
      );
      const bar = FINEST * 2 ** level;
      want(coarsest, 0);
      for (
        let i = Math.floor(from / (bar * BARS));
        i * bar * BARS < to && i * bar * BARS < duration;
        i += 1
      )
        want(level, i);
      return Array.from({ length: count }, (_, i) => {
        let most = 0;
        for (
          let t = from + i * step;
          t < from + (i + 1) * step - 1e-9;
          t += bar
        )
          most = Math.max(most, height(t, level));
        return most;
      });
    },
  };
}
