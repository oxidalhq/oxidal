// SPDX-FileCopyrightText: 2027 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useId } from 'react';

import { Segment, SegmentedControl } from '../components/ui/segmented';
import { type TunerSize, tunerSizes } from '../lib/tuner-sizes';

/**
 * How large the tuner is on a wide screen: one tap, kept without a Save button.
 * @see docs/audio.md#tuner
 */
export function TunerSizeControl({
  value,
  onValueChange,
}: {
  value: TunerSize;
  onValueChange: (size: TunerSize) => void;
}) {
  const label = useId();
  return (
    <div className="inline-flex items-center gap-2 text-sm">
      <span id={label}>Tuner size</span>
      <SegmentedControl
        aria-labelledby={label}
        value={value}
        onValueChange={(size) => onValueChange(size as TunerSize)}
      >
        {Object.keys(tunerSizes).map((size) => (
          <Segment key={size} value={size} className="flex-auto">
            {size}
          </Segment>
        ))}
      </SegmentedControl>
    </div>
  );
}
