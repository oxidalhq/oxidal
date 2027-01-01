// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  Minus,
  Plus,
  SlidersHorizontal,
  SpeakerHigh,
  SpeakerSlash,
} from '@phosphor-icons/react';
import { type ReactNode, useState } from 'react';

import { Button } from '../components/ui/button';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetHeader,
} from '../components/ui/sheet';

/** Volume in whole steps, large enough to hit without looking closely. */
export function LevelSteps({
  value,
  disabled,
  atMin,
  atMax,
  onStep,
}: {
  /** The level in words, such as "−6.0 dB". */
  value: string;
  disabled?: boolean;
  atMin?: boolean;
  atMax?: boolean;
  onStep: (direction: -1 | 1) => void;
}) {
  return (
    <div
      className="grid grid-cols-[1fr_auto_1fr] items-center gap-3"
      role="group"
      aria-label="Master level"
    >
      <Button
        variant="outline"
        className="h-20 [&_svg]:size-7"
        aria-label="Turn down 1 dB"
        disabled={disabled || atMin}
        onClick={() => onStep(-1)}
      >
        <Minus aria-hidden="true" />
      </Button>
      <output className="grid min-w-28 text-center">
        <span className="text-sm text-muted-foreground">Master</span>
        <b className="font-mono text-2xl tabular-nums">{value}</b>
      </output>
      <Button
        variant="outline"
        className="h-20 [&_svg]:size-7"
        aria-label="Turn up 1 dB"
        disabled={disabled || atMax}
        onClick={() => onStep(1)}
      >
        <Plus aria-hidden="true" />
      </Button>
    </div>
  );
}

/** What a player changes between songs without leaving Gig Mode. */
export function GigSound({
  muted,
  busy,
  offline,
  level,
  eq,
  leaveEq = (go) => go(),
  onMute,
  onClose,
}: {
  muted: boolean;
  busy?: boolean;
  offline?: boolean;
  level: ReactNode;
  /** The Venue EQ editor. It opens here, because Gig Mode hides the docks. */
  eq: ReactNode;
  /** Asks first when the EQ has an unsaved edit. */
  leaveEq?: (go: () => void) => void;
  onMute: (muted: boolean) => void;
  onClose: () => void;
}) {
  const [mixing, setMixing] = useState(false);
  const change = (open: boolean) => {
    if (open) return;
    if (mixing) leaveEq(onClose);
    else onClose();
  };
  if (mixing)
    return (
      <Sheet open onOpenChange={change}>
        <SheetContent onOpenChange={change}>
          <SheetHeader
            title="Venue EQ"
            description="Main outputs and headphones. Not saved in presets."
            closeLabel="Close Venue EQ"
          />
          <SheetBody>{eq}</SheetBody>
        </SheetContent>
      </Sheet>
    );
  return (
    <Sheet open onOpenChange={change}>
      <SheetContent onOpenChange={change}>
        <SheetHeader
          title="Sound"
          description={
            offline
              ? 'Connection lost. Changes wait until Oxidal is back.'
              : 'For every preset. Not saved in presets.'
          }
        />
        <SheetBody>
          <div className="grid gap-3">
            {level}
            <Button
              variant={muted ? 'default' : 'outline'}
              // Muted is a warning, so it stays red.
              className="h-16 text-lg aria-[pressed=true]:border-primary aria-[pressed=true]:bg-primary aria-[pressed=true]:text-primary-foreground [&_svg]:size-6"
              aria-pressed={muted}
              disabled={busy || offline}
              onClick={() => onMute(!muted)}
            >
              {muted ? (
                <SpeakerSlash aria-hidden="true" />
              ) : (
                <SpeakerHigh aria-hidden="true" />
              )}
              {muted ? 'Muted · Tap to unmute' : 'Mute'}
            </Button>
            <Button
              variant="outline"
              className="h-16 text-lg [&_svg]:size-6"
              disabled={offline}
              onClick={() => setMixing(true)}
            >
              <SlidersHorizontal aria-hidden="true" />
              Venue EQ
            </Button>
          </div>
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
