// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import * as PopoverPrimitive from '@radix-ui/react-popover';
import * as React from 'react';

import { cn } from '../../lib/cn';
import { useFloatingLayer } from '../../lib/overlay-layer';

/**
 * A short choice or small form that keeps its context visible: add a block
 * between two others, pick a sort order, set a scene name. Anchored to its
 * trigger, raised, closes on outside tap and Escape. Up to a handful of
 * controls; more than that is a Sheet.
 */
export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;
export const PopoverAnchor = PopoverPrimitive.Anchor;
export const PopoverClose = PopoverPrimitive.Close;

export function PopoverContent({
  className,
  align = 'start',
  sideOffset = 6,
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Content>) {
  const layer = useFloatingLayer();
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        data-slot="popover-content"
        align={align}
        sideOffset={sideOffset}
        collisionPadding={8}
        className={cn(
          'w-72 max-w-[calc(100vw-1rem)] rounded-lg border border-border bg-raised p-3 text-foreground shadow-raised outline-none [&>*]:min-w-0',
          layer,
          className,
        )}
        {...props}
      />
    </PopoverPrimitive.Portal>
  );
}
