// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { Segment, SegmentedControl } from '../components/ui/segmented';
import { cn } from '../lib/cn';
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
  return (
    <div
      className={
        note
          ? 'rounded-lg border border-border bg-background/60 px-3 py-2'
          : undefined
      }
    >
      <div
        className={cn(
          'flex min-w-0 flex-wrap items-center text-xs',
          note ? 'gap-3' : 'justify-between gap-2',
        )}
      >
        <span>
          NAM size
          {size !== 0 && size !== 1 ? ' · ' + namSizeLabel(size, display) : ''}
        </span>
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
      </div>
      {note && (
        <p className="mt-1 mb-0 text-xs text-muted-foreground">{note}</p>
      )}
    </div>
  );
}
