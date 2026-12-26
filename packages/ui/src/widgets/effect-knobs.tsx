// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { type PointerEvent, useState } from 'react';
import { createPortal } from 'react-dom';

import './effect-knobs.css';
import { Skeleton } from '../components/ui/states';
import {
  Knob,
  KnobDial,
  KnobLabel,
  KnobPointer,
  KnobRange,
  KnobTrack,
  KnobValue,
} from '../focus/audiocn/knob';
import { readable } from '../lib/readable';
import type { BlockControl } from './block-editor';
import { SettingBar, type SettingProps } from './setting-bar';

type Picture = 'echo' | 'bloom' | 'motion' | 'fuzz' | 'gate';

// A tall level bar while a finger is on a knob, so the finger never hides the
// value.
function LevelPopup({
  anchor,
  fill,
  text,
}: {
  anchor: { x: number; top: number; bottom: number };
  fill: number;
  text: string;
}) {
  const width = 56;
  const height = 176;
  // Clear space above the editor, on the far side from the finger. Below the
  // editor when it sits at the top of the screen.
  const left =
    anchor.x > window.innerWidth / 2 ? 16 : window.innerWidth - width - 16;
  const above = anchor.top - height - 12;
  const top =
    above >= 8
      ? above
      : Math.min(anchor.bottom + 12, window.innerHeight - height - 8);
  return createPortal(
    <div
      data-testid="level-popup"
      aria-hidden
      className="rounded-2xl shadow-lg pointer-events-none fixed z-50 overflow-hidden border border-border bg-muted"
      style={{ left, top, width, height }}
    >
      <div
        className="absolute inset-x-0 bottom-0 bg-primary"
        style={{ height: `${fill * 100}%` }}
      />
      <span className="absolute inset-x-1 top-2 rounded-md bg-background py-1 text-center font-mono text-xs font-medium tabular-nums">
        {text}
      </span>
    </div>,
    document.body,
  );
}

function Setting({
  name,
  label,
  value,
  min,
  max,
  step,
  unit,
  log,
  reset,
  disabled,
  begin,
  end,
  cancel,
  change,
}: SettingProps) {
  const [anchor, setAnchor] = useState<{
    x: number;
    top: number;
    bottom: number;
  }>();
  const text = `${readable(value)} ${unit}`;
  const fill = log
    ? Math.log(value / min) / Math.log(max / min)
    : (value - min) / (max - min);

  const press = (event: PointerEvent<HTMLDivElement>) => {
    const dial = (event.target as Element).closest('[role="slider"]');
    if (!dial || disabled) return;
    begin?.();
    const touch =
      event.pointerType !== 'mouse' ||
      window.matchMedia('(max-width: 520px)').matches;
    if (!touch) return;
    const knob = dial.getBoundingClientRect();
    const editor =
      event.currentTarget.closest('section, [role="region"]') ??
      event.currentTarget;
    const { top, bottom } = editor.getBoundingClientRect();
    setAnchor({ x: knob.left + knob.width / 2, top, bottom });
  };
  const release = () => {
    setAnchor(undefined);
    end?.();
  };

  return (
    <div
      className="flex min-w-0 justify-center"
      onPointerDown={press}
      onPointerUp={release}
      onPointerCancel={() => {
        setAnchor(undefined);
        cancel?.();
        end?.();
      }}
    >
      <Knob
        size="lg"
        className="[--knob-size:4rem]"
        value={value}
        min={min}
        max={max}
        step={step}
        scale={log ? 'log' : 'linear'}
        resetValue={reset}
        sensitivity={220}
        disabled={disabled}
        format={(n) => `${readable(n)} ${unit}`}
        parse={(typed) => {
          const n = Number.parseFloat(typed);
          return Number.isFinite(n) ? n : null;
        }}
        onValueChange={change}
      >
        <KnobLabel className="text-sm">
          {/* Two pinned effects can both have a Time. */}
          <span className="sr-only">{name}</span> {label}
        </KnobLabel>
        <KnobDial>
          <KnobTrack />
          <KnobRange />
          <KnobPointer />
        </KnobDial>
        <KnobValue className="text-sm text-foreground" />
      </Knob>
      {anchor && <LevelPopup anchor={anchor} fill={fill} text={text} />}
    </div>
  );
}

