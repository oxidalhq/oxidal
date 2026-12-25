// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import { NumberField } from '@oxidal/design-system/components/number-field';
import { Slider } from '@oxidal/design-system/components/slider';
import { Caption } from '@oxidal/design-system/components/text';

import { ControlChoice as Choice } from './ControlChoice';
import type {
  MorphGesture,
  MorphMode,
  MorphProfile,
  MorphStatus,
} from './generated/contract';

const modes: Record<MorphMode, [string, string]> = {
  toggle: ['Toggle', 'Tap to travel to Target. Tap again to return.'],
  step: [
    'Step',
    'Each tap advances one step. Tap at Target to return to Base.',
  ],
  freeze: ['Freeze', 'Tap to move, tap to hold, then tap to reverse.'],
  momentary: [
    'Momentary',
    'Hold to rise and release to fall. Requires separate CC press and release values.',
  ],
  expression: [
    'Expression',
    'A continuous CC controls the position from 0 to 127.',
  ],
  positions: [
    'Four positions',
    'Four consecutive programs select 0%, 33%, 67% and 100%.',
  ],
};
type Scene = { id: string; name: string };
type PanelProps = {
  scenes: Scene[];
  profile: MorphProfile;
  live?: MorphStatus | null;
  inputs: string[];
  onMove: (gesture: MorphGesture) => void;
  onChange: (profile: MorphProfile) => void;
  onSave: (remove: boolean) => void;
  busy: boolean;
  /** MIDI numbers as fields with − and +, not sliders. Storybook only for now. */
  numberFields?: boolean;
};

/** A whole number set with − and +, by dragging, or by typing. */
function NumberSteps({
  label,
  value,
  min,
  max,
  note,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  note?: string;
  onChange: (value: number) => void;
}) {
  return (
    <div className="grid gap-1">
      <Caption>{label}</Caption>
      <div className="flex items-center gap-1">
        <Button
          variant="outline"
          size="icon"
          aria-label={'Lower ' + label}
          disabled={value <= min}
          onClick={() => onChange(value - 1)}
        >
          −
        </Button>
        <NumberField
          className="min-w-0 flex-1"
          label={label}
          value={value}
          min={min}
          max={max}
          step={1}
          fine={1}
          digits={0}
          onChange={onChange}
        />
        <Button
          variant="outline"
          size="icon"
          aria-label={'Raise ' + label}
          disabled={value >= max}
          onClick={() => onChange(value + 1)}
        >
          +
        </Button>
      </div>
      {note && <Caption>{note}</Caption>}
    </div>
  );
}

