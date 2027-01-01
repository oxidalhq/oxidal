// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { ArrowsIn, ArrowsOut, Moon, Sun } from '@phosphor-icons/react';
import { useContext, useId } from 'react';

import { Button } from '../components/ui/button';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetHeader,
  SheetTrigger,
} from '../components/ui/sheet';
import { cn } from '../lib/cn';
import { FullscreenContext } from '../lib/fullscreen';
import {
  type ScreenAwake,
  ScreenAwakeContext,
  wakeChoices,
  wakeMessages,
} from '../lib/screen-awake';

export function ScreenAwakeOptions({ awake }: { awake: ScreenAwake }) {
  const group = useId();
  return (
    <div className="grid gap-2">
      <div
        role="radiogroup"
        aria-label="Keep screen awake"
        className="grid gap-1"
      >
        {wakeChoices.map(([value, label, detail]) => (
          <label
            key={value}
            className="flex min-h-touch cursor-pointer items-center gap-3 rounded-lg p-2 hover:bg-muted has-checked:bg-muted"
          >
            <input
              type="radio"
              name={group}
              aria-label={label}
              aria-describedby={group + value}
              className="size-4 shrink-0 accent-foreground"
              checked={awake.mode === value}
              onChange={() => awake.change(value)}
            />
            <span className="grid gap-0.5">
              <strong>{label}</strong>
              <span
                id={group + value}
                className="text-sm text-muted-foreground"
              >
                {detail}
              </span>
            </span>
          </label>
        ))}
      </div>
      <p
        role="status"
        aria-label="Screen awake status"
        className="text-sm text-muted-foreground"
      >
        {wakeMessages[awake.status]}
      </p>
      {(awake.status === 'paused' || awake.status === 'denied') && (
        <Button
          size="sm"
          variant="outline"
          className="justify-self-start"
          onClick={awake.retry}
        >
          Retry keep-awake
        </Button>
      )}
    </div>
  );
}

/** Full screen, offered with keep-awake because a stage screen wants both. */
function FullscreenOption() {
  const fullscreen = useContext(FullscreenContext);
  if (!fullscreen) return null;
  if (!fullscreen.toggle)
    return (
      <p className="mt-4 text-sm text-muted-foreground">
        To hide the address bar, add Oxidal to the Home Screen from the
        browser’s Share or menu button, then open it from there.
      </p>
    );
  return (
    <Button
      variant="outline"
      className="mt-4 w-full"
      onClick={fullscreen.toggle}
    >
      {fullscreen.on ? <ArrowsIn aria-hidden /> : <ArrowsOut aria-hidden />}
      {fullscreen.on ? 'Exit full screen' : 'Full screen'}
    </Button>
  );
}

export function ScreenAwakeButton() {
  const awake = useContext(ScreenAwakeContext);
  if (!awake) return null;
  const { status } = awake;
  const warning =
    status === 'paused' || status === 'denied' || status === 'unavailable';
  const hint = wakeMessages[status];
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          // A very narrow capsule needs this room for the preset name.
          // Settings has the same choices.
          className={cn(
            'shrink-0 max-[400px]:in-data-[slot=floating-capsule]:hidden',
            warning && 'sm:in-[.gig-study]:w-auto sm:in-[.gig-study]:px-2',
          )}
          // A name holds the words on the button, for people who speak them.
          aria-label={
            warning
              ? 'Keep screen awake: Screen may sleep'
              : 'Keep screen awake'
          }
          aria-description={hint}
          title={hint}
          data-wake={status}
        >
          {warning ? (
            <>
              <Moon aria-hidden />
              <span className="hidden sm:in-[.gig-study]:inline">
                Screen may sleep
              </span>
            </>
          ) : (
            <Sun
              aria-hidden
              weight={status === 'active' ? 'fill' : 'regular'}
              className={
                status === 'requesting'
                  ? 'motion-safe:animate-pulse'
                  : undefined
              }
            />
          )}
        </Button>
      </SheetTrigger>
      <SheetContent>
        <SheetHeader
          title="Keep screen awake"
          description="Saved in this browser."
        />
        <SheetBody>
          <ScreenAwakeOptions awake={awake} />
          <FullscreenOption />
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
