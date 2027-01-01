// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { duration, STILL, useGlowOnce } from '../lib/capsule-motion';
import { cn } from '../lib/cn';
import { SegmentLane } from '../widgets/segment-meter';
import { EdgeReading } from './edge-reading';

/**
 * The lanes along the chain's edges. The left lane is what comes in: the IN
 * meter at the very edge, the guitar under it, and figures such as the input
 * peak, calibration and the foot controller. The right lane is processing
 * and what goes out: the OUT meter, the output level under it, and DSP, CPU,
 * xruns and clips. The meters rest at 60 % until a signal comes through and
 * ease back a few seconds after it stops. Idle figures are faint, active ones
 * come forward, and a figure that needs attention lights up and glows once.
 * Pointer movement quiets only the inactive figures further. When the lanes
 * are narrower than `figuresFrom` the figures step aside and only the meters
 * and their controls stay.
 * @see docs/interface.md
 */

/** A signal above this level brings a meter forward… */
const SIGNAL_DB = -50;
/** …and it eases back this long after the signal stops. */
const QUIET_AFTER = 3000;

export type EdgeFigure = {
  /** Short, in small capitals: "Input", "DSP", "MIDI". */
  label: string;
  /** "−12 dBFS", "31%", "Chocolate". */
  value: string;
  /** Needs attention: lit in oxide, glows once. */
  attention?: boolean;
  /** Live now: shown at full strength while the signal or control is active. */
  active?: boolean;
  /** A small light before the value, such as a controller being connected. */
  light?: 'on' | 'off';
  /** A symbol before the value, so its state never rests on colour: half a
   * disc while presets load, a triangle when they did not. It never moves. */
  mark?: 'loading' | 'warning';
  /** The light flashes once per `count` and fades: the metronome's beat,
   * oxide when `strong` (beat 1). Steady and dim with reduced motion. */
  blink?: { count: number; strong: boolean };
  /** Makes the figure a button, such as MIDI opening Settings › MIDI. */
  onOpen?: () => void;
  /** The button's tooltip. */
  title?: string;
  details?: ReactNode;
  /** Still shown while audio is stopped: it describes the rig, not the signal. */
  stays?: boolean;
};

export type EdgeSide = {
  /** Level in dBFS, or null with no reading. */
  level: number | null;
  clipped?: boolean;
  /** Drawn in place of the built-in meter. */
  meter?: ReactNode;
  figures?: EdgeFigure[];
  /** Under the meter, at full strength: the guitar (IN) or the output level (OUT). */
  control?: ReactNode;
};

type Faint = 'idle' | 'busy' | 'full';

/** A figure drawn as a picture: its words are said once more for screen readers. */
function Figure({
  label,
  value,
  scale = 1,
  attention,
  active,
  light,
  mark,
  blink,
  faint,
  order,
  align,
  figureBackdrop = false,
}: Omit<EdgeFigure, 'onOpen' | 'title'> & {
  faint: Faint;
  scale?: number;
  order: number;
  align: 'left' | 'right';
  figureBackdrop?: boolean;
}) {
  const glow = useGlowOnce<SVGSVGElement>(!!attention);
  const x = align === 'left' ? 0 : 96;
  const anchor = align === 'left' ? 'start' : 'end';
  const dim = !attention && !active && faint !== 'full';
  const lit = light !== undefined || blink !== undefined;
  const lightX = align === 'left' ? 4 : 92;
  const inset = mark ? 18 : lit ? 13 : 0;
  const valueX = align === 'left' ? inset : 96 - inset;
  return (
    <svg
      ref={glow}
      viewBox="0 0 96 40"
      width={96 * scale}
      height={40 * scale}
      aria-hidden="true"
      data-figure-backdrop={figureBackdrop || undefined}
      data-attention={attention || undefined}
      data-active={active || undefined}
      style={{
        // Fading out to faint is slow and drifts a little; waking up is quick.
        transitionDuration: duration(dim ? 700 : 200),
        transitionDelay: `calc(${order * 35}ms * var(--c2-speed, 1))`,
        fillOpacity:
          figureBackdrop && dim ? (faint === 'busy' ? 0.28 : 0.52) : undefined,
      }}
      className={cn(
        'overflow-visible transition-[opacity,fill-opacity,translate] ease-out',
        figureBackdrop &&
          '[&>text]:[stroke:var(--background)] [&>text]:[stroke-width:7px] [&>text]:[paint-order:stroke_fill] [&>text]:[stroke-linejoin:round]',
        attention
          ? 'text-brand opacity-100'
          : active
            ? 'text-foreground opacity-100'
            : 'text-foreground',
        dim && faint === 'idle' && 'translate-y-px',
        dim && !figureBackdrop && faint === 'idle' && 'opacity-35',
        dim && faint === 'busy' && 'translate-y-0.5',
        dim && !figureBackdrop && faint === 'busy' && 'opacity-15',
        STILL,
      )}
    >
      <text
        x={x}
        y="12"
        textAnchor={anchor}
        fill="currentColor"
        className="small-caps text-xs"
      >
        {label}
      </text>
      {mark ? (
        <g
          data-mark={mark}
          transform={`translate(${align === 'left' ? 6 : 90} 28.5)`}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
          strokeLinecap="round"
        >
          {mark === 'loading' ? (
            <>
              <circle r="4.75" />
              <path d="M0-4.75a4.75 4.75 0 0 1 0 9.5Z" fill="currentColor" />
            </>
          ) : (
            <path d="M0-5.5 5.75 4.75H-5.75ZM0-1.75V1M0 2.9v.01" />
          )}
        </g>
      ) : blink ? (
        <circle
          key={blink.count}
          cx={lightX}
          cy="29"
          r="3.5"
          data-blink
          className={blink.strong ? 'fill-brand' : 'fill-current'}
        />
      ) : (
        lit && (
          <circle
            cx={lightX}
            cy="29"
            r="3.5"
            className={
              light === 'on'
                ? 'fill-led-pedal'
                : 'fill-none stroke-current opacity-60'
            }
          />
        )
      )}
      <text
        x={valueX}
        y="34"
        textAnchor={anchor}
        fill="currentColor"
        className="font-mono text-base tabular-nums"
      >
        {value}
      </text>
    </svg>
  );
}

