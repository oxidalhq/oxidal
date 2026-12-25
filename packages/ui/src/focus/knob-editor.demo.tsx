// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { Power } from '@phosphor-icons/react';
import { type PointerEvent, useState } from 'react';
import { createPortal } from 'react-dom';

import './rig-focus.css';
import { Button } from '../components/ui/button';
import { Skeleton } from '../components/ui/states';
import { blocksOf } from '../lib/route';
import { PresetActions } from '../patterns/rig-edit-history';
import type { BlockModel } from '../widgets/block-editor';
import {
  Knob,
  KnobDial,
  KnobLabel,
  KnobPointer,
  KnobRange,
  KnobTrack,
  KnobValue,
} from './audiocn/knob';
import { GearIdentity } from './gear-identity';
import { pluginBlock, pluginName, plugins } from './plugin-model';
import { Inspector } from './rig-controls';
import type { Block } from './rig-model';
import { nameOf } from './rig-model';
import {
  initialPreset,
  prepareBlock,
  type Preset,
  presets,
} from './session-model';
import { useRigHistory } from './use-rig-history';

export type Effect =
  'echo' | 'bloom' | 'motion' | 'fuzz' | 'gate' | 'amp' | 'compressor';

// Each study gets a preset holding the one block it shows.
function samplePreset(effect: Effect): Preset {
  const studio = initialPreset('studio');
  const fromRig = (test: (role: string) => boolean) =>
    presets
      .flatMap((p) => blocksOf(p.initial.route))
      .find((b) => test(b.role ?? b.kind))!;
  const fromCatalog = (name: string) =>
    prepareBlock(
      pluginBlock(
        plugins.find((p) => pluginName(p) === name)!,
        'study',
      ),
    );
  const block =
    effect === 'echo'
      ? fromRig((r) => r === 'delay')
      : effect === 'bloom'
        ? fromRig((r) => r === 'reverb')
        : effect === 'gate'
          ? fromRig((r) => r === 'gate')
          : effect === 'amp'
            ? fromRig((r) => r === 'amp')
            : fromCatalog(
                effect === 'motion'
                  ? 'Motion'
                  : effect === 'fuzz'
                    ? 'Fuzz'
                    : 'GxCompressor',
              );
  return {
    ...studio,
    initial: { ...studio.initial, route: [block], scenes: [] },
    selection: block.id,
  };
}

function useEffectBlock(effect: Effect) {
  const [preset] = useState(() => samplePreset(effect));
  const [versions] = useState(() => [
    { name: 'Original', sound: preset.initial },
  ]);
  const session = useRigHistory(preset, false, versions, () => {});
  const model = session.blocks[0]!;
  const block = session.rig[0]!;
  return { effect, session, model, block };
}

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

// Two decimals, or two significant figures for very small settings.
function readable(n: number) {
  return Number(Math.abs(n) < 0.1 ? n.toPrecision(2) : n.toFixed(2));
}

