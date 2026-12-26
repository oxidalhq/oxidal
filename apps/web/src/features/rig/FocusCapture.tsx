// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { type ReactNode, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import { Switch } from '@oxidal/design-system/components/switch';
import { safeLink } from '@oxidal/design-system/lib/links';
import { modelCount } from '@oxidal/design-system/lib/model-count';
import type { BlockControl } from '@oxidal/design-system/widgets/block-editor';
import {
  type BlockSource,
  CreatorBadge,
  ExpandablePicture,
  ProviderMark,
} from '@oxidal/design-system/widgets/block-source';
import { EffectKnobs } from '@oxidal/design-system/widgets/effect-knobs';
import { NamSize } from '@oxidal/design-system/widgets/nam-size';
import {
  type PackModel,
  PackModels,
} from '@oxidal/design-system/widgets/pack-models';

import { toneImage } from '../../api';
import { toneLink } from '../../toneLink';
import { blockNamSize } from './blockNamSize';
import { key } from './mixedRigViewModel';
import type { RigViewProps } from './useMixedRigSession';
import { usePackModels } from './usePackModels';

type Props = RigViewProps & {
  label: string;
  source?: BlockSource;
  controls: BlockControl[];
  disabled: boolean;
  busy: boolean;
  visual: ReactNode;
  irStereo: ReactNode;
  power: ReactNode;
  onChange: (id: string, value: number) => void;
  onReplace?: () => void;
  onAll: () => void;
  onRouting: () => void;
};

type Tone = Extract<BlockSource, { kind: 'tone3000' }>;

