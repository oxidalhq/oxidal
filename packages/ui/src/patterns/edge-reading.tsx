// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { ReactNode } from 'react';

import { Button } from '../components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '../components/ui/popover';
import { Tooltip, TooltipProvider } from '../components/ui/tooltip';
import { useMedia } from '../lib/use-media';
import type { EdgeFigure } from './edge-lanes';

function explanation(f: EdgeFigure) {
  const high = f.attention;
  switch (f.label) {
    case 'Input':
      return high
        ? 'The input is close to clipping. Lower the gain on your audio interface.'
        : 'Guitar level entering the rig. Leave room below 0 dBFS for harder picking.';
    case 'Output':
      return f.value === 'Muted'
        ? 'The output is muted. Unmute it to hear the rig.'
        : f.value === 'Silent'
          ? f.title
          : high
            ? 'Output peaks are close to clipping. Lower the output level.'
            : 'Live output peaks. Leave room below 0 dBFS to avoid distortion.';
    case 'Scene trim':
      return 'The current scene’s output adjustment combines level matching and manual boosts.';
    case 'DSP':
      return (
        (high
          ? 'A recent audio block approached its deadline. Simplify the rig or increase the buffer.'
          : 'Processing time as a share of each audio buffer. Higher values leave less time for effects.') +
        (f.title?.includes('p95') ? ' ' + f.title : '')
      );
    case 'CPU':
      return (
        'Processor use across audio and background tasks.' +
        (high
          ? ' Pause background work if audio breaks up.'
          : ' DSP shows how close audio is to its deadline.')
      );
    case 'Temp':
      return high
        ? 'The device is running hot. Check airflow to prevent slowdowns.'
        : 'Processor temperature. Excessive heat can slow down audio processing.';
    case 'RAM':
      return (
        'Memory used by the system, loaded models and prepared rigs.' +
        (high ? ' Free memory by preparing fewer rigs.' : '')
      );
    case 'Clips':
      return high
        ? 'Signal peaks exceeded available headroom. Check input gain and output level.'
        : 'Detected signal overloads. Keep the count at zero to avoid clipping.';
    case 'Xruns':
      return (
        'Missed audio deadlines can cause clicks or gaps. ' +
        (high ? 'Try a larger buffer. ' : '') +
        (f.title ?? '')
      );
    case 'MIDI':
      return 'Controller connection and recent messages. ' + (f.title ?? '');
    default:
      return f.title;
  }
}

/** Keep hints available on hover, keyboard focus and touch. @see docs/interface.md */
export function EdgeReading({
  item,
  side,
  children,
  className,
}: {
  item: EdgeFigure;
  side: 'left' | 'right';
  children: ReactNode;
  className: string;
}) {
  const hint = explanation(item);
  const inward = side === 'left' ? 'right' : 'left';
  const touch = useMedia('(pointer: coarse)');
  // Beside a reading there is no room for a panel on a narrow screen.
  const narrow = useMedia('(max-width: 40rem)');
  const details = !item.onOpen || !!item.details || (touch && !!hint);
  const button = (
    <button
      type="button"
      className={className}
      onClick={details ? undefined : item.onOpen}
    >
      {children}
    </button>
  );
  if (!hint && !item.details)
    return item.onOpen ? button : <span className="block">{children}</span>;

  return (
    <TooltipProvider delayDuration={400}>
      <Popover>
        <Tooltip side={inward} content={hint} delayDuration={400}>
          {details ? <PopoverTrigger asChild>{button}</PopoverTrigger> : button}
        </Tooltip>
        {details && (
          <PopoverContent
            aria-label={item.label}
            side={narrow ? 'bottom' : inward}
            align="center"
            className="grid max-h-[var(--radix-popover-content-available-height)] gap-2 overflow-y-auto text-sm"
          >
            <strong>
              {item.label} · {item.value}
            </strong>
            <p>{hint}</p>
            {item.details}
            {item.onOpen && (
              <Button variant="outline" onClick={item.onOpen}>
                Open {item.label}
              </Button>
            )}
          </PopoverContent>
        )}
      </Popover>
    </TooltipProvider>
  );
}
