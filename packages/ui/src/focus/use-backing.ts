// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useState } from 'react';
const starts = [0, 48, 72, 216];
export function useBacking() {
  const [playing, play] = useState(true);
  const [loop, setLoop] = useState<number | null>(null);
  const [clock] = useState(() => {
    let time = 72;
    let start: number | null = null;
    const watchers = new Set<() => void>();
    return {
      read: () => time,
      subscribe: (fn: () => void) => {
        watchers.add(fn);
        return () => {
          watchers.delete(fn);
        };
      },
      loop: (at: number | null) => {
        start = at;
        if (at !== null) {
          time = at;
          watchers.forEach((fn) => fn());
        }
      },
      seek: (page: number) => {
        start = null;
        time = starts[page]!;
        watchers.forEach((fn) => fn());
      },
      tick: () => {
        time =
          start !== null && time + 1 >= start + 16 ? start : (time + 1) % 240;
        watchers.forEach((fn) => fn());
      },
    };
  });
  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(clock.tick, 1000);
    return () => clearInterval(timer);
  }, [playing, clock]);
  const [bpm, setBpm] = useState(120);
  const [click, setClick] = useState(true);
  const [level, setLevel] = useState(-12);
  const [reprise, setReprise] = useState(false);
  const [mixes, setMixes] = useState({
    main: [true, true, false],
    reprise: [false, true, true],
  });
  const entry = reprise ? 'reprise' : 'main';
  return {
    clock,
    loop,
    toggleLoop: (page: number) => {
      const value = loop === page ? null : page;
      setLoop(value);
      clock.loop(value === null ? null : starts[value]!);
    },
    bpm,
    setBpm,
    playing,
    play,
    click,
    setClick,
    level,
    setLevel,
    reprise,
    nextEntry: () => {
      setReprise(!reprise);
      setLoop(null);
      clock.seek(reprise ? 2 : 0);
    },
    stems: mixes[entry],
    setStems: (stems: boolean[]) => setMixes({ ...mixes, [entry]: stems }),
  };
}
