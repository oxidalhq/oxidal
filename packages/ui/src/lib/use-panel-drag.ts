// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { type PointerEvent, useLayoutEffect, useRef, useState } from 'react';

export type PanelPosition = {
  x: number;
  y: number;
  width: number;
  maxHeight: string;
};

type Grab = {
  pointer: number;
  moved: boolean;
  dx: number;
  dy: number;
  width: number;
  maxHeight: string;
};

/** Keep the same point of the grip under the pointer when leaving a dock.
 * Measure the actual panel after folding, switching content or resizing. */
export function usePanelDrag(
  saved: PanelPosition | undefined,
  place: (position: PanelPosition, edge?: 'left' | 'right') => void,
  top: number,
  bottom: number,
) {
  const panel = useRef<HTMLDivElement>(null);
  const grab = useRef<Grab | null>(null);
  const [preview, setPreview] = useState<PanelPosition>();
  const position = preview ?? saved;
  const free = !!position;

  useLayoutEffect(() => {
    const el = panel.current;
    if (!free || !el) return;
    const measure = () => {
      el.style.setProperty(
        '--panel-height',
        el.getBoundingClientRect().height + 'px',
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el, { box: 'border-box' });
    return () => observer.disconnect();
  }, [free]);

  function release() {
    grab.current = null;
    setPreview(undefined);
  }

  function move(e: PointerEvent<HTMLSpanElement>) {
    const held = grab.current;
    const el = panel.current;
    if (!held || held.pointer !== e.pointerId || !el?.offsetParent) return;
    const box = el.offsetParent.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    const x = e.clientX - box.left;
    return {
      point: {
        x: Math.max(8, Math.min(box.width - rect.width - 8, x - held.dx)),
        y: Math.max(
          top,
          Math.min(
            box.height - rect.height - bottom,
            e.clientY - box.top - held.dy,
          ),
        ),
        width: held.width,
        maxHeight: held.maxHeight,
      },
      edge:
        x < 32
          ? ('left' as const)
          : x > box.width - 32
            ? ('right' as const)
            : undefined,
    };
  }

  return {
    panel,
    style: position
      ? {
          width: position.width,
          maxWidth: 'calc(100% - 16px)',
          maxHeight:
            position.maxHeight === 'none'
              ? undefined
              : `min(${position.maxHeight}, 100% - ${top + bottom}px)`,
          left: `clamp(8px, ${position.x}px, 100% - ${position.width + 8}px)`,
          top: `clamp(${top}px, ${position.y}px, 100% - var(--panel-height) - ${bottom}px)`,
        }
      : undefined,
    handle: {
      onPointerDown(e: PointerEvent<HTMLSpanElement>) {
        if (e.button !== 0 || !panel.current || grab.current) return;
        const rect = panel.current.getBoundingClientRect();
        grab.current = {
          pointer: e.pointerId,
          moved: false,
          dx: e.clientX - rect.left,
          dy: e.clientY - rect.top,
          width: rect.width,
          maxHeight:
            saved?.maxHeight ?? getComputedStyle(panel.current).maxHeight,
        };
        e.currentTarget.setPointerCapture(e.pointerId);
      },
      onPointerMove(e: PointerEvent<HTMLSpanElement>) {
        const next = move(e);
        if (!next || !grab.current) return;
        grab.current.moved = true;
        setPreview(next.point);
      },
      onPointerUp(e: PointerEvent<HTMLSpanElement>) {
        const next = move(e);
        if (grab.current?.moved && next) place(next.point, next.edge);
        if (grab.current?.pointer === e.pointerId) release();
      },
      onLostPointerCapture(e: PointerEvent<HTMLSpanElement>) {
        if (grab.current?.pointer === e.pointerId) release();
      },
    },
  };
}