function CaptureCredit({ tone, model }: { tone: Tone; model?: string }) {
  const profile = safeLink(tone.creator.profile);
  const page = safeLink(tone.page);
  const by = tone.creator.username
    ? '@' + tone.creator.username
    : tone.creator.name;
  return (
    <div className="flex min-w-0 items-center gap-3">
      <ExpandablePicture
        key={tone.image ?? tone.title}
        source={tone}
        className="size-20 rounded-xl @min-[570px]:size-28"
      />
      <div className="grid min-w-0 gap-1 text-xs wrap-anywhere">
        <ProviderMark source={tone} />
        <strong className="text-sm">{tone.title}</strong>
        {model && model !== tone.title && <span>Playing {model}</span>}
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm [&_a]:underline [&_a]:decoration-wire [&_a]:underline-offset-4 [&_a]:hover:text-brand">
          {by && (
            <CreatorBadge src={tone.creator.avatar} name={tone.creator.name} />
          )}
          {profile && by ? (
            <a
              href={profile}
              title={tone.creator.name}
              target="_blank"
              rel="noopener noreferrer"
            >
              {by}
            </a>
          ) : (
            by
          )}
          {page && (
            <a href={page} target="_blank" rel="noopener noreferrer">
              View {tone.format === 'IR' ? 'IR' : 'capture'} ↗
            </a>
          )}
        </div>
        {tone.description && (
          <details className="max-h-28 overflow-auto">
            <summary className="cursor-pointer">Creator description</summary>
            <p className="whitespace-pre-line">{tone.description}</p>
          </details>
        )}
        <span className="text-muted-foreground">
          {[
            tone.gear,
            tone.format,
            modelCount(tone.models, tone.onDevice),
            tone.licence,
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </div>
    </div>
  );
}

function ModelSize({
  rig,
  vm,
  busy,
  label,
}: Pick<Props, 'rig' | 'vm' | 'busy' | 'label'>) {
  const { state, selected, eqBlock } = vm;
  const control = state.control;
  const size = blockNamSize(
    control?.authoring?.find((row) => row.node === selected?.id)?.status
      .settings,
    eqBlock?.block_id,
  );
  if (!size || !control || !selected || !eqBlock) return null;
  return (
    <div className="grid min-w-0 gap-1 text-xs">
      <NamSize
        name={label}
        size={size.value}
        display={size.display}
        locked={busy}
        note="This block · Audio restarts briefly"
        change={(next) => {
          const current = rig.current.current;
          if (
            busy ||
            !current?.control ||
            current.control.session !== control.session ||
            current.control.revision !== control.revision ||
            current.control.scene !== control.scene ||
            current.configured?.revision !== state.configured?.revision
          )
            return;
          // Bind the command to the displayed revision. Never retry a size change on a newer rig.
          void rig.command(
            {
              kind: 'authoring',
              command: {
                session: control.session,
                expected_revision: control.revision,
                node: selected.id,
                action: {
                  kind: 'parameter',
                  parameter: size.target,
                  value: next,
                },
              },
            },
            true,
            state,
          );
        }}
      />
    </div>
  );
}

/** The worker owns model selection and display units. BlockBox queues scalar changes. */
export function FocusCapture({
  rig,
  vm,
  label,
  source,
  controls,
  disabled,
  busy,
  visual,
  irStereo,
  power,
  onChange,
  onReplace,
  onAll,
  onRouting,
}: Props) {
  const [graph, setGraph] = useState(false);
  const { selectedCapture, selectedToneId, eqBlock } = vm;
  const variants = selectedCapture?.variants ?? [];
  const control = vm.state.control;
  const model = selectedCapture?.variants?.find(
    (v) => v.id === selectedCapture.active_model,
  )?.name;
  const pack = usePackModels(
    selectedToneId,
    selectedCapture?.ir_image ? 'ir' : 'nam',
  );
  const playingName =
    model ??
    (variants.length
      ? undefined
      : pack && pack !== 'failed' && pack.local.size === 1
        ? [...pack.local][0]
        : undefined);
  /** Switch among the models the block already holds; the worker applies it. */
  function selectVariant(id: number) {
    const current = rig.current.current;
    if (
      !control ||
      !selectedCapture ||
      !vm.selected ||
      busy ||
      disabled ||
      id === selectedCapture.active_model ||
      !current?.control ||
      current.control.session !== control.session ||
      current.control.revision !== control.revision ||
      current.control.scene !== control.scene ||
      current.configured?.revision !== vm.state.configured?.revision
    )
      return;
    void rig.command(
      {
        kind: 'authoring',
        command: {
          session: control.session,
          expected_revision: control.revision,
          node: vm.selected.id,
          action: {
            kind: 'select_model',
            block_id: selectedCapture.id,
            model_id: id,
          },
        },
      },
      true,
      vm.state,
    );
  }
  /** Any other model of the tone: get it, play it here, then keep or go back. */
  function get(id: string) {
    const model =
      pack && pack !== 'failed'
        ? pack.models.find((m) => 't' + m.id === id)
        : undefined;
    if (
      !model ||
      selectedToneId == null ||
      !vm.selected ||
      !eqBlock ||
      busy ||
      disabled
    )
      return;
    rig.setPicker({
      opening: vm.state,
      node: vm.selected.id,
      target: eqBlock.block_id,
      name: 'Selected model',
      insert: false,
      start: { tone: selectedToneId, model: model.id, label: model.name },
    });
  }
  // The tone's models from TONE3000, matched by name to the files the block
  // and the device hold. Without TONE3000, the block's own models only.
  const list: { models: PackModel[]; note?: string } | undefined = (() => {
    if (!control || !selectedCapture) return undefined;
    const held = new Map(variants.map((v) => [v.name, v]));
    if (pack && pack !== 'failed' && pack.models.length) {
      return {
        models: pack.models.map((m) => {
          const variant = held.get(m.name);
          return {
            id: variant ? 'v' + variant.id : 't' + m.id,
            name: m.name,
            detail: m.detail,
            // The block's own model is on the device, wherever its file came from.
            onDevice:
              !!variant ||
              pack.local.has(m.name) ||
              m.id === selectedCapture.model_id,
            playing: variants.length
              ? m.name === playingName
              : selectedCapture.model_id != null
                ? m.id === selectedCapture.model_id
                : m.name === playingName,
          };
        }),
      };
    }
    if (variants.length < 2) return undefined;
    return {
      models: variants.map((v) => ({
        id: 'v' + v.id,
        name: v.name,
        onDevice: true,
        playing: v.id === selectedCapture.active_model,
      })),
      note:
        pack === 'failed'
          ? 'Only the models in this block are listed. Connect to the internet and sign in to TONE3000 to see the others.'
          : undefined,
    };
  })();
  const block = (name: string) =>
    vm.visibleControls.find(
      (c) =>
        c.target.kind === 'native' &&
        c.target.parameter === `block:${eqBlock?.block_id}:${name}`,
    );
  // The engine keeps these from 0 to 1. The knobs show dB, or % for Mix.
  const levels = ['inputGain', 'outputGain', 'mix'].flatMap((name) => {
    const raw = block(name);
    const control = raw && controls.find((c) => c.id === key(raw));
    if (!raw || !control) return [];
    const percent = name === 'mix';
    const toShown = (v: number) => (percent ? v * 100 : (v - 0.5) * 48);
    const toRaw = (v: number) => (percent ? v / 100 : v / 48 + 0.5);
    return [
      {
        control,
        saved: raw.saved,
        toShown,
        toRaw,
        scale: (c: BlockControl): BlockControl => ({
          ...c,
          value: toShown(c.value),
          min: toShown(c.min),
          max: toShown(c.max),
          step: percent ? 1 : 0.1,
          unit: percent ? '%' : 'dB',
        }),
      },
    ];
  });
  const rawNormalize = block('normalize');
  const normalize =
    rawNormalize && controls.find((c) => c.id === key(rawNormalize));
  // A known tone ID can still open its cached picture without the catalogue.
  const tone: Tone | undefined =
    source?.kind === 'tone3000'
      ? source
      : selectedToneId != null
        ? {
            kind: 'tone3000',
            title: model ?? label,
            // Leave the creator blank until the catalogue says who made it.
            creator: { name: '' },
            licence: '',
            page: toneLink({ id: selectedToneId, url: '' }),
            image: toneImage(selectedToneId),
            format: selectedCapture?.ir_image ? 'IR' : undefined,
          }
        : undefined;
  return (
    <section aria-label="Block editor" className="focus-effect">
      <div className="grid min-w-0 items-start gap-x-5 gap-y-1 py-2 @min-[570px]:grid-cols-2">
        <div className="grid min-w-0 gap-2">
          {tone ? (
            <CaptureCredit
              tone={
                // The playing file is on this device even when the capture
                // lists no other files of the tone.
                selectedCapture && !selectedCapture.ir_image
                  ? { ...tone, onDevice: Math.max(variants.length, 1) }
                  : tone
              }
              model={variants.length > 1 ? undefined : model}
            />
          ) : (
            <strong className="text-sm wrap-anywhere">{model ?? label}</strong>
          )}
          {list && (
            <PackModels
              models={list.models}
              disabled={busy || disabled}
              note={list.note}
              onPlay={(id) => {
                const local = variants.find((v) => 'v' + v.id === id);
                if (local) selectVariant(local.id);
                else get(id);
              }}
              onGet={eqBlock ? get : undefined}
            />
          )}
          <ModelSize
            rig={rig}
            vm={vm}
            busy={busy || disabled}
            label={tone?.title ?? label}
          />
        </div>
        {/* A tone can list many models. The knobs stay in view beside them, and
            come first where there is one column. */}
        <div className="order-first min-w-0 @min-[570px]:sticky @min-[570px]:top-0 @min-[570px]:order-none">
          <EffectKnobs
            name={label}
            controls={levels.map(({ control, scale }) => scale(control))}
            saved={Object.fromEntries(
              levels.flatMap(({ control, saved, toShown }) =>
                saved == null ? [] : [[control.id, toShown(saved)]],
              ),
            )}
            on
            disabled={disabled}
            onChange={(id, value) => {
              const level = levels.find((l) => l.control.id === id);
              if (level) onChange(id, level.toRaw(value));
            }}
          />
          {normalize && (
            <label className="flex min-h-11 items-center justify-between gap-3 rounded-md bg-muted/40 px-2.5 text-sm font-medium">
              {normalize.label}
              <Switch
                aria-label={normalize.label}
                checked={normalize.value === 1}
                disabled={disabled}
                onCheckedChange={(on) => onChange(normalize.id, on ? 1 : 0)}
              />
            </label>
          )}
        </div>
        {irStereo}
      </div>
      <div className="flex flex-wrap items-center border-t border-border">
        <Button
          variant="ghost"
          aria-expanded={graph}
          onClick={() => setGraph(!graph)}
        >
          Graph
        </Button>
        {onReplace && (
          <Button
            variant="ghost"
            disabled={busy || disabled}
            onClick={onReplace}
          >
            Change model
          </Button>
        )}
        <Button variant="ghost" onClick={onAll}>
          All controls
        </Button>
        <Button variant="ghost" onClick={onRouting}>
          Routing
        </Button>
        <div className="ml-auto">{power}</div>
      </div>
      <div hidden={!graph}>{visual}</div>
    </section>
  );
}
