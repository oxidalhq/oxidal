// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useState } from 'react';

import { MetronomePanel } from '../patterns/metronome';
import {
  defaultAccents,
  type MetronomeSettings,
} from '../patterns/metronome-model';

type Click = Pick<MetronomeSettings, 'bpm' | 'level'>;

/** The metronome, sharing its tempo, level and on/off with the player. */
export function RigMetronome({
  click,
  running,
  onClick,
  onRunning,
}: {
  click: Click;
  running: boolean;
  onClick: (next: Click) => void;
  onRunning: (running: boolean) => void;
}) {
  const [own, setOwn] = useState<Omit<MetronomeSettings, keyof Click>>({
    beats: 4,
    unit: 4,
    accents: defaultAccents(4, 4),
    subdivision: 'none',
    swing: 50,
    sound: 'beep',
    side: 'both',
    visualOnly: false,
    countIn: 0,
  });
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(
      () => setCount((n) => n + 1),
      60_000 / click.bpm,
    );
    return () => window.clearInterval(timer);
  }, [running, click.bpm]);
  return (
    <MetronomePanel
      settings={{ ...own, ...click }}
      onChange={({ bpm, level, ...rest }) => {
        setOwn(rest);
        if (bpm !== click.bpm || level !== click.level) onClick({ bpm, level });
      }}
      running={running}
      onToggle={() => {
        setCount(0);
        onRunning(!running);
      }}
      beat={count % own.beats}
      monoOutput={false}
      source="Song"
    />
  );
}