// What the settings sound like, on a real time axis. Nothing here can be
// dragged: the knobs are the only control. The window widens in steps, so a
// longer Time visibly spreads the echoes.
function EchoPicture({
  time,
  feedback,
  mix,
  on,
}: {
  time: number;
  feedback: number;
  mix: number;
  on: boolean;
}) {
  const span = time <= 1000 ? 2000 : time <= 2000 ? 4000 : 8000;
  const echoes: { at: number; level: number }[] = [];
  let level = mix / 100;
  for (let at = time; on && at <= span && level >= 0.02; at += time) {
    echoes.push({ at, level: Math.min(1, level) });
    level *= feedback / 100;
  }
  const bar =
    'knob-picture-in absolute bottom-0 w-1.5 -translate-x-1/2 rounded-full';
  return (
    <div
      role="img"
      aria-label={
        on
          ? `Echoes every ${Math.round(time)} ms, fading`
          : 'Echo bypassed, dry sound only'
      }
      className="grid gap-1 px-2 pt-1"
    >
      <div className="relative h-12 border-b border-border">
        <span className={`${bar} left-0 h-full bg-foreground`} />
        {echoes.map((echo, i) => (
          <span
            key={i}
            data-testid="echo"
            className={`${bar} bg-primary`}
            style={{
              left: `${(echo.at / span) * 100}%`,
              height: `${echo.level * 100}%`,
            }}
          />
        ))}
      </div>
      <div
        aria-hidden
        className="flex justify-between font-mono text-xs text-muted-foreground"
      >
        {[0, 1, 2, 3, 4].map((i) => (
          <span key={i}>{(span / 4000) * i} s</span>
        ))}
      </div>
    </div>
  );
}

// A reverb tail on a real time axis. It starts at the Mix level and reaches
// silence at the Decay time; height falls evenly in decibels, as decay time is
// usually measured. Tone changes brightness, so it is not drawn.
function TailPicture({
  decay,
  mix,
  on,
}: {
  decay: number;
  mix: number;
  on: boolean;
}) {
  const span = decay <= 4 ? 4 : decay <= 8 ? 8 : 20;
  const end = (decay / span) * 100;
  const start = 100 - mix;
  return (
    <div
      role="img"
      aria-label={
        on
          ? `Reverb tail fading to silence in ${Number(decay.toFixed(1))} s`
          : 'Reverb bypassed, dry sound only'
      }
      className="grid gap-1 px-2 pt-1"
    >
      <div className="relative h-12 border-b border-border">
        {on && (
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="knob-picture-in absolute size-full overflow-visible"
          >
            <path
              data-testid="tail"
              d={`M0 ${start} L${Math.min(end, 100)} ${
                end > 100 ? 100 - mix * (1 - 100 / end) : 100
              } L${Math.min(end, 100)} 100 L0 100 Z`}
              className="fill-primary/25 stroke-primary"
              vectorEffect="non-scaling-stroke"
              strokeWidth={1.5}
            />
          </svg>
        )}
        <span className="absolute bottom-0 left-0 h-full w-1.5 -translate-x-1/2 rounded-full bg-foreground" />
      </div>
      <div
        aria-hidden
        className="flex justify-between font-mono text-xs text-muted-foreground"
      >
        {[0, 1, 2, 3, 4].map((i) => (
          <span key={i}>{(span / 4) * i} s</span>
        ))}
      </div>
    </div>
  );
}

function Axis({ marks }: { marks: string[] }) {
  return (
    <div
      aria-hidden
      className="flex justify-between font-mono text-xs text-muted-foreground"
    >
      {marks.map((m) => (
        <span key={m}>{m}</span>
      ))}
    </div>
  );
}

