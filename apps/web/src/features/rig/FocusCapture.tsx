// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { ArrowsLeftRight, Faders } from '@phosphor-icons/react';
import { type ReactNode, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import { Switch } from '@oxidal/design-system/components/switch';
import type { GlyphKey } from '@oxidal/design-system/lib/block-glyphs';
import { safeLink } from '@oxidal/design-system/lib/links';
import { modelCount } from '@oxidal/design-system/lib/model-count';
import { usePhotoAttempt } from '@oxidal/design-system/lib/photo-retry';
import type { BlockControl } from '@oxidal/design-system/widgets/block-editor';
import { BlockIdentity } from '@oxidal/design-system/widgets/block-identity';
import { BlockPanelGroups } from '@oxidal/design-system/widgets/block-panel-groups';
import {
  type BlockSource,
  CreatorBadge,
  ExpandablePicture,
  ProviderMark,
} from '@oxidal/design-system/widgets/block-source';
import { CaptureArt } from '@oxidal/design-system/widgets/capture-art';
import { EffectKnobs } from '@oxidal/design-system/widgets/effect-knobs';
import { GetPhoto } from '@oxidal/design-system/widgets/get-photo';
import { MatchDrive } from '@oxidal/design-system/widgets/match-drive';
import { NamSize } from '@oxidal/design-system/widgets/nam-size';
import {
  type PackModel,
  PackModels,
} from '@oxidal/design-system/widgets/pack-models';

import { toneImage } from '../../api';
import { toneLink } from '../../toneLink';
import { trimFor, useGuitars } from '../../useGuitars';
import { blockNamSize } from './blockNamSize';
import { captureDrive, driveChanges } from './captureDrive';
import { key } from './mixedRigViewModel';
import { useInterfaceLevel } from './useInterfaceLevel';
import type { RigViewProps } from './useMixedRigSession';
import { usePackModels } from './usePackModels';

type Props = RigViewProps & {
  label: string;
  source?: BlockSource;
  /** The block's symbol, which picks the drawing shown without a photo. */
  glyph?: GlyphKey;
  controls: BlockControl[];
  disabled: boolean;
  busy: boolean;
  visual: ReactNode;
  irStereo: ReactNode;
  power: ReactNode;
  /** Which scenes the knobs change. */
  scope?: ReactNode;
  onChange: (id: string, value: number) => void;
  onReplace?: () => void;
  onAll: () => void;
  onRouting: () => void;
};

type Tone = Extract<BlockSource, { kind: 'tone3000' }>;

function CaptureCredit({ tone, glyph }: { tone: Tone; glyph?: GlyphKey }) {
  const attempt = usePhotoAttempt();
  const shown = `${tone.image} ${attempt}`;
  const [missing, setMissing] = useState('');
  const profile = safeLink(tone.creator.profile);
  const page = safeLink(tone.page);
  const by = tone.creator.username
    ? '@' + tone.creator.username
    : tone.creator.name;
  return (
    // The creator and licence arrive later; keep their lines free.
    <BlockIdentity
      className="min-h-32"
      picture={
        <ExpandablePicture
          key={tone.image ? shown : tone.title}
          source={tone}
          placeholder={
            <CaptureArt glyph={glyph} square className="size-full" />
          }
          onMissing={() => setMissing(shown)}
          className="size-20 rounded-xl @min-[570px]:size-28"
        />
      }
      mark={<ProviderMark source={tone} />}
      title={tone.title}
      details={[
        tone.gear,
        tone.format,
        modelCount(tone.models, tone.onDevice),
        tone.licence,
      ]}
    >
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
      {tone.image && missing === shown && <GetPhoto src={tone.image} />}
      {tone.description && (
        <details className="max-h-28 overflow-auto">
          <summary className="cursor-pointer">Creator description</summary>
          <p className="whitespace-pre-line">{tone.description}</p>
        </details>
      )}
    </BlockIdentity>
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
    <div className="mt-1 min-w-0">
      <NamSize
        name={label}
        size={size.value}
        display={size.display}
        locked={busy}
        note="Audio restarts briefly"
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

/** Off unless the player turns it on; it says why where it cannot work. */
function CaptureDrive({
  rig,
  vm,
  busy,
  label,
}: Pick<Props, 'rig' | 'vm' | 'busy' | 'label'>) {
  const device = useInterfaceLevel();
  const { profiles } = useGuitars();
  const control = vm.state.control;
  const node = vm.selected?.id;
  const drive =
    node == null
      ? undefined
      : captureDrive(
          control,
          node,
          vm.eqBlock?.block_id,
          device,
          profiles && profiles !== 'unsupported'
            ? trimFor(profiles)
            : undefined,
        );
  if (!drive || node == null) return null;
  async function change(on: boolean) {
    if (!drive || node == null || busy) return;
    for (const { parameter, value } of driveChanges(drive, on, device)) {
      const now = rig.current.current?.control;
      // Another preset is playing by now: leave it alone.
      if (!now || now.session !== control?.session) return;
      const done = await rig.command({
        kind: 'authoring',
        command: {
          session: now.session,
          expected_revision: now.revision,
          node,
          action: { kind: 'parameter', parameter, value },
        },
      });
      if (!done) return;
    }
  }
  return (
    <MatchDrive
      name={label}
      drive={drive}
      locked={busy}
      onChange={(on) => void change(on)}
    />
  );
}

/** The worker owns model selection and display units. BlockBox queues scalar changes. */
export function FocusCapture({
  rig,
  vm,
  label,
  source,
  glyph,
  controls,
  disabled,
  busy,
  visual,
  irStereo,
  power,
  scope,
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
  const reading = selectedToneId != null && pack === null;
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
  // A file on its own has no other model to choose.
  const chooses = selectedToneId != null || (list?.models.length ?? 0) > 1;
  return (
    <section aria-label="Block editor" className="focus-effect">
      <BlockPanelGroups
        identity={
          <>
            {tone ? (
              <CaptureCredit
                tone={
                  // The playing file is on this device even when the capture
                  // lists no other files of the tone.
                  selectedCapture && !selectedCapture.ir_image
                    ? { ...tone, onDevice: Math.max(variants.length, 1) }
                    : tone
                }
                glyph={glyph}
              />
            ) : (
              // A file from elsewhere has no photo, creator or page to show.
              <BlockIdentity
                picture={
                  <CaptureArt
                    glyph={glyph}
                    square
                    className="size-20 shrink-0 rounded-xl border border-border @min-[570px]:size-28"
                  />
                }
                title={label}
                details={[
                  selectedCapture?.ir_image ? 'IR' : 'NAM',
                  'File on this device',
                ]}
              >
                {!chooses && model && model !== label && (
                  <span>Playing {model}</span>
                )}
              </BlockIdentity>
            )}
            {chooses && (
              <PackModels
                models={list?.models ?? []}
                current={playingName ?? model}
                loading={reading}
                expected={tone?.models}
                disabled={busy || disabled}
                note={
                  list?.note ??
                  (pack === 'failed' && !list
                    ? 'Connect to the internet and sign in to TONE3000 to see the other models.'
                    : undefined)
                }
                onPlay={(id) => {
                  const local = variants.find((v) => 'v' + v.id === id);
                  if (local) selectVariant(local.id);
                  else get(id);
                }}
                onGet={eqBlock ? get : undefined}
              />
            )}
          </>
        }
        power={power}
        scope={scope}
        actions={
          <>
            <Button
              size="sm"
              variant="outline"
              className="aria-expanded:bg-accent"
              aria-expanded={graph}
              onClick={() => setGraph(!graph)}
            >
              Graph
            </Button>
            {onReplace && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy || disabled}
                onClick={onReplace}
              >
                <ArrowsLeftRight /> Change model
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={onAll}>
              <Faders /> All controls
            </Button>
            <Button size="sm" variant="outline" onClick={onRouting}>
              Routing
            </Button>
          </>
        }
      >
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
        <ModelSize
          rig={rig}
          vm={vm}
          busy={busy || disabled}
          label={tone?.title ?? label}
        />
        <CaptureDrive
          rig={rig}
          vm={vm}
          busy={busy || disabled}
          label={tone?.title ?? label}
        />
        {irStereo}
      </BlockPanelGroups>
      <div hidden={!graph} className="pt-3">
        {visual}
      </div>
    </section>
  );
}
