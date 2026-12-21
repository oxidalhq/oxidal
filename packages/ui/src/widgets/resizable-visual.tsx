// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { type ReactNode, useId, useRef, useState } from 'react';

import { Button } from '../components/ui/button';

/** Keep the editor mounted when its graph is collapsed or resized. */
export function ResizableVisual({ children }: { children: ReactNode }) {
  const id = useId();
  const [height, setHeight] = useState(192);
  const [collapsed, setCollapsed] = useState(false);
  const drag = useRef<{ y: number; height: number } | null>(null);
  const size = (value: number) => Math.min(560, Math.max(192, value));
  return (
    <div className="min-w-0" data-slot="resizable-visual">
      <div className="mb-1 flex justify-end gap-1">
        <Button
          size="sm"
          variant="ghost"
          aria-controls={id}
          aria-expanded={!collapsed}
          onClick={() => setCollapsed((value) => !value)}
        >
          {collapsed ? 'Show graph' : 'Hide graph'}
        </Button>
        {!collapsed && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setHeight(height >= 400 ? 192 : 400)}
          >
            {height >= 400 ? 'Compact graph' : 'Expand graph'}
          </Button>
        )}
      </div>
      <div id={id} style={{ display: collapsed ? 'none' : undefined }}>
        <div
          className="relative min-w-0 [&>*]:absolute [&>*]:inset-0 [&>*]:h-full"
          style={{ height }}
        >
          {children}
        </div>
        <div
          role="separator"
          tabIndex={0}
          aria-label="Graph height"
          aria-orientation="horizontal"
          aria-valuemin={192}
          aria-valuemax={560}
          aria-valuenow={height}
          aria-valuetext={`${height} pixels`}
          className="rounded flex h-6 cursor-row-resize touch-none items-center justify-center focus-visible:outline-2 focus-visible:outline-ring"
          onKeyDown={(event) => {
            if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
              event.preventDefault();
              setHeight((value) =>
                size(value + (event.key === 'ArrowDown' ? 24 : -24)),
              );
            } else if (event.key === 'Home' || event.key === 'End') {
              event.preventDefault();
              setHeight(event.key === 'Home' ? 192 : 560);
            }
          }}
          onPointerDown={(event) => {
            event.preventDefault();
            drag.current = { y: event.clientY, height };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (drag.current)
              setHeight(
                size(drag.current.height + event.clientY - drag.current.y),
              );
          }}
          onPointerUp={() => {
            drag.current = null;
          }}
          onPointerCancel={() => {
            if (drag.current) setHeight(drag.current.height);
            drag.current = null;
          }}
          onLostPointerCapture={() => {
            drag.current = null;
          }}
        >
          <span aria-hidden="true" className="h-1 w-8 rounded-full bg-border" />
        </div>
      </div>
    </div>
  );
}
