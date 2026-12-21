// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { Info } from '@phosphor-icons/react';

import { Button } from '../components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '../components/ui/popover';
import { Segment, SegmentedControl } from '../components/ui/segmented';

/** A mode belongs to one MIDI input, independent of the rig or bank page. */
export function ControllerSceneMode({
  name,
  automatic,
  chocolate,
  disabled,
  onChange,
}: {
  name: string;
  automatic: boolean;
  chocolate?: boolean;
  disabled?: boolean;
  onChange: (automatic: boolean) => void;
}) {
  return (
    <div className="flex min-w-0 items-center gap-1">
      <SegmentedControl
        size="sm"
        aria-label={`Scene mode for ${name}`}
        value={automatic ? 'auto' : 'manual'}
        disabled={disabled}
        onValueChange={(value) => onChange(value === 'auto')}
      >
        <Segment value="manual" className="flex-auto px-2">
          Manual
        </Segment>
        <Segment value="auto" className="flex-auto px-2">
          Auto Scene
        </Segment>
      </SegmentedControl>
      <Popover>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`About Auto Scene for ${name}`}
          >
            <Info aria-hidden="true" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          aria-label={`Auto Scene for ${name}`}
          align="end"
          className="grid max-h-[var(--radix-popover-content-available-height)] w-80 gap-2 overflow-y-auto text-sm"
        >
          <p>
            <strong>Manual</strong>
            {chocolate
              ? ' uses page 01 for scenes and starts rigs on page 02.'
              : ' keeps the rig and scene switches you assigned.'}
          </p>
          <p>
            <strong>Auto Scene</strong>
            {chocolate
              ? ' starts rigs on page 01. Choose a rig with A–D, then use A–D on the same page for scenes 1–4.'
              : ' lets you choose a rig on this controller, then use the rig switches on that page for scenes. The first switch selects scene 1, the second selects scene 2, and so on.'}
          </p>
          <p>
            Select a scene. Press the same switch again to return to rigs.
            There’s no time limit.
            {chocolate
              ? ' Changing pages also returns the rig switches to normal.'
              : ' A rig program from another page switches back to rig selection.'}
          </p>
          <p className="text-muted-foreground">
            Rigs without scenes keep the rig switches active. Choosing a rig on
            screen or on another controller won’t start Auto Scene here.
          </p>
        </PopoverContent>
      </Popover>
    </div>
  );
}