/** Only the meter controls get a panel. Readings use the text outline. */
const PANEL =
  'bg-background/80 px-1.5 py-1 backdrop-blur-[2px] [[data-display=epaper]_&]:bg-background [[data-display=epaper]_&]:backdrop-blur-none';

/** Whether a signal came through in the last few seconds. */
function useSignal(level: number | null) {
  const [live, setLive] = useState(false);
  const loudAt = useRef(0);
  useEffect(() => {
    if (level != null && level > SIGNAL_DB) loudAt.current = Date.now();
  });
  useEffect(() => {
    const id = setInterval(
      () => setLive(Date.now() - loudAt.current < QUIET_AFTER),
      250,
    );
    return () => clearInterval(id);
  }, []);
  return live;
}

/** One lane: the meter at the edge, its figures on the inner side, its control below. */
export function EdgeLane({
  side,
  level,
  clipped = false,
  meter: ownMeter,
  figures = [],
  control,
  stopped = false,
  faint = 'idle',
  showFigures = true,
  figureBackdrop = false,
  figureScale = 1,
  className,
}: EdgeSide & {
  side: 'left' | 'right';
  /** Audio stopped: the meter drops out and a faint note stays. */
  stopped?: boolean;
  /** How the figures sit: faint while playing, fainter while something moves, or full. */
  faint?: Faint;
  showFigures?: boolean;
  figureBackdrop?: boolean;
  figureScale?: number;
  className?: string;
}) {
  const live = useSignal(level);
  const label = side === 'left' ? 'In' : 'Out';
  // With audio stopped only the figures that describe the rig itself stay.
  const shown = stopped ? figures.filter((f) => f.stays) : figures;
  const meter = stopped ? (
    <Figure label="Audio" value="stopped" faint="idle" order={0} align={side} />
  ) : (
    <div
      data-live={live || undefined}
      style={{ transitionDuration: duration(live ? 300 : 800) }}
      className={cn(
        'grid h-full grid-rows-[minmax(0,1fr)_auto] justify-items-center gap-1 transition-opacity ease-out',
        live ? 'opacity-100' : 'opacity-60',
        STILL,
      )}
    >
      {ownMeter ?? (
        <SegmentLane label={label} value={level} clipped={clipped} />
      )}
      {!control && (
        <svg
          width="32"
          height="14"
          className="max-w-full"
          viewBox="0 0 32 14"
          aria-hidden="true"
        >
          <text
            x="16"
            y="11"
            textAnchor="middle"
            fill="currentColor"
            className="small-caps text-xs text-muted-foreground"
          >
            {label}
          </text>
        </svg>
      )}
    </div>
  );
  return (
    <div
      data-slot="edge-lane"
      data-side={side}
      className={cn(
        'pointer-events-none absolute inset-y-0 z-10 flex flex-col gap-2 py-4',
        side === 'left' ? 'left-0 items-start pl-2' : 'right-0 items-end pr-2',
        className,
      )}
    >
      <div
        data-meter-row=""
        className={cn(
          'flex min-h-0 flex-1 gap-3',
          figureBackdrop && 'max-[960px]:gap-0',
          side === 'right' && 'flex-row-reverse',
        )}
      >
        <div
          className={cn(
            // The stopped note runs past the meter's column, so the readings
            // stay where they are while audio plays.
            'w-8',
            stopped && 'flex [&>svg]:shrink-0',
            stopped && side === 'right' && 'justify-end',
            !stopped && figureBackdrop && 'max-[960px]:w-5',
          )}
        >
          {meter}
        </div>
        {showFigures && shown.length > 0 && (
          <div
            role="group"
            aria-label={side === 'left' ? 'Input' : 'Processing and output'}
            // A very short window has no room for them beside the header and
            // editors; the meters and the IN and OUT controls stay.
            className="flex flex-col justify-center gap-4 [@media(max-height:560px)]:hidden"
            style={
              shown.length > 7
                ? {
                    rowGap: `clamp(0px, (100% - ${shown.length * (40 * figureScale + (figureBackdrop ? 8 : 0))}px) / ${shown.length - 1}, 1rem)`,
                  }
                : undefined
            }
          >
            {shown.map((f, i) => {
              const figure = (
                <Figure
                  key={f.label}
                  scale={figureScale}
                  label={f.label}
                  value={f.value}
                  attention={f.attention}
                  active={f.active}
                  light={f.light}
                  mark={f.mark}
                  blink={f.blink}
                  faint={faint}
                  order={i}
                  align={side}
                  figureBackdrop={figureBackdrop}
                />
              );
              const words = `${f.label} ${f.value}${f.attention ? ', needs attention' : ''}`;
              return (
                <EdgeReading
                  key={f.label}
                  item={f}
                  side={side}
                  className={cn(
                    'pointer-events-auto rounded-lg text-left hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [@media(pointer:coarse)]:min-h-touch',
                    figureBackdrop && 'px-1.5 py-1',
                  )}
                >
                  {figure}
                  <span className="sr-only">{words}</span>
                </EdgeReading>
              );
            })}
          </div>
        )}
      </div>
      {control && (
        <div
          data-lane-control=""
          className={cn(
            'pointer-events-auto',
            figureBackdrop && 'rounded-lg ' + PANEL,
          )}
        >
          {control}
        </div>
      )}
    </div>
  );
}

