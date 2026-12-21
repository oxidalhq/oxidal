// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  ArrowClockwise,
  ArrowCounterClockwise,
  ArrowsClockwise,
  CaretLeft,
  CaretRight,
  CornersOut,
  GlobeHemisphereWest,
  Minus,
  Plus,
  X,
} from '@phosphor-icons/react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useRef, useState } from 'react';
import { expect } from 'storybook/test';

import './rig-focus.css';
import './globe.css';
import { Button } from '../components/ui/button';
import { Slider } from '../components/ui/slider';
import { glyphForBlock } from '../lib/block-glyphs';
import { layoutGraph } from '../lib/chain-graph';
import { routeGraph } from '../lib/route-graph';
import { BlockFullEditor } from '../widgets/block-editor';
import { Meter } from '../widgets/meter';
import { nameOf, previewLevels } from './rig-model';
import { initialPreset } from './session-model';
import { BlockFace } from './signal-path';
import { useRigHistory, type Version } from './use-rig-history';

// Use the same show and edits as the flat workspace. Only the camera changes.
const preset = initialPreset('show');
const { graph } = routeGraph(preset.initial.route, glyphForBlock, true);
const { xs, col, w } = layoutGraph(graph);
const origin = graph.nodes.find((n) => n.id === 'in')!.row;
const places = graph.nodes.map((n) => ({
  ...n,
  lon: (xs[col[n.id]!]! / w - 0.5) * 5.92,
  lat: (n.row - origin) * 0.46,
}));
const home = { yaw: 0, pitch: -0.68, zoom: 1 };
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const { sin, cos } = Math;
function project(lon: number, lat: number, cam: typeof home) {
  const x = sin(lon - cam.yaw) * cos(lat),
    y = sin(lat),
    z = cos(lon - cam.yaw) * cos(lat);
  return {
    x,
    y: y * cos(cam.pitch) - z * sin(cam.pitch),
    depth: z * cos(cam.pitch) + y * sin(cam.pitch),
  };
}
// Project both halves of a transparent sphere. All labels still face the player.
function curve(samples: number, at: (t: number) => { x: number; y: number }) {
  return Array.from({ length: samples + 1 }, (_, i) => {
    const { x, y } = at(i / samples);
    return (i ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1);
  }).join(' ');
}

