// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import * as React from 'react';

import { cn } from '../../lib/cn';
import { useFloatingLayer } from '../../lib/overlay-layer';

/**
 * The name of an icon-only control, or a one-line hint. Appears on hover
 * and keyboard focus after 300 ms; never on touch alone (touch devices get
 * the label from `aria-label`, and anything important goes in the UI).
 * Never put actions or long text in a tooltip; that is a Popover.
 */
export const TooltipProvider = TooltipPrimitive.Provider;

export function Tooltip({
  content,
  side = 'top',
  children,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Root> & {
  content: React.ReactNode;
  side?: 'top' | 'right' | 'bottom' | 'left';
}) {
  const layer = useFloatingLayer();
  return (
    <TooltipPrimitive.Root delayDuration={300} {...props}>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side={side}
          sideOffset={6}
          className={cn(
            'max-w-64 rounded-md border border-border bg-raised px-2 py-1 text-xs text-foreground shadow-raised select-none',
            layer,
          )}
        >
          {content}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}
