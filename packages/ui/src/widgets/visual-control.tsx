// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import * as React from 'react';

import { cn } from '../lib/cn';
import type { BlockControl } from './block-editor';
import { BlockVisual } from './block-visuals';
import type { BlockKind } from './chain';

type Axis = { control: string; log?: boolean };
type Handle = {
  id: string;
  label: string;
  x?: Axis;
  y?: Axis;
  /** A fixed position (0–1) on an axis the handle does not change. */
  at?: { x?: number; y?: number };
};

/** Which controls each drawing's handles move. Unknown controls are skipped. */
/** Bass, middle and treble, as the engine names them. */
const TONE = [
  { id: 'bass', label: 'Bass', y: { control: 'bass' }, at: { x: 0.15 } },
  { id: 'mid', label: 'Middle', y: { control: 'mid' }, at: { x: 0.5 } },
  { id: 'treble', label: 'Treble', y: { control: 'treble' }, at: { x: 0.8 } },
];

const HANDLES: Record<string, Handle[]> = {
  delay: [
    {
      id: 'taps',
      label: 'Time and feedback',
      x: { control: 'time', log: true },
      y: { control: 'feedback' },
    },
  ],
  reverb: [
    {
      id: 'tail',
      label: 'Decay and mix',
      x: { control: 'decay', log: true },
      y: { control: 'mix' },
    },
  ],
  amp: TONE,
  cab: TONE,
  capture: TONE,
  drive: [
    {
      id: 'drive',
      label: 'Drive and tone',
      x: { control: 'tone' },
      y: { control: 'drive' },
    },
  ],
  gate: [
    {
      id: 'threshold',
      label: 'Threshold',
      y: { control: 'threshold' },
      at: { x: 0.85 },
    },
  ],
  mod: [
    {
      id: 'lfo',
      label: 'Rate and depth',
      x: { control: 'rate' },
      y: { control: 'depth' },
    },
  ],
};

function toUnit(control: BlockControl, log?: boolean) {
  if (control.max <= control.min) return 0;
  if (log && control.min > 0)
    return Math.min(
      1,
      Math.max(
        0,
        Math.log(Math.max(control.min, control.value) / control.min) /
          Math.log(control.max / control.min),
      ),
    );
  return Math.min(
    1,
    Math.max(0, (control.value - control.min) / (control.max - control.min)),
  );
}

function fromUnit(control: BlockControl, unit: number, log?: boolean) {
  const u = Math.min(1, Math.max(0, unit));
  const raw =
    log && control.min > 0
      ? control.min * Math.pow(control.max / control.min, u)
      : control.min + u * (control.max - control.min);
  const step = control.step ?? 0.1;
  return Math.min(
    control.max,
    Math.max(
      control.min,
      control.min + Math.round((raw - control.min) / step) * step,
    ),
  );
}

function format(control: BlockControl) {
  // Follow the step, but never show more digits than a reader can use:
  // 943 ms, 65.3 %, 8.55 s rather than 8.5459 s.
  const size = Math.abs(control.value);
  const precision = Math.min(
    size >= 100 ? 0 : size >= 10 ? 1 : 2,
    String(control.step ?? 0.1).split('.')[1]?.length ?? 0,
  );
  return `${control.label} ${Number(control.value.toFixed(precision))}${control.unit ? ` ${control.unit}` : ''}`;
}

/**
 * Labeled controls with keyboard and pointer adjustment. Capture and unknown
 * plugin parameters show their values on normalized vertical axes. Specialized
 * effect previews illustrate their settings, not a measured audio response.
 */