function Globe() {
  const [versions, save] = useState<Version[]>([
    { name: 'Original', sound: preset.initial, isDefault: true },
  ]);
  const s = useRigHistory(preset, false, versions, save);
  const [cam, setCam] = useState(home);
  const [id, select] = useState(preset.selection);
  const [full, expand] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const [size, resize] = useState({ width: 1024, height: 768 });
  const drag = useRef<{ x: number; y: number; cam: typeof home } | null>(null);
  const anim = useRef<number>(0);
  useEffect(() => {
    const observer = new ResizeObserver(([e]) => {
      if (e) resize(e.contentRect);
    });
    observer.observe(stage.current!);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(anim.current);
    };
  }, []);
  const { width, height } = size;
  const overview = Math.min(width * 0.395, height * 0.465);
  const radius = overview + (cam.zoom - 1) * Math.max(overview, 335);
  const detail = cam.zoom >= 1.6;
  const centerX = width / 2,
    centerY = height * (0.51 - 0.19 * clamp((cam.zoom - 1) / 0.8, 0, 1));
  function screen(lon: number, lat: number) {
    const { x, y, depth } = project(lon, lat, cam);
    return { x: centerX + x * radius, y: centerY + y * radius, depth };
  }
  const blocks = new Map(s.rig.map((b) => [b.id, b]));
  const current = blocks.get(id ?? '');
  const gesture = current && s.controls(current);
  const model = s.blocks.find((b) => b.id === id);
  const points = places.map((n) => {
    const point = screen(n.lon, n.lat);
    const depth = point.depth;
    const scale = clamp(
      ((radius * 5.92) / w) * (0.68 + 0.32 * depth),
      n.kind === 'cap' ? 0.48 : 0.28,
      1.12,
    );
    return { ...n, ...point, scale, dy: 0 };
  });
  // At the rim, separate stacked labels and keep both ends of the cable attached.
  if (!detail) {
    const rows = [...points].sort((a, b) => a.y - b.y);
    for (const [i, n] of rows.entries()) {
      for (const prev of rows.slice(0, i)) {
        const halfWidth = (p: typeof n) =>
          (p.kind === 'cap' ? 27 : 96) * p.scale;
        if (Math.abs(prev.x - n.x) >= halfWidth(prev) + halfWidth(n) + 2)
          continue;
        const halfHeight = (p: typeof n) =>
          (p.kind === 'cap' ? 27 : p.scale < 0.71 || p.depth < 0 ? 48 : 59) *
          p.scale;
        n.dy = Math.max(
          n.dy,
          prev.y + prev.dy + halfHeight(prev) + halfHeight(n) + 4 - n.y,
        );
      }
    }
  }
  const byId = new Map(points.map((n) => [n.id, n]));
  function travel(to: typeof home) {
    cancelAnimationFrame(anim.current);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches)
      return setCam(to);
    // Take the short way round even after several complete spins.
    const angle = to.yaw - cam.yaw;
    const turn = Math.atan2(sin(angle), cos(angle));
    let start: number | undefined;
    function frame(now: number) {
      start ??= now;
      const t = 1 - (1 - clamp((now - start) / 480, 0, 1)) ** 3;
      setCam({
        yaw: cam.yaw + turn * t,
        pitch: cam.pitch + (to.pitch - cam.pitch) * t,
        zoom: cam.zoom + (to.zoom - cam.zoom) * t,
      });
      if (t < 1) anim.current = requestAnimationFrame(frame);
    }
    anim.current = requestAnimationFrame(frame);
  }
  function focus(key: string, zoom = Math.max(2, cam.zoom)) {
    const node = byId.get(key);
    if (!node) return;
    select(key);
    expand(false);
    travel({ yaw: node.lon, pitch: node.lat, zoom });
  }
  function step(way: number) {
    const i = s.rig.findIndex((b) => b.id === id);
    focus(s.rig[(i + way + s.rig.length) % s.rig.length]!.id);
  }
  function zoom(amount: number) {
    const next = clamp(cam.zoom + amount, 1, 3);
    if (next === 1) travel(home);
    else if (id) focus(id, next);
  }
  const adjust = (control: string, value: number) => {
    if (id) s.change(id, { [control]: value });
  };
  return (
    <main
      className="rf orb"
      onKeyDown={(e) => {
        if (e.key === 'Escape') travel(home);
      }}
    >
      <div
        className="orb-stage"
        data-zoom={cam.zoom > 1}
        role="group"
        aria-label="Rotate the rig"
        ref={stage}
        onPointerDown={(e) => {
          if (e.button !== 0 || (e.target as Element).closest('button')) return;
          cancelAnimationFrame(anim.current);
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, cam };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
          setCam({
            ...d.cam,
            yaw: d.cam.yaw - (e.clientX - d.x) / radius,
            pitch: clamp(d.cam.pitch - (e.clientY - d.y) / radius, -1.35, 1.35),
          });
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
        onWheel={(e) => {
          cancelAnimationFrame(anim.current);
          const z = clamp(cam.zoom * Math.exp(-e.deltaY * 0.0025), 1, 3);
          if (z === 1) return cam.zoom > 1 ? travel(home) : undefined;
          if (!detail && z >= 1.6) {
            const nearest = points
              .filter((n) => blocks.has(n.id))
              .sort(
                (a, b) =>
                  Math.hypot(a.x - e.clientX, a.y - e.clientY) -
                  Math.hypot(b.x - e.clientX, b.y - e.clientY),
              )[0]!;
            select(nearest.id);
            expand(false);
            setCam({ yaw: nearest.lon, pitch: nearest.lat, zoom: z });
          } else setCam({ ...cam, zoom: z });
        }}
      >
        <svg
          width={width}
          height={height}
          className="pointer-events-none absolute inset-0"
          aria-hidden="true"
        >
          <defs>
            <radialGradient id="orb-light" cx="36%" cy="28%" r="75%">
              <stop stopColor="var(--card)" stopOpacity=".98" />
              <stop offset="65%" stopColor="var(--card)" stopOpacity=".38" />
              <stop offset="94%" stopColor="var(--wire)" stopOpacity=".12" />
              <stop offset="100%" stopColor="var(--card)" stopOpacity=".48" />
            </radialGradient>
            <radialGradient id="orb-shadow">
              <stop stopColor="var(--foreground)" stopOpacity=".13" />
              <stop
                offset="100%"
                stopColor="var(--foreground)"
                stopOpacity="0"
              />
            </radialGradient>
          </defs>
          <ellipse
            cx={centerX}
            cy={centerY + radius * 0.97}
            rx={radius * 0.64}
            ry={radius * 0.065}
            fill="url(#orb-shadow)"
          />
          <circle
            cx={centerX}
            cy={centerY}
            r={radius}
            fill="url(#orb-light)"
            stroke="var(--wire)"
            strokeOpacity=".32"
          />
          <g stroke="var(--wire)" fill="none" strokeLinecap="round">
            {Array.from({ length: 17 }, (_, i) => {
              const meridian = i < 10;
              const lat = ((i - 13) * Math.PI) / 8;
              return (
                <path
                  key={i}
                  strokeOpacity={i === 13 ? '.31' : '.22'}
                  strokeDasharray={i === 13 ? undefined : '1 6'}
                  d={curve(96, (t) =>
                    meridian
                      ? screen((i * Math.PI) / 10, t * 2 * Math.PI)
                      : screen(t * 2 * Math.PI, lat),
                  )}
                />
              );
            })}
          </g>
          {graph.edges.map(([from, to]) => {
            const a = byId.get(from)!,
              b = byId.get(to)!;
            // Follow the surface through the turn, including paths behind the rig.
            const route = (t: number) => {
              const weight = t * t * (3 - 2 * t);
              const point = screen(
                a.lon + (b.lon - a.lon) * t,
                a.lat + (b.lat - a.lat) * weight,
              );
              return { ...point, y: point.y + a.dy + (b.dy - a.dy) * weight };
            };
            const mid = route(0.5);
            const next = route(0.51);
            return (
              <g
                key={from + '-' + to}
                opacity={clamp(0.78 + mid.depth * 0.5, 0.36, 1)}
                className="orb-route"
                data-active={from === id || to === id}
              >
                <path d={curve(16, route)} className="orb-wire" />
                <path
                  d="M-4 -4 L1 0 L-4 4"
                  strokeWidth="1.8"
                  fill="none"
                  transform={`translate(${mid.x} ${mid.y}) rotate(${(Math.atan2(next.y - mid.y, next.x - mid.x) * 180) / Math.PI})`}
                />
              </g>
            );
          })}
        </svg>
        {points.map((n) => {
          if (n.y < -80 || n.y > height + 80 || n.x < -115 || n.x > width + 115)
            return null;
          const b = blocks.get(n.id);
          const name = b ? nameOf(b) : n.name;
          const compact = n.scale < 0.71 || n.depth < 0;
          const label = n.scale < 0.38 && name === 'Compressor' ? 'Comp' : name;
          const style = {
            left: n.x,
            top: n.y + n.dy,
            transform: `translate(-50%, -50%) scale(${n.scale})`,
            zIndex: 6 + Math.round(n.depth * 5),
            '--orb-depth': n.depth,
            opacity: detail && n.depth < 0 ? 0.24 : 1,
            '--orb-port': Math.max(14, Math.min(18, 10 / n.scale)) + 'px',
            '--orb-font': Math.max(19, 11 / n.scale) + 'px',
          };
          return b ? (
            <button
              key={n.id}
              type="button"
              className="orb-block"
              data-compact={compact}
              data-back={n.depth < 0}
              style={style}
              aria-pressed={id === n.id}
              aria-description="Inspect block"
              onClick={() => focus(n.id)}
            >
              {compact ? (
                <strong className="orb-name">{label}</strong>
              ) : (
                <BlockFace block={b} pins={[]} inspect={null} />
              )}
            </button>
          ) : (
            <span className="orb-port" key={n.id} style={style}>
              {n.name}
            </span>
          );
        })}
      </div>
      <header className="orb-head">
        <div>
          <div className="flex items-center gap-2 font-mono text-xs tracking-widest uppercase">
            <GlobeHemisphereWest size={17} />
            Globe · Experiment
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {preset.name}
          </h1>
        </div>
        <div className="rf-paper flex items-center">
          <Button
            variant="ghost"
            size="icon"
            disabled={!s.canUndo}
            aria-label="Undo"
            onClick={s.undo}
          >
            <ArrowCounterClockwise />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            disabled={!s.canRedo}
            aria-label="Redo"
            onClick={s.redo}
          >
            <ArrowClockwise />
          </Button>
        </div>
      </header>
      <div className="orb-levels">
        <Meter size="sm" label="In" value={previewLevels.input} />
        <span>DSP {previewLevels.dsp}%</span>
        <Meter size="sm" label="Out" value={previewLevels.output} />
      </div>
      {detail && current && model && (
        <section
          className="rf-paper orb-panel"
          aria-label={nameOf(current) + ' controls'}
          key={id}
        >
          <div className="flex items-center justify-between gap-2">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Previous block"
              onClick={() => step(-1)}
            >
              <CaretLeft />
            </Button>
            <strong className="truncate">{nameOf(current)}</strong>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Next block"
              onClick={() => step(1)}
            >
              <CaretRight />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-pressed={model.on}
              aria-label="Block on"
              className="ml-auto"
              onClick={() => s.change(model.id, {}, !model.on)}
            >
              {model.on ? 'On' : 'Off'}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => expand(!full)}>
              {full ? 'Quick' : 'All controls'}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Close controls"
              onClick={() => travel(home)}
            >
              <X />
            </Button>
          </div>
          <div
            onPointerDownCapture={(e) => {
              if (
                (e.target as HTMLElement).closest(
                  '[data-slot=slider],[role=slider]',
                )
              )
                gesture?.begin();
            }}
            onPointerUpCapture={() => gesture?.end()}
            onPointerCancelCapture={() => gesture?.cancel()}
            onLostPointerCapture={() => gesture?.end()}
          >
            {full ? (
              <BlockFullEditor block={model} onControl={adjust} />
            ) : (
              <div className="grid gap-2 py-1">
                {model.controls
                  .filter((c) => c.main && !c.hidden)
                  .slice(0, 3)
                  .map((c) => (
                    <Slider
                      key={c.id}
                      label={c.label}
                      min={c.min}
                      max={c.max}
                      step={c.step ?? 0.5}
                      value={[c.value]}
                      onValueChange={([value]) => {
                        if (value !== undefined) adjust(c.id, value);
                      }}
                      readout={
                        Number(c.value.toFixed(3)) +
                        (c.unit ? ' ' + c.unit : '')
                      }
                    />
                  ))}
              </div>
            )}
          </div>
        </section>
      )}
      <footer className="orb-foot">
        {!detail && (
          <span className="text-sm text-muted-foreground">
            {width < 610
              ? 'Drag to rotate'
              : 'Drag to rotate · Select a block to zoom in'}
          </span>
        )}
        <div className="rf-paper flex shrink-0 items-center">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Zoom out"
            disabled={cam.zoom <= 1}
            onClick={() => zoom(-0.5)}
          >
            <Minus />
          </Button>
          {!detail && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="See other side"
              title="See other side"
              onClick={() => travel({ ...home, yaw: cam.yaw + Math.PI })}
            >
              <ArrowsClockwise />
            </Button>
          )}
          <Button variant="ghost" onClick={() => travel(home)}>
            <CornersOut />
            {width < 370 ? 'Fit' : 'Fit rig'}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Zoom in"
            disabled={cam.zoom >= 3}
            onClick={() => zoom(0.5)}
          >
            <Plus />
          </Button>
        </div>
      </footer>
    </main>
  );
}
export default {
  title: 'Focus/Experience/Globe',
  component: Globe,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof Globe>;
export const ParallelShow: StoryObj<typeof Globe> = {};
export const ZoomToEcho: StoryObj<typeof Globe> = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: /Echo B/ }));
    await expect(
      await canvas.findByRole('region', { name: 'Echo B controls' }),
    ).toBeVisible();
  },
};
