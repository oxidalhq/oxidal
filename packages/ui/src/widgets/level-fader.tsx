// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { SpeakerHigh } from '@phosphor-icons/react';

import {
  Fader,
  FaderRange,
  FaderThumb,
  FaderTrack,
  FaderValue,
} from '../focus/audiocn/fader';

/** One level in dB on a line: drag it, or tap the value to type one. */
export function LevelFader({
  label,
  value,
  min,
  max,
  step = 1,
  resetValue,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  resetValue: number;
  onChange: (value: number) => void;
}) {
  return (
    <Fader
      aria-label={label}
      className="min-h-touch min-w-0 flex-row items-center"
      min={min}
      max={max}
      step={step}
      resetValue={resetValue}
      value={value}
      onValueChange={onChange}
    >
      <SpeakerHigh aria-hidden className="shrink-0" />
      <FaderTrack>
        <FaderRange />
        <FaderThumb />
      </FaderTrack>
      <FaderValue editable className="min-h-touch shrink-0" />
    </Fader>
  );
}
