// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { CSSProperties } from 'react';

import {
  LevelMeter,
  LevelMeterBar,
  LevelMeterChannel,
  LevelMeterChannels,
  LevelMeterHold,
  LevelMeterTrack,
} from '../focus/audiocn/level-meter';
import { cn } from '../lib/cn';

const FLOOR = -60;
const zones = [
  { fromDb: -Infinity, zone: 'ok' as const },
  { fromDb: -12, zone: 'warn' as const },
  { fromDb: -3, zone: 'clip' as const },
];
const colours = {
  '--meter-ok': 'var(--color-foreground)',
  '--meter-warn': 'var(--color-wire)',
  '--meter-clip': 'var(--color-brand)',
} as CSSProperties;

/**
 * One level standing at the edge of the rig, in the same blocks. A clip lights
 * the top of the bar.
 */
export function SegmentLane({
  label,
  value,
  clipped = false,
}: {
  label: string;
  /** Peak level in dBFS; null when there is no current reading. */
  value: number | null;
  clipped?: boolean;
}) {
  return (
    <LevelMeter
      aria-label={label}
      peakDb={value ?? -Infinity}
      minDb={FLOOR}
      maxDb={0}
      zones={zones}
      orientation="vertical"
      variant="segmented"
      data-clipped={clipped || undefined}
      style={{ ...colours, '--meter-thickness': '0.75rem' } as CSSProperties}
      className="h-full min-h-0"
    >
      <LevelMeterChannels>
        <LevelMeterChannel>
          <LevelMeterTrack className="rounded-sm">
            <LevelMeterBar />
            <LevelMeterHold />
            {clipped && (
              <span
                aria-hidden="true"
                className="absolute inset-x-0 top-0 h-1.5 bg-brand"
              />
            )}
          </LevelMeterTrack>
        </LevelMeterChannel>
      </LevelMeterChannels>
    </LevelMeter>
  );
}

/**
 * One level in a row, in blocks big enough to read at arm's length. The loudest
 * recent level stays marked for about a second. Give it each new reading; it
 * smooths the steps between them. Without a reading it is empty and shows a dash.
 */
export function SegmentMeter({
  label,
  value,
  className,
}: {
  label: string;
  /** Peak level in dBFS; undefined when there is no current reading. */
  value: number | undefined;
  className?: string;
}) {
  return (
    <div
      data-slot="segment-meter"
      className={cn(
        'grid grid-cols-[2.25rem_minmax(0,1fr)_5.5ch] items-center gap-2',
        className,
      )}
    >
      <span aria-hidden="true">{label}</span>
      <LevelMeter
        aria-label={label}
        peakDb={value ?? -Infinity}
        minDb={FLOOR}
        maxDb={0}
        zones={zones}
        variant="segmented"
        style={{ ...colours, '--meter-thickness': '1rem' } as CSSProperties}
      >
        <LevelMeterChannels>
          <LevelMeterChannel>
            <LevelMeterTrack className="rounded-sm">
              <LevelMeterBar />
              <LevelMeterHold />
            </LevelMeterTrack>
          </LevelMeterChannel>
        </LevelMeterChannels>
      </LevelMeter>
      <span
        aria-hidden="true"
        className={cn(
          'text-right tabular-nums',
          value !== undefined && value >= 0 && 'text-brand',
        )}
      >
        {value === undefined
          ? '—'
          : value >= 0
            ? 'Clip'
            : value <= FLOOR
              ? '−∞'
              : value.toFixed(1).replace('-', '−')}
      </span>
    </div>
  );
}
