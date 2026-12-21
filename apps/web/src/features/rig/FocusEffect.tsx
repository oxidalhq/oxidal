// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { type ReactNode, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import { NumberField } from '@oxidal/design-system/components/number-field';
import { Slider } from '@oxidal/design-system/components/slider';
import type { BlockControl } from '@oxidal/design-system/widgets/block-editor';

type Props = {
  label: string;
  controls: BlockControl[];
  disabled: boolean;
  visual: ReactNode;
  credit: ReactNode;
  power: ReactNode;
  onChange: (id: string, value: number) => void;
  onAll: () => void;
  onRouting: () => void;
};

// The panel only changes how the selected plugin is presented. BlockBox
// resolves each port, queues writes and checks the worker's revision.
export function FocusEffect({
  label,
  controls,
  disabled,
  visual,
  credit,
  power,
  onChange,
  onAll,
  onRouting,
}: Props) {
  const [graph, showGraph] = useState(false);
  return (
    <div className="focus-effect">
      {credit && <div className="mb-2 flex px-1.5">{credit}</div>}
      <div className="focus-effect-body" data-graph={graph}>
        <div className="focus-effect-graph">{visual}</div>
        <div className="focus-effect-values">
          {controls.map((c) => {
            const step = c.step ?? 1;
            const set = (value: number) => onChange(c.id, value);
            return (
              <Slider
                key={c.id}
                label={c.label}
                value={[c.value]}
                min={c.min}
                max={c.max}
                step={step}
                disabled={disabled}
                aria-valuetext={
                  Number(c.value.toFixed(3)) + (c.unit ? ' ' + c.unit : '')
                }
                onValueChange={([value]) => {
                  if (value !== undefined) set(value);
                }}
                readout={
                  <NumberField
                    className="border-transparent bg-transparent underline decoration-dotted underline-offset-4"
                    label={label + ' ' + c.label}
                    min={c.min}
                    max={c.max}
                    step={step}
                    fine={step >= 1 ? step : step / 5}
                    digits={step >= 1 ? 0 : step < 0.01 ? 3 : 2}
                    value={c.value}
                    unit={c.unit}
                    disabled={disabled}
                    size="sm"
                    onChange={set}
                  />
                }
              />
            );
          })}
        </div>
      </div>
      <div className="flex flex-wrap items-center border-t border-border">
        <Button
          variant="ghost"
          className="focus-effect-toggle"
          aria-pressed={graph}
          onClick={() => showGraph(!graph)}
        >
          {graph ? 'Values' : 'Graph'}
        </Button>
        <Button variant="ghost" onClick={onAll}>
          All controls
        </Button>
        <Button variant="ghost" onClick={onRouting}>
          Routing
        </Button>
        <div className="ml-auto">{power}</div>
      </div>
    </div>
  );
}