/** How wide the lanes are, so the figures can step aside when there is no room. */
function useSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<DOMRectReadOnly | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setSize(el.getBoundingClientRect());
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => {
      if (entry) setSize(entry.contentRect);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

/**
 * Both lanes over the chain area. Place it inside the chain's positioned
 * box; give it a top offset (`className="top-14"`) to clear a header.
 */
export function EdgeLanes({
  input,
  output,
  stopped = false,
  playing = false,
  moving = false,
  figuresFrom = 1200,
  figureBackdrop = false,
  figureScale = 1,
  className,
}: {
  /** The IN lane: what comes in. */
  input: EdgeSide;
  /** The OUT lane: signal health and what goes out. */
  output: EdgeSide;
  stopped?: boolean;
  /** Audio is running: inactive figures sit faint while active ones stay clear. */
  playing?: boolean;
  /** The pointer or a drag is moving: the figures fade further. */
  moving?: boolean;
  /** The lanes' width from which the figures show beside the meters, in CSS pixels. */
  figuresFrom?: number;
  /** Keeps readings legible when a Focus card passes behind them. */
  figureBackdrop?: boolean;
  figureScale?: number;
  className?: string;
}) {
  const [ref, size] = useSize();
  const showFigures = !size || size.width >= figuresFrom;
  // Keep both sides aligned. Reserve room for the level controls, panels and gaps.
  const count = Math.max(
    input.figures?.length ?? 0,
    output.figures?.length ?? 0,
    1,
  );
  const room =
    ((size?.height ?? 0) - 88 + 16) / count - 16 - (figureBackdrop ? 8 : 0);
  // Keep the centre of the selected pedal reachable on narrow canvases.
  const widthLimit =
    figureBackdrop && size
      ? 1 + Math.max(0, size.width - 960) / 480
      : figureScale;
  const scale = Math.max(1, Math.min(figureScale, room / 40, widthLimit));
  const faint: Faint = !playing ? 'full' : moving ? 'busy' : 'idle';
  return (
    <div
      ref={ref}
      data-slot="edge-lanes"
      data-figures={showFigures || undefined}
      className={cn('pointer-events-none absolute inset-0', className)}
    >
      <EdgeLane
        side="left"
        {...input}
        stopped={stopped}
        faint={faint}
        showFigures={showFigures}
        figureScale={scale}
        figureBackdrop={figureBackdrop}
      />
      <EdgeLane
        side="right"
        {...output}
        stopped={stopped}
        faint={faint}
        showFigures={showFigures}
        figureScale={scale}
        figureBackdrop={figureBackdrop}
      />
    </div>
  );
}