function Setting({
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
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  log: boolean;
  reset: number;
  disabled: boolean;
  begin: () => void;
  end: () => void;
  cancel: () => void;
  change: (value: number) => void;
}) {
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
    begin();
    const touch =
      event.pointerType !== 'mouse' ||
      window.matchMedia('(max-width: 520px)').matches;
    if (!touch) return;
    const knob = dial.getBoundingClientRect();
    const editor = event.currentTarget.closest('section')!;
    const { top, bottom } = editor.getBoundingClientRect();
    setAnchor({ x: knob.left + knob.width / 2, top, bottom });
  };
  const release = () => {
    setAnchor(undefined);
    end();
  };

  return (
    <div
      className="flex min-w-0 justify-center"
      onPointerDown={press}
      onPointerUp={release}
      onPointerCancel={() => {
        setAnchor(undefined);
        cancel();
        end();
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
        <KnobLabel className="text-sm">{label}</KnobLabel>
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
    'rf-plot-in absolute bottom-0 w-1.5 -translate-x-1/2 rounded-full';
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
            className="rf-plot-in absolute size-full overflow-visible"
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
          className="rf-plot-in rf-plot-centre stroke-primary"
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
          className="rf-plot-in rf-plot-centre stroke-primary"
          strokeWidth={1.5}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <Axis marks={['Quiet in', 'Loud in']} />
    </div>
  );
}

// The input level against the threshold, on one decibel scale.
function GatePicture({ threshold, on }: { threshold: number; on: boolean }) {
  const input = -18.2;
  const at = (db: number) => Math.min(100, Math.max(0, ((db + 80) / 80) * 100));
  const open = !on || input > threshold;
  return (
    <div
      role="img"
      aria-label={`Gate ${open ? 'open' : 'closed'}, simulated input`}
      className="grid gap-1 px-2 pt-1"
    >
      <span className="text-xs text-muted-foreground">
        Gate {open ? 'open' : 'closed'} · Simulated input {input} dB
      </span>
      <div className="relative h-4 rounded-sm bg-muted">
        <span
          className={`rf-plot-in rf-plot-left absolute inset-y-0 left-0 rounded-sm ${open ? 'bg-foreground' : 'bg-muted-foreground'}`}
          style={{ width: `${at(input)}%` }}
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

function pictureFor(model: BlockModel, name: string): Effect | undefined {
  const has = (...ids: string[]) =>
    ids.every((id) => model.controls.some((c) => c.id.toLowerCase() === id));
  const role = model.role ?? model.kind;
  if (role === 'delay' && has('time', 'feedback', 'mix')) return 'echo';
  if (role === 'reverb' && has('decay', 'mix')) return 'bloom';
  if (role === 'mod' && has('rate', 'depth')) return 'motion';
  if (name === 'Fuzz' && has('drive')) return 'fuzz';
  if (has('threshold') && role === 'gate') return 'gate';
}

const COLUMNS = ['grid-cols-1', 'grid-cols-2', 'grid-cols-3'];

// The same size as the picture and knobs it stands in for, so nothing moves
// when they arrive.
function KnobSkeleton({
  effect,
  count,
  name,
}: {
  effect?: Effect;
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
      <div
        className={`grid gap-2 py-2 ${COLUMNS[Math.min(count, 3) - 1] ?? ''}`}
      >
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

// The picture and knobs for one block; also used by the rig's block panel.
export function KnobBody({
  model,
  original,
  block,
  locked,
  begin,
  end,
  cancel,
  adjust,
  loading = false,
}: {
  model: BlockModel;
  original?: BlockModel['controls'];
  block: Block;
  locked: boolean;
  begin: () => void;
  end: () => void;
  cancel: () => void;
  adjust: (values: Record<string, number>) => void;
  /** Its settings have not arrived yet. */
  loading?: boolean;
}) {
  const [opened] = useState(() => model.controls);
  const start = original ?? opened;
  const adjustable = model.controls.filter(
    (c) => !c.toggle && !c.hidden && c.max > c.min,
  );
  const main = adjustable.filter((c) => c.main);
  const shown = (main.length ? main : adjustable).slice(0, 6);
  const value = (id: string) =>
    model.controls.find((c) => c.id.toLowerCase() === id)?.value ?? 0;
  const on = block.enabled;
  const effect = pictureFor(model, nameOf(block));
  if (loading)
    return (
      <KnobSkeleton effect={effect} count={shown.length} name={nameOf(block)} />
    );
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
      {effect === 'gate' && (
        <GatePicture threshold={value('threshold')} on={on} />
      )}
      <div
        className={`grid gap-2 py-2 ${COLUMNS[Math.min(shown.length, 3) - 1]}`}
      >
        {shown.map((c) => (
          <Setting
            key={c.id}
            label={c.label}
            value={c.value}
            min={c.min}
            max={c.max}
            step={c.step ?? (c.max - c.min) / 100}
            unit={c.unit?.trim() ?? ''}
            log={['time', 'decay', 'rate'].includes(c.id) && c.min > 0}
            reset={start.find((k) => k.id === c.id)?.value ?? c.value}
            disabled={locked}
            begin={begin}
            end={end}
            cancel={cancel}
            change={(next) => adjust({ [c.id]: next })}
          />
        ))}
      </div>
    </>
  );
}

function KnobEditor({
  session,
  model,
  block,
}: ReturnType<typeof useEffectBlock>) {
  const { begin, end, cancel, update, locked } = session.controls(block);
  const on = block.enabled;
  return (
    <section className="rf-panel" aria-label={nameOf(block) + ' with knobs'}>
      <div className="rf-title">
        <GearIdentity gear={{ ...block.gear, name: nameOf(block) }} />
        <Button
          variant="outline"
          className="ml-auto"
          aria-pressed={on}
          disabled={locked}
          onClick={() => update({ enabled: !on })}
        >
          <Power size={19} />
          {on ? 'On' : 'Bypassed'}
        </Button>
      </div>
      <KnobBody
        key={model.id}
        model={model}
        block={block}
        locked={locked}
        begin={begin}
        end={end}
        cancel={cancel}
        adjust={(values) => session.change(model.id, values)}
      />
    </section>
  );
}

function History({
  session,
}: Pick<ReturnType<typeof useEffectBlock>, 'session'>) {
  return (
    <PresetActions
      undo={session.canUndo ? session.undo : undefined}
      redo={session.canRedo ? session.redo : undefined}
    />
  );
}

export function EffectStudy({
  effect,
  compare = false,
}: {
  effect: Effect;
  compare?: boolean;
}) {
  const study = useEffectBlock(effect);
  const { session, model, block } = study;
  if (!compare)
    return (
      <div className="mx-auto grid min-h-dvh max-w-md content-end gap-2 p-3">
        <KnobEditor {...study} />
        <History session={session} />
      </div>
    );
  return (
    <div className="mx-auto grid max-w-5xl gap-6 p-4 md:grid-cols-2">
      <div className="grid min-w-0 content-start gap-2">
        <h2 className="text-sm font-semibold">Now</h2>
        <Inspector
          model={model}
          adjust={(values) => session.change(model.id, values)}
          details={() => {}}
          {...session.controls(block)}
        />
      </div>
      <div className="grid min-w-0 content-start gap-2">
        <h2 className="text-sm font-semibold">Knobs</h2>
        <KnobEditor {...study} />
        <History session={session} />
      </div>
    </div>
  );
}
