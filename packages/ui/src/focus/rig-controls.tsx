// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { Power } from '@phosphor-icons/react';
import { useContext, useRef, useState } from 'react';

import { Button } from '../components/ui/button';
import { Slider } from '../components/ui/slider';
import { useMedia } from '../lib/use-media';
import type { BlockModel } from '../widgets/block-editor';
import { NamSize } from '../widgets/nam-size';
import type { NativeBand } from '../widgets/native-band-graph';
import { GearIdentity } from './gear-identity';
import { hasGraph } from './graph-controls';
import { KnobView } from './knob-view';
import { type Block, nameOf } from './rig-model';
import { ToneGraph } from './tone-graph';
import { CaptureInfo, ToneMark } from './tone-source';
function ExactTime({
  min,
  max,
  step,
  value,
  apply,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  apply: (value: number) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <Button
        variant="outline"
        className="rf-exact"
        onClick={() => {
          dialog.current?.querySelector('form')?.reset();
          dialog.current?.showModal();
        }}
      >
        {value} ms
      </Button>
      <dialog ref={dialog} aria-label="Delay time">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const next = Number(new FormData(event.currentTarget).get('time'));
            if (next !== value) apply(next);
            dialog.current?.close();
          }}
        >
          <label>
            Time in milliseconds
            <input
              name="time"
              type="number"
              required
              min={min}
              max={max}
              step={step}
              key={value}
              defaultValue={value}
            />
          </label>
          <div className="rf-title">
            <Button
              variant="outline"
              type="button"
              onClick={() => dialog.current?.close()}
            >
              Cancel
            </Button>
            <Button variant="outline">Apply</Button>
          </div>
        </form>
      </dialog>
    </>
  );
}

type EditProps = {
  locked: boolean;
  block: Block;
  update: (patch: Partial<Block>) => void;
  begin: () => void;
  end: () => void;
  cancel: () => void;
};
export function Inspector({
  block,
  locked,
  update,
  model,
  adjust,
  band,
  details,
  editorLabel,
  original,
  ...events
}: EditProps & {
  model: BlockModel;
  band?: (index: number, value: NativeBand) => void;
  adjust: (patch: Record<string, number>) => void;
  editorLabel?: string;
  /** The saved preset's values, which a knob resets to. */
  original?: BlockModel['controls'];
  details: () => void;
}) {
  const small = useMedia('(max-width: 520px), (max-height: 560px)');
  const [graphOverride, expand] = useState<boolean>();
  const expanded = graphOverride ?? !(small && block.gear.tone);
  const knobs = useContext(KnobView);
  const interactive = hasGraph(model) && !(knobs && !model.bands);
  return (
    <section className="rf-panel" aria-label={editorLabel ?? 'Block editor'}>
      <div className={block.gear.tone ? 'rf-artwork' : undefined}>
        <div className="rf-title">
          {block.gear.tone ? (
            <Button
              variant="ghost"
              className="rf-tone-info"
              onClick={details}
              title="Tone details"
            >
              <span className="sr-only">Tone details</span>
              <ToneMark tone={block.gear.tone} />
              <span>
                {nameOf(block)} · {block.gear.model}
              </span>
            </Button>
          ) : (
            <GearIdentity
              key={block.gear.name}
              gear={{ ...block.gear, name: nameOf(block) }}
            />
          )}
          {interactive && (
            <Button
              className="ml-auto text-xs"
              variant="ghost"
              aria-expanded={expanded}
              title={expanded ? 'Hide graph' : 'Show graph'}
              onClick={() => expand(!expanded)}
            >
              Graph
            </Button>
          )}
          <Button
            variant="outline"
            aria-pressed={block.enabled}
            disabled={locked}
            onClick={() => update({ enabled: !block.enabled })}
          >
            <Power size={19} />
            {block.enabled ? 'On' : 'Bypassed'}
          </Button>
        </div>
        {(block.gear.tone || block.namSize !== undefined) && (
          <div className="rf-capture-row">
            {block.gear.tone && <CaptureInfo compact tone={block.gear.tone} />}
            {block.namSize !== undefined && (
              <div className="rf-nam">
                <NamSize
                  size={block.namSize}
                  name={nameOf(block)}
                  locked={locked}
                  note="This block · Audio restarts briefly"
                  change={(namSize) => update({ namSize })}
                />
              </div>
            )}
          </div>
        )}
      </div>
      {block.gear.pluginUri && !block.ports?.length && (
        <p className="py-2 text-sm">
          Use All controls for available switches and options.
        </p>
      )}
      {knobs && !model.bands?.length ? (
        knobs({
          model,
          original,
          block,
          locked,
          adjust,
          begin: events.begin,
          end: events.end,
          cancel: events.cancel,
        })
      ) : (
        <div className={interactive && expanded ? 'rf-effect' : 'rf-values'}>
          {interactive && expanded && (
            <ToneGraph
              key={model.id}
              model={model}
              disabled={locked}
              adjust={adjust}
              band={band}
            />
          )}
          <div className="rf-tracks">
            <Parameters
              block={block}
              locked={locked}
              update={update}
              {...events}
            />
          </div>
        </div>
      )}
    </section>
  );
}

export function Parameters({
  block,
  locked,
  update,
  begin,
  end,
  cancel,
  compact,
  index,
}: EditProps & { compact?: boolean; index?: number }) {
  const slot = block.slot;
  return (block.gear.controls ?? slot.controls).map((label, i, labels) => {
    if (compact && i !== (index ?? labels.length - 1)) return null;
    const port = block.ports?.[i];
    const time = label === 'Time' && i === 0 && port?.unit === 'ms';
    const db =
      ['NAM', 'IR'].includes(slot.type) ||
      block.id === 'eq' ||
      block.id === 'gate';
    const unit =
      port?.unit?.trim() ?? (port ? '' : time ? 'ms' : db ? 'dB' : '%');
    const current = block.values[i];
    if (current === undefined) return null;
    const readout = Number(current.toFixed(5)) + (unit ? ' ' + unit : '');
    return (
      <Slider
        key={port?.id ?? label}
        label={compact ? nameOf(block) + ' · ' + label : label}
        value={[current]}
        aria-valuetext={readout}
        disabled={locked}
        readout={
          time && !locked ? (
            <ExactTime
              min={port!.min}
              max={port!.max}
              step={port!.step ?? 1}
              value={current}
              apply={(value) =>
                update({ values: [value, ...block.values.slice(1)] })
              }
            />
          ) : (
            readout
          )
        }
        min={port?.min ?? 0}
        max={port?.max ?? 100}
        step={port?.step ?? 1}
        onPointerDown={begin}
        onPointerUp={end}
        onPointerCancel={() => {
          cancel();
          end();
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') cancel();
        }}
        onValueChange={([next]) => {
          if (next !== undefined)
            update({
              values: block.values.map((value, n) => (n === i ? next : value)),
            });
        }}
      />
    );
  });
}