/** The same performance controls in Edit, Perform and Storybook. @see docs/morph.md */
export function MorphPanel({
  scenes,
  profile: p,
  live,
  inputs,
  onMove,
  onChange,
  onSave,
  busy,
  numberFields = false,
}: PanelProps) {
  const set = (patch: Partial<MorphProfile>) => onChange({ ...p, ...patch });
  const position = Math.round((live?.position ?? 0) * 100);
  const held = !!live && (live.destination !== 0 || live.position !== 0);
  const b = p.binding;
  const ccOnly = p.mode === 'expression' || p.mode === 'momentary';
  const first = p.mode === 'positions';
  const base = scenes.find((s) => s.id === p.base)?.name;
  const target = scenes.find((s) => s.id === p.target)?.name;
  const [drag, setDrag] = useState<number | null>(null);
  const active = live && live.position !== live.destination;
  return (
    <div className="grid min-w-0 gap-4">
      <div className="grid min-w-0 gap-1 rounded-lg border p-3">
        <div className="flex justify-between gap-3 text-sm font-medium">
          <span className="truncate">{base}</span>
          <span className="truncate">{target}</span>
        </div>
        <Slider
          label="Morph position"
          live
          value={[drag ?? position]}
          min={0}
          max={100}
          step={1}
          readout={String(drag ?? position) + '%'}
          onValueChange={([v]) => {
            if (v != null) {
              setDrag(v);
              onMove({ kind: 'set', position: v / 100 });
            }
          }}
          onValueCommit={() => setDrag(null)}
        />
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={() => onMove({ kind: 'gate', down: false })}
          >
            Base
          </Button>
          <Button
            className="flex-1"
            onClick={() =>
              onMove(
                p.mode === 'step'
                  ? { kind: 'step', steps: p.steps }
                  : p.mode === 'freeze'
                    ? { kind: 'freeze' }
                    : { kind: 'toggle' },
              )
            }
          >
            {p.mode === 'step'
              ? 'Next step'
              : p.mode === 'freeze'
                ? active
                  ? 'Hold'
                  : held
                    ? 'Reverse'
                    : 'Start'
                : 'Toggle'}
          </Button>
          <Button
            variant="outline"
            onClick={() => onMove({ kind: 'gate', down: true })}
          >
            Target
          </Button>
        </div>
        {first && (
          <div className="grid grid-cols-4 gap-1">
            {[0, 1, 2, 3].map((i) => (
              <Button
                key={i}
                variant="ghost"
                onClick={() => onMove({ kind: 'set', position: i / 3 })}
              >
                {Math.round((100 * i) / 3)}%
              </Button>
            ))}
          </div>
        )}
      </div>
      <Choice
        label="Target scene"
        value={p.target}
        disabled={held}
        items={scenes.filter((s) => s.id !== p.base).map((s) => [s.id, s.name])}
        change={(target) => set({ target })}
      />
      <Caption>
        Only path levels and smooth LV2 controls move. Bypass, switches and
        capture settings stay at Base.
      </Caption>
      <div className="grid grid-cols-2 gap-4">
        {(['rise_ms', 'fall_ms'] as const).map((k) => (
          <Slider
            key={k}
            label={k === 'rise_ms' ? 'Rise' : 'Fall'}
            value={[p[k]]}
            min={100}
            max={10000}
            step={100}
            readout={(p[k] / 1000).toFixed(1) + ' s'}
            onValueChange={([v]) => set({ [k]: v })}
          />
        ))}
      </div>
      <Choice
        label="Footswitch mode"
        value={p.mode}
        items={Object.entries(modes).map(([id, [name]]) => [id, name])}
        change={(v) => set({ mode: v as MorphMode, binding: null })}
      />
      <Caption>{modes[p.mode][1]}</Caption>
      {p.mode === 'step' && (
        <Slider
          label="Steps"
          min={2}
          max={16}
          step={1}
          readout={p.steps}
          value={[p.steps]}
          onValueChange={([steps]) => set({ steps })}
        />
      )}
      <Choice
        label="MIDI input"
        value={b?.input ?? 'off'}
        items={[
          ['off', 'Screen only'],
          ...Array.from(new Set([...inputs, ...(b ? [b.input] : [])])).map(
            (id): [string, string] => [id, id],
          ),
        ]}
        change={(input) =>
          set({
            binding:
              input === 'off'
                ? null
                : {
                    input,
                    channel: 1,
                    program: !ccOnly,
                    number: ccOnly ? 11 : 8,
                  },
          })
        }
      />
      {!inputs.length && (
        <Caption>
          Enable a controller in MIDI settings to assign a switch.
        </Caption>
      )}
      {b && (
        <>
          {!ccOnly && !first && (
            <Choice
              label="Message"
              value={b.program ? 'pc' : 'cc'}
              items={[
                ['pc', 'Program Change'],
                ['cc', 'Control Change'],
              ]}
              change={(id) => set({ binding: { ...b, program: id === 'pc' } })}
            />
          )}
          {numberFields ? (
            <div className="grid grid-cols-2 items-start gap-4">
              <NumberSteps
                label="Channel"
                value={b.channel}
                min={1}
                max={16}
                onChange={(channel) => set({ binding: { ...b, channel } })}
              />
              <NumberSteps
                label={
                  b.program
                    ? first
                      ? 'First program'
                      : 'Program'
                    : 'CC number'
                }
                value={b.number}
                min={b.program ? 0 : 1}
                max={first ? 124 : b.program ? 127 : 119}
                note={first ? `Uses ${b.number} to ${b.number + 3}` : undefined}
                onChange={(number) => set({ binding: { ...b, number } })}
              />
            </div>
          ) : (
            <>
              <Slider
                label="Channel"
                value={[b.channel]}
                min={1}
                max={16}
                step={1}
                readout={b.channel}
                onValueChange={([channel]) =>
                  channel && set({ binding: { ...b, channel } })
                }
              />
              <Slider
                label={
                  b.program
                    ? first
                      ? 'First PC (wire)'
                      : 'PC (wire)'
                    : 'CC number'
                }
                value={[b.number]}
                min={b.program ? 0 : 1}
                max={first ? 124 : b.program ? 127 : 119}
                step={1}
                readout={
                  first ? String(b.number) + '–' + (b.number + 3) : b.number
                }
                onValueChange={([number]) =>
                  number != null && set({ binding: { ...b, number } })
                }
              />
            </>
          )}
          <Caption>
            Use an unused message. A saved PC assignment takes priority over
            ordinary set list recall on this scene.
          </Caption>
        </>
      )}
      {held && (
        <Caption>Return to Base to change the target or save settings.</Caption>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          variant="ghost"
          disabled={busy || held}
          onClick={() => onSave(true)}
        >
          Clear settings
        </Button>
        <Button disabled={busy || held} onClick={() => onSave(false)}>
          Save Morph
        </Button>
      </div>
    </div>
  );
}