// The sweep over real time, so Rate reads as speed and Depth as height. Drawn
// as a sine; the other wave shapes are not shown.
function WavePicture({
  rate,
  depth,
  on,
}: {
  rate: number;
  depth: number;
  on: boolean;
}) {
  const span = rate >= 1 ? 2 : rate >= 0.25 ? 8 : 40;
  const points = Array.from({ length: 401 }, (_, i) => {
    const t = (i / 400) * span;
    const y = on ? Math.sin(2 * Math.PI * rate * t) * (depth / 100) : 0;
    return `${i / 4},${50 - y * 48}`;
  }).join(' ');
  return (
    <div
      role="img"
      aria-label={
        on
          ? `Sweep ${Number(rate.toFixed(2))} times a second`
          : 'Motion bypassed'
      }
      className="grid gap-1 px-2 pt-1"
    >
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="h-12 w-full border-b border-border"
      >
        <polyline
          data-testid="wave"
          points={points}
          fill="none"
          className="knob-picture-in knob-picture-centre stroke-primary"
          strokeWidth={1.5}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <Axis marks={[0, 1, 2, 3, 4].map((i) => `${(span / 4) * i} s`)} />
    </div>
  );
}

// How Drive bends the signal: a sketch of the shape, not a measurement. Tone
// changes brightness, so it is not drawn.
function CurvePicture({ drive, on }: { drive: number; on: boolean }) {
  const k = 0.5 + (drive / 100) * 6;
  const points = Array.from({ length: 49 }, (_, i) => {
    const x = (i / 48) * 2 - 1;
    const y = on ? Math.tanh(x * k) / Math.tanh(k) : x;
    return `${(i / 48) * 100},${50 - y * 48}`;
  }).join(' ');
  return (
    <div
      role="img"
      aria-label={on ? 'Drive shape, a sketch' : 'Fuzz bypassed'}
      className="grid gap-1 px-2 pt-1"
    >
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="h-12 w-full border-b border-border"
      >
        <line x1="0" y1="98" x2="100" y2="2" className="stroke-border" />
        <polyline
          data-testid="curve"
          points={points}
          fill="none"
          className="knob-picture-in knob-picture-centre stroke-primary"
          strokeWidth={1.5}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <Axis marks={['Quiet in', 'Loud in']} />
    </div>
  );
}

// The input level against the threshold, on one decibel scale.
function GatePicture({
  threshold,
  input,
  on,
}: {
  threshold: number;
  input: { level: number; simulated?: boolean };
  on: boolean;
}) {
  const at = (db: number) => Math.min(100, Math.max(0, ((db + 80) / 80) * 100));
  const open = !on || input.level > threshold;
  return (
    <div
      role="img"
      aria-label={`Gate ${open ? 'open' : 'closed'}${input.simulated ? ', simulated input' : ''}`}
      className="grid gap-1 px-2 pt-1"
    >
      <span className="text-xs text-muted-foreground">
        Gate {open ? 'open' : 'closed'} ·{' '}
        {input.simulated ? 'Simulated input' : 'Input'} {input.level} dB
      </span>
      <div className="relative h-4 rounded-sm bg-muted">
        <span
          className={`knob-picture-in knob-picture-left absolute inset-y-0 left-0 rounded-sm ${open ? 'bg-foreground' : 'bg-muted-foreground'}`}
          style={{ width: `${at(input.level)}%` }}
        />
        {on && (
          <span
            data-testid="threshold"
            className="absolute -inset-y-1 w-0.5 -translate-x-1/2 bg-primary"
            style={{ left: `${at(threshold)}%` }}
          />
        )}
      </div>
      <Axis marks={['−80 dB', '−60', '−40', '−20', '0']} />
    </div>
  );
}

function pictureFor(
  role: string | undefined,
  name: string,
  controls: BlockControl[],
): Picture | undefined {
  const has = (...ids: string[]) =>
    ids.every((id) => controls.some((c) => c.id.toLowerCase() === id));
  if (role === 'delay' && has('time', 'feedback', 'mix')) return 'echo';
  if (role === 'reverb' && has('decay', 'mix')) return 'bloom';
  if (role === 'mod' && has('rate', 'depth')) return 'motion';
  if (/\bfuzz\b/i.test(name) && has('drive')) return 'fuzz';
  if (role === 'gate' && has('threshold')) return 'gate';
}

// Four settings fit one row; more than four make rows of three.
const columnsFor = (count: number) =>
  ['grid-cols-1', 'grid-cols-2', 'grid-cols-3', 'grid-cols-4'][count - 1] ??
  'grid-cols-3';

