// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { type BlockReading, describeReading } from '../lib/block-readings';
import { cn } from '../lib/cn';

/** Focus cards have room for side-by-side values. List tiles share a column. */
export function BlockReadings({
  readings,
  compact = false,
}: {
  readings: readonly BlockReading[];
  compact?: boolean;
}) {
  return (
    <span
      data-slot="block-readings"
      className={cn(
        'grid w-full min-w-0 font-sans',
        compact
          ? 'gap-y-0.5 text-xs'
          : cn(
              'auto-cols-fr grid-flow-col',
              readings.length > 2 ? 'gap-x-1 text-xs' : 'gap-x-2 text-sm',
            ),
      )}
    >
      {readings.map((reading) => (
        <span
          key={reading.symbol}
          data-slot="block-reading"
          data-symbol={reading.symbol}
          data-varies={reading.varies || undefined}
          title={describeReading(reading)}
          className={cn(
            'grid min-w-0 items-center leading-tight',
            compact
              ? 'grid-cols-[minmax(0,1fr)_fit-content(65%)] gap-1'
              : 'gap-0.5',
          )}
        >
          <span className={cn('truncate', !compact && 'text-center text-xs')}>
            {reading.label}
          </span>
          <span
            data-slot={reading.varies ? 'scene-underline' : undefined}
            className={cn(
              'truncate font-mono tabular-nums',
              reading.varies &&
                'underline decoration-2 underline-offset-[2px] [text-decoration-skip-ink:none]',
            )}
            style={
              reading.varies
                ? { textDecorationColor: reading.sceneColour ?? 'currentColor' }
                : undefined
            }
          >
            {reading.value}
          </span>
        </span>
      ))}
    </span>
  );
}
