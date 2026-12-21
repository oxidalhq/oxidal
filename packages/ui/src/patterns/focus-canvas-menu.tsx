// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { CornersOut, NotePencil, Plus, Rows } from '@phosphor-icons/react';
import { type DragEvent, type ReactNode, useState } from 'react';

import { Button } from '../components/ui/button';
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from '../components/ui/popover';

export function FocusCanvasMenu({
  children,
  onEmptyPreset,
  onFit,
  onTidy,
  onAddNote,
}: {
  children: ReactNode;
  onEmptyPreset?: () => void;
  /** Add a note where the menu was opened, given that screen point. */
  onAddNote?: (point: { x: number; y: number }) => void;
  onFit: () => void;
  onTidy: () => void;
}) {
  const [point, setPoint] = useState<{ x: number; y: number }>();
  function dismissForFiles(event: DragEvent) {
    if (event.dataTransfer.types.includes('Files')) setPoint(undefined);
  }
  function run(action: () => void) {
    setPoint(undefined);
    action();
  }
  return (
    <Popover
      open={!!point}
      onOpenChange={(open) => !open && setPoint(undefined)}
    >
      <div
        className="h-full"
        onContextMenu={(event) => {
          const target = event.target as Element;
          const canvas = target.closest('[data-slot="chain-canvas"]');
          if (
            !canvas ||
            target.closest('button, a, input, select, textarea') ||
            event.buttons & 1 ||
            canvas.hasAttribute('data-positioning') ||
            canvas.hasAttribute('data-reordering')
          )
            return;
          event.preventDefault();
          const rect = canvas.getBoundingClientRect();
          setPoint({
            x: event.clientX || rect.left + rect.width / 2,
            y: event.clientY || rect.top + rect.height / 2,
          });
        }}
        onDragEnterCapture={dismissForFiles}
      >
        {children}
        {point && (
          <PopoverAnchor
            aria-hidden="true"
            className="pointer-events-none fixed size-px"
            style={{ left: point.x, top: point.y }}
          />
        )}
      </div>
      {point && (
        <PopoverContent
          aria-label="Canvas shortcuts"
          onDragEnter={dismissForFiles}
          sideOffset={3}
          className="grid w-max min-w-44 gap-1 p-2 [&>button]:justify-start"
        >
          {onEmptyPreset && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => run(onEmptyPreset)}
            >
              <Plus aria-hidden="true" /> New empty preset
            </Button>
          )}
          {onAddNote && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                const at = point;
                run(() => onAddNote(at));
              }}
            >
              <NotePencil aria-hidden="true" /> Add note here
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => run(onFit)}>
            <CornersOut aria-hidden="true" /> Fit rig
          </Button>
          <Button variant="ghost" size="sm" onClick={() => run(onTidy)}>
            <Rows aria-hidden="true" /> Tidy layout
          </Button>
        </PopoverContent>
      )}
    </Popover>
  );
}
