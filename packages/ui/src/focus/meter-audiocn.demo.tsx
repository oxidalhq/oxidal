// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { type CSSProperties, useEffect, useState } from 'react';

import { createFrameEmitter } from './audiocn/frame-source';
import {
  LevelMeter,
  LevelMeterBar,
  LevelMeterChannel,
  LevelMeterChannels,
  LevelMeterHold,
  LevelMeterTrack,
} from './audiocn/level-meter';
import type { MeterFrame } from './audiocn/types';

const colours = {
  '--meter-ok': 'var(--color-foreground)',
  '--meter-warn': 'var(--color-wire)',
  '--meter-clip': 'var(--color-brand)',
} as CSSProperties;

/** A meter moving around one level. Storybook has no audio, so it is made up. */
export function SimulatedMeter({
  label,
  level,
  muted = false,
  orientation = 'vertical',
}: {
  label: string;
  /** The loudest it gets, in dBFS. */
  level: number;
  muted?: boolean;
  orientation?: 'vertical' | 'horizontal';
}) {
  const [source] = useState(() => createFrameEmitter<MeterFrame>());
  useEffect(() => {
    let tick = 0;
    const send = () => {
      tick += 1;
      const fall = (tick % 9) * 1.6 + 2 * (1 + Math.sin(tick / 7));
      const peakDb = muted ? -Infinity : level - fall;
      source.emit({ channels: [{ peakDb, rmsDb: peakDb - 9 }] });
    };
    send();
    const timer = window.setInterval(send, 60);
    return () => window.clearInterval(timer);
  }, [source, level, muted]);
  return (
    <LevelMeter
      aria-label={label + ', simulated'}
      source={source}
      orientation={orientation}
      variant="segmented"
      zones={[
        { fromDb: -Infinity, zone: 'ok' },
        { fromDb: -12, zone: 'warn' },
        { fromDb: -3, zone: 'clip' },
      ]}
      minDb={-60}
      maxDb={0}
      style={colours}
      className={orientation === 'vertical' ? 'h-full min-h-0' : undefined}
    >
      {orientation === 'horizontal' && (
        <span
          aria-hidden="true"
          className="small-caps text-sm font-medium text-muted-foreground"
        >
          {label}
        </span>
      )}
      <LevelMeterChannels>
        <LevelMeterChannel>
          <LevelMeterTrack>
            <LevelMeterBar />
            <LevelMeterHold />
          </LevelMeterTrack>
        </LevelMeterChannel>
      </LevelMeterChannels>
    </LevelMeter>
  );
}
