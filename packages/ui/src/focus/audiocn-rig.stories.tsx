// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { ArrowCounterClockwise, Waves } from '@phosphor-icons/react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useRef, useState } from 'react';

import { Button } from '../components/ui/button';
import { Slider } from '../components/ui/slider';
import { layoutOf } from '../lib/dock-layout';
import { useVerticalRig } from '../lib/use-media';
import { DockZones } from '../patterns/dock-zones';
import { RigFocus } from './rig-workspace';

const mix = {
  label: 'Mix',
  unit: '%',
  defaultValue: 30,
  min: 0,
  max: 100,
  step: 1,
};
const decay = {
  label: 'Decay',
  unit: 's',
  defaultValue: 2.5,
  min: 0.1,
  max: 60,
  step: 0.1,
};

type Parameter = typeof mix;

const ARC = 'M 10.6 37.4 A 19 19 0 1 1 37.4 37.4';

function PairedControl({
  parameter,
  logarithmic = false,
}: {
  parameter: Parameter;
  logarithmic?: boolean;
}) {
  const { label, unit, defaultValue, min, max, step } = parameter;
  const [value, setValue] = useState(defaultValue);
  const [text, setText] = useState<string | null>(null);
  const drag = useRef<{ y: number; position: number; value: number } | null>(
    null,
  );

  const position = logarithmic
    ? Math.log(value / min) / Math.log(max / min)
    : (value - min) / (max - min);
  const shown = step < 1 ? value.toFixed(1) : String(value);
  const changed = value !== defaultValue;
  function change(next: number) {
    const bounded = Math.max(min, Math.min(max, next));
    setValue(Number((Math.round(bounded / step) * step).toFixed(2)));
  }
  function changePosition(next: number) {
    const fraction = Math.max(0, Math.min(1, next));
    change(
      logarithmic
        ? min * (max / min) ** fraction
        : min + fraction * (max - min),
    );
  }
  function reset() {
    setValue(defaultValue);
    setText(null);
  }

  return (
    <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3">
      <div
        aria-hidden
        data-slot="prototype-knob"
        title="Drag up or down. Double-click to reset."
        className="row-span-2 size-12 cursor-ns-resize touch-none select-none"
        onDoubleClick={reset}
        onPointerDown={(event) => {
          if (event.button !== 0 || !event.isPrimary) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { y: event.clientY, position, value };
        }}
        onPointerMove={(event) => {
          if (drag.current)
            changePosition(
              drag.current.position + (drag.current.y - event.clientY) / 160,
            );
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
        onPointerCancel={() => {
          if (drag.current) setValue(drag.current.value);
          drag.current = null;
        }}
      >
        <svg viewBox="0 0 48 48" className="size-12" fill="none">
          <path
            d={ARC}
            className="stroke-wire/40"
            strokeWidth="3"
            strokeLinecap="round"
          />
          {position > 0 && (
            <path
              d={ARC}
              pathLength="100"
              strokeDasharray={position * 100 + ' 100'}
              className="stroke-brand"
              strokeWidth="3"
              strokeLinecap="round"
            />
          )}
          <circle
            cx="24"
            cy="24"
            r="14"
            className="fill-background stroke-border"
          />
          <path
            d="M 24 19 L 24 13"
            transform={'rotate(' + (-135 + position * 270) + ' 24 24)'}
            className="stroke-foreground"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      </div>
      <div className="flex min-w-0 items-center gap-1">
        <span className="mr-auto text-sm font-medium">{label}</span>
        {/* The space stays reserved, so the value never shifts. */}
        <Button
          size="icon"
          variant="ghost"
          className={changed ? undefined : 'invisible'}
          aria-label={'Reset ' + label}
          onClick={reset}
        >
          <ArrowCounterClockwise aria-hidden />
        </Button>
        <input
          type="text"
          inputMode="decimal"
          aria-label={label + ' value'}
          value={text ?? shown}
          className="min-h-touch w-14 rounded-md border border-transparent bg-transparent px-1 text-right font-mono text-sm tabular-nums hover:border-border focus:border-border"
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => setText(event.currentTarget.value)}
          onBlur={() => {
            if (text?.trim() && Number.isFinite(Number(text)))
              change(Number(text));
            setText(null);
          }}
          onKeyDown={(event) => {
            const delta =
              event.key === 'ArrowUp'
                ? step
                : event.key === 'ArrowDown'
                  ? -step
                  : 0;
            if (delta) {
              event.preventDefault();
              setText(null);
              change(value + delta);
            }
            // Blur would read the stale draft, so Escape only drops it.
            if (event.key === 'Escape') setText(null);
            if (event.key === 'Enter') event.currentTarget.blur();
          }}
        />
        <span aria-hidden className="w-4 font-mono text-sm">
          {unit}
        </span>
      </div>
      <div
        className="col-start-2 min-w-0"
        onKeyDownCapture={(event) => {
          if (!logarithmic) return;
          const delta =
            event.key === 'ArrowRight' || event.key === 'ArrowUp'
              ? step
              : event.key === 'ArrowLeft' || event.key === 'ArrowDown'
                ? -step
                : 0;
          if (!delta) return;
          event.preventDefault();
          change(value + delta);
        }}
      >
        <Slider
          label={label}
          hideLabel
          min={logarithmic ? 0 : min}
          max={logarithmic ? 1000 : max}
          step={logarithmic ? 1 : step}
          value={[logarithmic ? Math.round(position * 1000) : value]}
          aria-valuetext={shown + ' ' + unit}
          onValueChange={([next]) => {
            if (next === undefined) return;
            if (logarithmic) changePosition(next / 1000);
            else change(next);
          }}
        />
      </div>
    </div>
  );
}

function BloomControls() {
  return (
    <section aria-label="Bloom controls" className="grid gap-5 p-3">
      <h2 className="text-lg font-semibold">Oxidal Bloom</h2>
      <PairedControl parameter={mix} />
      <PairedControl parameter={decay} logarithmic />
    </section>
  );
}

function BloomRig() {
  const vertical = useVerticalRig();
  const [layout, setLayout] = useState(() => layoutOf({ right: ['bloom'] }));

  if (vertical) {
    return (
      <main className="bg-background text-foreground">
        <BloomControls />
        <div className="relative h-[70dvh] overflow-hidden">
          <RigFocus
            example="studio"
            memory="audiocn-bloom-phone"
            initialSelection={null}
          />
        </div>
      </main>
    );
  }

  return (
    <div className="relative h-dvh">
      <DockZones
        focus
        layout={layout}
        onLayout={setLayout}
        tools={[
          {
            id: 'bloom',
            title: 'Bloom controls',
            icon: <Waves />,
            content: <BloomControls />,
          },
        ]}
      >
        {() => (
          <RigFocus
            example="studio"
            memory="audiocn-bloom"
            dockInset={230}
            initialSelection={null}
          />
        )}
      </DockZones>
    </div>
  );
}

export default {
  title: 'Focus/Rig/Paired Controls',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export const Bloom: StoryObj = { render: () => <BloomRig /> };
