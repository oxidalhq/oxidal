// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { ReactNode } from 'react';

import { MuteToggle, SoloToggle } from '../focus/audiocn/channel-toggle';
import {
  Fader,
  FaderRange,
  FaderThumb,
  FaderTrack,
  FaderValue,
} from '../focus/audiocn/fader';
import { cn } from '../lib/cn';
import { STEM_LABELS } from '../lib/stem-names';
import type { StemControls, StemRole } from './stem-strip';

/**
 * A song's stems side by side: level, Mute and Solo for each. Tap a value to
 * type it, and double-tap a fader for 0 dB. A stem that is not heard, by its
 * own mute or another's solo, is struck through.
 * @see docs/interface.md
 */
export function StemFaders({
  roles,
  stems,
  heard = () => true,
  min = -24,
  max = 6,
  disabled = false,
  extra,
  onChange,
  onCommit,
}: {
  roles: StemRole[];
  stems: Partial<Record<StemRole, StemControls>>;
  heard?: (role: StemRole) => boolean;
  min?: number;
  max?: number;
  disabled?: boolean;
  /** Something of its own under each stem, such as a download. */
  extra?: (role: StemRole) => ReactNode;
  onChange: (role: StemRole, next: StemControls) => void;
  /** A drag, key press or typed level is finished. */
  onCommit: () => void;
}) {
  return (
    <ul
      aria-label="Stem controls"
      data-slot="stem-faders"
      className="@container m-0 grid list-none auto-cols-fr grid-flow-col gap-1 p-0"
    >
      {roles.map((role) => {
        const name = STEM_LABELS[role];
        const stem = stems[role] ?? { level: 0, muted: false, solo: false };
        const silent = !heard(role);
        return (
          <li
            key={role}
            data-silent={silent || undefined}
            className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start justify-items-center gap-2"
          >
            <Fader
              aria-label={name + ' level'}
              orientation="vertical"
              className="h-44 w-full min-w-0 flex-col items-center"
              min={min}
              max={max}
              step={0.5}
              resetValue={0}
              disabled={disabled}
              format={(db) => db.toFixed(1)}
              value={stem.level}
              onValueChange={(level) => onChange(role, { ...stem, level })}
              onValueCommitted={onCommit}
            >
              <FaderValue
                editable
                className="min-h-touch w-full min-w-0 px-0 text-center"
              />
              <FaderTrack>
                <FaderRange />
                <FaderThumb />
              </FaderTrack>
            </Fader>
            <span
              className={cn(
                'max-w-full truncate text-xs font-semibold',
                silent && 'text-muted-foreground line-through',
              )}
            >
              {name}
            </span>
            <div className="grid justify-items-center gap-1 @xl:flex">
              <MuteToggle
                className="min-h-touch w-11 max-w-full data-pressed:bg-foreground data-pressed:text-background @xl:w-9"
                aria-label={'Mute ' + name}
                pressed={stem.muted}
                disabled={disabled}
                onPressedChange={(muted) => onChange(role, { ...stem, muted })}
              >
                M
              </MuteToggle>
              <SoloToggle
                className="min-h-touch w-11 max-w-full data-pressed:bg-brand data-pressed:text-primary-foreground @xl:w-9"
                aria-label={'Solo ' + name}
                pressed={stem.solo}
                disabled={disabled}
                onPressedChange={(solo) => onChange(role, { ...stem, solo })}
              >
                S
              </SoloToggle>
            </div>
            {extra?.(role)}
          </li>
        );
      })}
    </ul>
  );
}
