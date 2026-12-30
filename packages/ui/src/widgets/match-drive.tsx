// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { Button } from '../components/ui/button';
import { Switch } from '../components/ui/switch';
import { type Drive, driveNote, signed } from '../lib/drive';

/**
 * Plays a capture at the input level it was recorded at. It stays off unless
 * the player turns it on, and says why when it cannot work.
 * @see docs/interface.md
 */
export function MatchDrive({
  name,
  drive,
  locked = false,
  onChange,
}: {
  name: string;
  drive: Drive;
  locked?: boolean;
  /** On or off. Turning it on again takes the newer interface level. */
  onChange: (on: boolean) => void;
}) {
  const { on, newer } = drive;
  // It can always be turned off, also where it could not be turned on.
  const can = on || (drive.recorded != null && !drive.several);
  return (
    <div
      data-slot="match-drive"
      className="flex min-h-11 min-w-0 items-center justify-between gap-3 rounded-md bg-muted/40 px-2.5 py-1"
    >
      <span className="grid min-w-0 gap-0.5">
        <span className="text-sm font-medium">Match original drive</span>
        <span className="text-xs text-muted-foreground">
          {driveNote(drive)}
        </span>
        {on && newer != null && (
          <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            Your interface is now set to {signed(newer)} dBu.
            <Button
              size="sm"
              variant="outline"
              disabled={locked}
              onClick={() => onChange(true)}
            >
              Use {signed(newer)} dBu
            </Button>
          </span>
        )}
      </span>
      <Switch
        aria-label={'Match original drive · ' + name}
        checked={on}
        disabled={locked || !can}
        onCheckedChange={onChange}
      />
    </div>
  );
}

/** On the block's card while it plays at the level it was recorded at. */
export function OriginalDrive() {
  return (
    <span
      data-slot="original-drive"
      title="Match original drive is on"
      className="pointer-events-none absolute -bottom-2 left-2 z-10 rounded-full border border-border bg-card px-1.5 font-sans text-2xs leading-4 font-semibold whitespace-nowrap text-foreground!"
    >
      Original drive
    </span>
  );
}
