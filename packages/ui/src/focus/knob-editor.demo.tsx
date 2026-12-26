// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { Power } from '@phosphor-icons/react';
import { useState } from 'react';

import './rig-focus.css';
import { Button } from '../components/ui/button';
import { blocksOf } from '../lib/route';
import { PresetActions } from '../patterns/rig-edit-history';
import type { BlockModel } from '../widgets/block-editor';
import { EffectKnobs } from '../widgets/effect-knobs';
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
  shape,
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
  shape?: 'knob' | 'bar';
}) {
  const adjustable = model.controls.filter(
    (c) => !c.toggle && !c.hidden && c.max > c.min,
  );
  const main = adjustable.filter((c) => c.main);
  return (
    <EffectKnobs
      name={nameOf(block)}
      role={model.role ?? model.kind}
      controls={(main.length ? main : adjustable).slice(0, 6)}
      saved={
        original && Object.fromEntries(original.map((c) => [c.id, c.value]))
      }
      on={block.enabled}
      disabled={locked}
      loading={loading}
      shape={shape}
      input={{ level: -18.2, simulated: true }}
      onBegin={begin}
      onEnd={end}
      onCancel={cancel}
      onChange={(id, value) => adjust({ [id]: value })}
    />
  );
}

function KnobEditor({
  session,
  model,
  block,
  shape,
}: ReturnType<typeof useEffectBlock> & { shape?: 'knob' | 'bar' }) {
  const { begin, end, cancel, update, locked } = session.controls(block);
  const on = block.enabled;
  return (
    <section
      className="rf-panel"
      aria-label={
        nameOf(block) + (shape === 'bar' ? ' with bars' : ' with knobs')
      }
    >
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
        shape={shape}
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

/** One block with knobs and with wide bars, sharing one sound. */
export function ShapeStudy({ effect }: { effect: Effect }) {
  const study = useEffectBlock(effect);
  return (
    <div className="grid content-start gap-4 md:grid-cols-2">
      <KnobEditor {...study} />
      <KnobEditor {...study} shape="bar" />
    </div>
  );
}
