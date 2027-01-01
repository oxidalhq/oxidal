// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { ArrowsIn, ArrowsOut } from '@phosphor-icons/react';
import { useContext } from 'react';

import { Button } from '../components/ui/button';
import { cn } from '../lib/cn';
import { FullscreenContext } from '../lib/fullscreen';

/**
 * Hides the browser's address bar. Not drawn where the browser cannot.
 * `offClassName` applies only while full screen is off, so a narrow bar can
 * leave out the way in but never the way out.
 */
export function FullscreenButton({ offClassName }: { offClassName?: string }) {
  const fullscreen = useContext(FullscreenContext);
  if (!fullscreen?.toggle) return null;
  const label = fullscreen.on ? 'Exit full screen' : 'Full screen';
  return (
    <Button
      variant="ghost"
      size="icon"
      className={cn('shrink-0', !fullscreen.on && offClassName)}
      aria-label={label}
      title={label}
      onClick={fullscreen.toggle}
    >
      {fullscreen.on ? <ArrowsIn aria-hidden /> : <ArrowsOut aria-hidden />}
    </Button>
  );
}
