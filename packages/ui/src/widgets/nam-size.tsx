// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { Segment, SegmentedControl } from '../components/ui/segmented';
import { namSizeLabel } from '../lib/nam-size';

export function NamSize({
  name,
  size,
  display,
  locked,
  change,
  note,
}: {
  name: string;
  size: number;
  display?: string;
  locked: boolean;
  change: (value: number) => void;
  note?: string;
}) {
  const control = (
    <SegmentedControl
      size="sm"
      aria-label={'NAM size · ' + name}
      disabled={locked}
      value={String(size)}
      onValueChange={(next) => {
        if (!locked && next && Number(next) !== size) change(Number(next));
      }}
    >
      <Segment value="0">Lite</Segment>
      <Segment value="1">Full</Segment>
    </SegmentedControl>
  );
  const label =
    'NAM size' +
    (size !== 0 && size !== 1 ? ' · ' + namSizeLabel(size, display) : '');
  // With a note it is a settings row, like the switches it sits beside.
  if (note)
    return (
      <div className="flex min-h-11 min-w-0 items-center justify-between gap-3 rounded-md bg-muted/40 px-2.5 py-1">
        <span className="grid min-w-0">
          <span className="text-sm font-medium">{label}</span>
          <span className="text-xs text-muted-foreground">{note}</span>
        </span>
        {control}
      </div>
    );
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 text-xs">
      <span>{label}</span>
      {control}
    </div>
  );
}