export function VisualControl({
  kind,
  role,
  controls,
  onControl,
  onCommit,
  singleAxisLabel,
  disabled = false,
  className,
}: {
  kind: BlockKind;
  role?: string;
  controls: BlockControl[];
  onControl: (control: string, value: number) => void;
  /** Distinguish a plot point from a slider with the same name beside it. */
  singleAxisLabel?: (label: string) => string;
  /** Preview a drawing drag locally and commit both axes together on release. */
  onCommit?: (controls: [string, number][]) => void;
  disabled?: boolean;
  className?: string;
}) {
  const box = React.useRef<HTMLDivElement>(null);
  const [drag, setDrag] = React.useState<{
    id: string;
    pointer: number;
    x: number;
    y: number;
    clientX: number;
    clientY: number;
    width: number;
    height: number;
    /** Each axis's value at the grab, kept while the pointer stays on it. */
    start: Record<string, number>;
  } | null>(null);
  const active = drag?.id;
  // Close control values would put their names on top of each other. Keep
  // the first label of any overlapping pair, and always the one being
  // adjusted; the others show when their point is hovered or focused.
  const spaceLabels = React.useEffectEvent(() => {
    const plot = box.current;
    if (!plot) return;
    const labels = [
      ...plot.querySelectorAll<HTMLElement>('[data-graph-label]'),
    ];
    for (const label of labels) delete label.dataset.crowded;
    const placed: DOMRect[] = [];
    const ordered = [
      ...labels.filter((label) => label.dataset.graphLabel === active),
      ...labels.filter((label) => label.dataset.graphLabel !== active),
    ];
    for (const label of ordered) {
      const r = label.getBoundingClientRect();
      if (!r.width) continue;
      const clash = placed.some(
        (p) =>
          r.left < p.right + 2 &&
          r.right > p.left - 2 &&
          r.top < p.bottom &&
          r.bottom > p.top,
      );
      if (clash) label.dataset.crowded = 'true';
      else placed.push(r);
    }
  });
  React.useLayoutEffect(() => {
    spaceLabels();
  });
  React.useEffect(() => {
    const plot = box.current;
    if (!plot || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => spaceLabels());
    observer.observe(plot);
    return () => observer.disconnect();
  }, []);
  const draftRef = React.useRef<[string, number][]>([]);
  const [draft, setDraft] = React.useState<Record<string, number>>({});
  const byId = Object.fromEntries(
    controls.map((c) => [c.id, { ...c, value: draft[c.id] ?? c.value }]),
  );
  // The illustrations use fixed drawing scales. Translate each live port's
  // range to that scale so a 0–100 depth or size does not leave the canvas.
  const drawingScale: Record<string, number> = {
    time: 2000,
    feedback: 100,
    mix: 100,
    decay: 12,
    size: 10,
    predelay: 500,
    rate: 10,
    depth: 10,
    drive: 10,
    tone: 10,
  };
  const values = Object.fromEntries(
    Object.values(byId).map((c) => [
      c.id,
      c.id === 'threshold'
        ? -80 + 80 * toUnit(c)
        : drawingScale[c.id] === undefined
          ? c.value
          : toUnit(c, c.id === 'time' || c.id === 'decay') *
            drawingScale[c.id]!,
    ]),
  );
  const finish = (commit: boolean) => {
    const values = draftRef.current;
    draftRef.current = [];
    setDraft({});
    setDrag(null);
    if (commit && values.length > 0) onCommit?.(values);
  };
  const mapped = (HANDLES[role ?? kind] ?? HANDLES[kind] ?? []).filter(
    (h) => (!h.x || byId[h.x.control]) && (!h.y || byId[h.y.control]),
  );
  // Capture levels and tone knobs are control values, not a measured model
  // response. Plot their actual ranges; the old amp sketch assumed 0–10 even
  // when the worker reported normalized 0–1 values.
  const parameterPlot =
    ['amp', 'cab', 'capture'].includes(role ?? kind) || mapped.length === 0;
  const parameters = controls.filter((c) => !c.toggle && c.max > c.min);
  const handles: Handle[] = parameterPlot
    ? parameters.map((c, index) => ({
        id: c.id,
        label: c.label,
        y: { control: c.id },
        at: { x: (index + 1) / (parameters.length + 1) },
      }))
    : mapped;

  const move = (handle: Handle, clientX: number, clientY: number) => {
    if (!drag) return;
    // Keep the initial grab offset, even when the hit area is larger than the dot.
    const ux = drag.x + (clientX - drag.clientX) / drag.width;
    const uy = drag.y - (clientY - drag.clientY) / drag.height;
    const next: [string, number][] = [];
    // An axis the pointer has not moved along keeps its exact value: the
    // dot's drawn position is rounded, so recomputing it would drift.
    if (handle.x)
      next.push([
        handle.x.control,
        clientX === drag.clientX && handle.x.control in drag.start
          ? drag.start[handle.x.control]!
          : fromUnit(byId[handle.x.control]!, ux, handle.x.log),
      ]);
    if (handle.y)
      next.push([
        handle.y.control,
        clientY === drag.clientY && handle.y.control in drag.start
          ? drag.start[handle.y.control]!
          : fromUnit(byId[handle.y.control]!, uy, handle.y.log),
      ]);
    if (onCommit) {
      draftRef.current = next;
      setDraft(Object.fromEntries(next));
    } else {
      for (const [id, value] of next) onControl(id, value);
    }
  };

  const nudge = (
    handle: Handle,
    axis: 'x' | 'y',
    sign: 1 | -1,
    fine: boolean,
  ) => {
    const a = handle[axis];
    if (!a) return;
    const control = byId[a.control]!;
    if (control.id === 'semitones' && control.step === 1 && !a.log) {
      onControl(
        a.control,
        Math.min(control.max, Math.max(control.min, control.value + sign)),
      );
      return;
    }
    const unit = toUnit(control, a.log) + sign * (fine ? 0.01 : 0.05);
    onControl(a.control, fromUnit(control, unit, a.log));
  };

  return (
    <div
      data-slot="visual-control"
      className={cn('flex flex-col gap-2 select-none', className)}
    >
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span>
          {parameterPlot
            ? 'Control values · drag vertically'
            : 'Effect preview · drag points to adjust'}
        </span>
        {handles.map((handle) => (
          <span key={handle.id}>
            {[handle.x, handle.y]
              .filter(Boolean)
              .map((axis) => format(byId[axis!.control]!))
              .join(' · ')}
          </span>
        ))}
      </div>
      <div ref={box} className="relative min-h-24 flex-1 touch-none">
        {parameterPlot ? (
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
            className="absolute size-full"
            data-slot="parameter-plot"
          >
            {[10, 50, 90].map((y) => (
              <line
                key={y}
                x1="0"
                x2="100"
                y1={y}
                y2={y}
                className="stroke-wire/45"
                strokeDasharray="2 4"
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {handles.map((handle) => {
              const x = handle.at!.x! * 100;
              const value = toUnit(byId[handle.y!.control]!);
              return (
                <line
                  key={handle.id}
                  data-control-guide={handle.id}
                  x1={x}
                  x2={x}
                  y1={90}
                  y2={Number(((0.9 - 0.8 * value) * 100).toFixed(4))}
                  className="stroke-wire"
                  strokeWidth="1.5"
                  vectorEffect="non-scaling-stroke"
                />
              );
            })}
          </svg>
        ) : (
          <BlockVisual
            kind={kind}
            role={role}
            values={values}
            className="size-full"
          />
        )}
        {handles.map((handle) => {
          const x = handle.x
            ? toUnit(byId[handle.x.control]!, handle.x.log)
            : (handle.at?.x ?? 0.5);
          const y = handle.y
            ? toUnit(byId[handle.y.control]!, handle.y.log)
            : (handle.at?.y ?? 0.5);
          const main = byId[(handle.x ?? handle.y)!.control]!;
          const text = [handle.x, handle.y]
            .filter(Boolean)
            .map((a) => format(byId[a!.control]!))
            .join(', ');
          return (
            <span
              key={handle.id}
              role="slider"
              aria-orientation={handle.y && !handle.x ? 'vertical' : undefined}
              tabIndex={disabled ? -1 : 0}
              aria-disabled={disabled || undefined}
              aria-label={
                handle.x && handle.y
                  ? handle.label
                  : (singleAxisLabel?.(handle.label) ?? handle.label)
              }
              aria-valuemin={main.min}
              aria-valuemax={main.max}
              aria-valuenow={main.value}
              aria-valuetext={text}
              title={text}
              data-active={active === handle.id || undefined}
              onPointerDown={(event) => {
                const bounds = box.current?.getBoundingClientRect();
                if (disabled || drag || !bounds?.width || !bounds.height)
                  return;
                event.preventDefault();
                (event.currentTarget as HTMLElement).setPointerCapture(
                  event.pointerId,
                );
                setDrag({
                  id: handle.id,
                  pointer: event.pointerId,
                  x,
                  y,
                  clientX: event.clientX,
                  clientY: event.clientY,
                  width: bounds.width,
                  height: bounds.height * (parameterPlot ? 0.8 : 1),
                  start: Object.fromEntries(
                    [handle.x, handle.y].flatMap((axis) =>
                      axis && byId[axis.control]
                        ? [[axis.control, byId[axis.control]!.value]]
                        : [],
                    ),
                  ),
                });
              }}
              onPointerMove={(event) =>
                active === handle.id &&
                drag?.pointer === event.pointerId &&
                move(handle, event.clientX, event.clientY)
              }
              onPointerUp={(event) => {
                if (drag?.pointer === event.pointerId) finish(true);
              }}
              onPointerCancel={(event) => {
                if (drag?.pointer === event.pointerId) finish(false);
              }}
              onLostPointerCapture={(event) => {
                if (drag?.pointer === event.pointerId) finish(false);
              }}
              onKeyDown={(event) => {
                if (disabled) return;
                const fine = event.shiftKey;
                if (event.key === 'ArrowRight')
                  nudge(handle, handle.x ? 'x' : 'y', 1, fine);
                else if (event.key === 'ArrowLeft')
                  nudge(handle, handle.x ? 'x' : 'y', -1, fine);
                else if (event.key === 'ArrowUp')
                  nudge(handle, handle.y ? 'y' : 'x', 1, fine);
                else if (event.key === 'ArrowDown')
                  nudge(handle, handle.y ? 'y' : 'x', -1, fine);
                else if (event.key === 'Home' || event.key === 'End') {
                  // As on any slider: jump to the end of the range.
                  const a = handle.y ?? handle.x;
                  if (!a) return;
                  onControl(
                    a.control,
                    fromUnit(
                      byId[a.control]!,
                      event.key === 'End' ? 1 : 0,
                      a.log,
                    ),
                  );
                } else return;
                event.preventDefault();
              }}
              className={cn(
                'group absolute grid size-8 -translate-x-1/2 translate-y-1/2 place-items-center rounded-full outline-none focus-visible:outline-2 focus-visible:outline-ring',
                disabled
                  ? 'cursor-default'
                  : handle.x && handle.y
                    ? 'cursor-move'
                    : handle.x
                      ? 'cursor-ew-resize'
                      : 'cursor-ns-resize',
              )}
              // The dot stays whole inside the plot at either end of a range.
              style={{
                left: `clamp(0.5rem, ${x * 100}%, calc(100% - 0.5rem))`,
                bottom: `clamp(0.5rem, ${(parameterPlot ? 0.1 + 0.8 * y : y) * 100}%, calc(100% - 0.5rem))`,
              }}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'size-3.5 rounded-full border-2 border-foreground bg-background transition-transform duration-[var(--duration-fast)]',
                  active === handle.id && 'scale-125 bg-foreground',
                )}
              />
              <span
                aria-hidden="true"
                data-graph-label={handle.id}
                data-label-side={
                  x < 0.25 ? 'start' : x > 0.75 ? 'end' : undefined
                }
                data-label-above={
                  (parameterPlot ? 0.1 + 0.8 * y : y) < 0.25 || undefined
                }
                className={cn(
                  // Keep the label inside the plot: beside an edge it reads
                  // inward, and a low point carries it above.
                  'rounded pointer-events-none absolute top-full bg-background/90 px-1 text-2xs whitespace-nowrap',
                  // A label that would run into a neighbour waits for its point.
                  'data-crowded:opacity-0 data-crowded:group-hover:opacity-100 data-crowded:group-focus-visible:opacity-100',
                  x < 0.25
                    ? 'left-1/2 -ml-2'
                    : x > 0.75
                      ? 'right-1/2 -mr-2'
                      : '',
                  (parameterPlot ? 0.1 + 0.8 * y : y) < 0.25 &&
                    'top-auto bottom-full',
                )}
              >
                {handle.label}
              </span>
            </span>
          );
        })}
        {active && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1 left-1 rounded-md bg-raised px-1.5 py-0.5 font-mono text-2xs tabular-nums shadow-raised"
          >
            {(() => {
              const handle = handles.find((h) => h.id === active)!;
              return [handle.x, handle.y]
                .filter(Boolean)
                .map((a) => format(byId[a!.control]!))
                .join(' · ');
            })()}
          </span>
        )}
      </div>
    </div>
  );
}