// The same size as the picture and knobs it stands in for, so nothing moves
// when they arrive.
function KnobSkeleton({
  effect,
  count,
  name,
}: {
  effect?: Picture;
  count: number;
  name: string;
}) {
  return (
    <div aria-busy="true" data-testid="knob-skeleton">
      <span role="status" className="sr-only">
        Loading {name}
      </span>
      {effect && (
        <div className="grid gap-1 px-2 pt-1">
          {effect === 'gate' && (
            <Skeleton className="w-40 text-xs">&nbsp;</Skeleton>
          )}
          <Skeleton className={effect === 'gate' ? 'h-4' : 'h-12'} />
          <Skeleton className="font-mono text-xs">&nbsp;</Skeleton>
        </div>
      )}
      <div className={`grid gap-2 py-2 ${columnsFor(count)}`}>
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className="grid justify-items-center gap-1.5">
            <Skeleton className="w-16 text-sm">&nbsp;</Skeleton>
            <Skeleton className="size-16 rounded-full" />
            <Skeleton className="w-12 text-sm">&nbsp;</Skeleton>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * An effect's main settings as knobs, under a picture of what they do where
 * one helps. The knobs are the only control: nothing in the picture drags.
 */
export function EffectKnobs({
  name,
  role,
  controls,
  saved,
  on,
  disabled = false,
  loading = false,
  input,
  shape = 'knob',
  onChange,
  onBegin,
  onEnd,
  onCancel,
}: {
  name: string;
  /** The kind of effect: delay, reverb, mod, drive or gate. */
  role?: string;
  controls: BlockControl[];
  /** The saved preset's values. A double tap on a knob goes back to them. */
  saved?: Record<string, number>;
  on: boolean;
  disabled?: boolean;
  /** Its settings have not arrived yet. */
  loading?: boolean;
  /** The level reaching a gate, in dB. Without one its picture is left out. */
  input?: { level: number; simulated?: boolean };
  /** A wide bar holds its name and value, so it needs less height. */
  shape?: 'knob' | 'bar';
  onChange: (id: string, value: number) => void;
  onBegin?: () => void;
  onEnd?: () => void;
  onCancel?: () => void;
}) {
  const [opened] = useState(() => controls);
  const value = (id: string) =>
    controls.find((c) => c.id.toLowerCase() === id)?.value ?? 0;
  const found = pictureFor(role, name, controls);
  const effect = found === 'gate' && !input ? undefined : found;
  const Control = shape === 'bar' ? SettingBar : Setting;
  if (loading)
    return <KnobSkeleton effect={effect} count={controls.length} name={name} />;
  return (
    <>
      {effect === 'echo' && (
        <EchoPicture
          time={value('time')}
          feedback={value('feedback')}
          mix={value('mix')}
          on={on}
        />
      )}
      {effect === 'bloom' && (
        <TailPicture decay={value('decay')} mix={value('mix')} on={on} />
      )}
      {effect === 'motion' && (
        <WavePicture rate={value('rate')} depth={value('depth')} on={on} />
      )}
      {effect === 'fuzz' && <CurvePicture drive={value('drive')} on={on} />}
      {effect === 'gate' && input && (
        <GatePicture threshold={value('threshold')} input={input} on={on} />
      )}
      <div
        className={
          shape === 'bar'
            ? 'grid grid-cols-2 gap-2 py-2 [&>:last-child:nth-child(odd)]:col-span-2'
            : `grid gap-2 py-2 ${columnsFor(controls.length)}`
        }
      >
        {controls.map((c) => (
          <Control
            key={c.id}
            name={name}
            label={c.label}
            value={c.value}
            min={c.min}
            max={c.max}
            step={c.step ?? (c.max - c.min) / 100}
            unit={c.unit?.trim() ?? ''}
            log={['time', 'decay', 'rate'].includes(c.id) && c.min > 0}
            reset={
              saved?.[c.id] ??
              opened.find((k) => k.id === c.id)?.value ??
              c.value
            }
            disabled={disabled}
            begin={onBegin}
            end={onEnd}
            cancel={onCancel}
            change={(next) => onChange(c.id, next)}
          />
        ))}
      </div>
    </>
  );
}
