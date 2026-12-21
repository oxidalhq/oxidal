// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  ArrowRight,
  CaretRight,
  Check,
  Footprints,
  Guitar,
  MusicNotes,
  Waveform,
  WifiHigh,
} from '@phosphor-icons/react';

import { Button } from '../components/ui/button';
import { Caption, Eyebrow } from '../components/ui/text';
import { cn } from '../lib/cn';

const STEPS = [
  {
    title: 'Put Oxidal on your Wi-Fi',
    icon: WifiHigh,
    why: 'Join a network or use the built-in hotspot.',
    route: 'settings/connections',
  },
  {
    title: 'Connect your audio interface',
    icon: Waveform,
    why: 'Choose your inputs, outputs and buffer size.',
    route: 'settings/audio',
  },
  {
    title: 'Set your input level',
    icon: Guitar,
    why: 'Play your loudest chord and check for clipping.',
    route: 'guitars',
  },
  {
    title: 'Pair your foot controller',
    icon: Footprints,
    why: 'Assign MIDI switches to rigs and scenes.',
    route: 'settings/midi',
  },
  {
    title: 'Get a tone',
    icon: MusicNotes,
    why: 'Try an Oxidal preset or load a TONE3000 capture.',
    route: 'library/oxidal',
  },
] as const;

/**
 * The first time Oxidal opens: five steps to a first sound, each saying why
 * it matters and where it lives afterwards. Wi-Fi is first, because without
 * it the device is only reachable on its own hotspot after a restart. Every
 * step can be skipped.
 */
export type FirstRunRoute = (typeof STEPS)[number]['route'];

export function FirstRun({
  onDone,
  onStep,
  done = [],
  wordmark = true,
}: {
  onDone?: () => void;
  /** Destination of the selected setup step. */
  onStep?: (route: FirstRunRoute) => void;
  /** Only show completion when the host has confirmed it. */
  done?: readonly FirstRunRoute[];
  /** Leave out where the page header already shows it. */
  wordmark?: boolean;
}) {
  return (
    <div className="mx-auto grid w-full max-w-6xl items-center gap-7 px-1 py-8 sm:px-page lg:min-h-[calc(100svh-8rem)] lg:grid-cols-[4fr_5fr] lg:gap-16">
      <div className="grid min-w-0 justify-items-start gap-4">
        {wordmark && (
          <img
            src="/brand/wordmark.svg"
            alt="Oxidal"
            className="mb-3 h-6 w-auto [[data-display=stage]_&]:invert"
          />
        )}
        <Eyebrow className="text-brand">Welcome to Oxidal</Eyebrow>
        <h1 className="m-0 font-serif text-[clamp(2.4rem,4vw,3.75rem)] leading-[1.05] font-semibold tracking-tight text-balance">
          Set up your rig.
        </h1>
        <p className="m-0 max-w-sm text-base leading-relaxed text-muted-foreground">
          Choose what you need, or go straight to the rig. You can return to
          this guide in Settings under Before you play.
        </p>
        <Button className="mt-1 gap-4 px-5" onClick={onDone}>
          Go to Rig <ArrowRight aria-hidden="true" />
        </Button>
        <Pedalboard />
      </div>
      <section aria-labelledby="steps-title" className="grid min-w-0 gap-3">
        <Eyebrow id="steps-title">Setup guide</Eyebrow>
        <ol className="m-0 grid list-none divide-y divide-border overflow-hidden rounded-xl border border-border bg-raised p-0">
          {STEPS.map(({ title, why, icon: Icon, route }) => {
            const finished = done.includes(route);
            return (
              <li key={route}>
                <button
                  type="button"
                  onClick={() => onStep?.(route)}
                  className="group grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-3 py-4 text-left hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:gap-4 sm:p-5"
                >
                  <span
                    className={cn(
                      'grid size-10 place-items-center rounded-lg border border-border bg-background group-hover:text-brand sm:size-12',
                      finished && 'text-brand',
                    )}
                  >
                    {finished ? (
                      <Check aria-hidden="true" className="size-6" />
                    ) : (
                      <Icon aria-hidden="true" className="size-6" />
                    )}
                  </span>
                  <span className="grid gap-1">
                    <span className="text-base leading-tight font-semibold">
                      <span className="sr-only">Open: </span>
                      {title}
                    </span>
                    <Caption as="span">
                      {finished ? 'Completed. ' : ''}
                      {why}
                    </Caption>
                  </span>
                  <CaretRight
                    className="size-4 text-muted-foreground group-hover:text-brand"
                    aria-hidden="true"
                  />
                </button>
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}

function Pedalboard() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 380 128"
      className="mt-4 hidden w-full max-w-sm lg:block"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
    >
      <path
        d="M0 70H36 M108 70C129 70 119 106 141 106S151 70 172 70 M244 70C264 70 250 30 271 30S276 70 292 70 M364 70H380"
        strokeLinecap="round"
      />
      {[36, 172, 292].map((x, i) => (
        <g key={x} transform={`translate(${x} ${[10, 19, 7][i]})`}>
          <rect width="72" height="99" y="4" rx="8" fill="currentColor" />
          <rect
            width="72"
            height="99"
            rx="8"
            className={i === 1 ? 'fill-brand' : 'fill-raised'}
          />
          <g
            stroke="currentColor"
            className={i === 1 ? 'text-brand-foreground' : ''}
          >
            {[16, 36, 56].map((cx, j) => (
              <g
                key={cx}
                transform={`translate(${cx} 18) rotate(${(j - i) * 40})`}
              >
                <circle r="6" />
                <path d="M0 0V-6" />
              </g>
            ))}
            <path
              d={
                [
                  'M17 47H27L32 37L40 54L45 47H55',
                  'M16 46Q21 32 26 46T36 46T46 46T56 46',
                  'M18 50V40H28V50H38V40H48V50H56',
                ][i]
              }
              strokeLinejoin="round"
            />
            <circle cx="36" cy="78" r="9" />
            <circle cx="36" cy="78" r="5" />
            <circle cx="57" cy="78" r="2" fill="currentColor" />
          </g>
        </g>
      ))}
    </svg>
  );
}
