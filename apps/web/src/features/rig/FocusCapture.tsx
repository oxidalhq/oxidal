import { type ReactNode, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import { FilterSelect } from '@oxidal/design-system/components/filter-select';
import { Slider } from '@oxidal/design-system/components/slider';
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
import { NamSize } from '@oxidal/design-system/widgets/nam-size';

import { toneImage } from '../../api';
import { toneLink } from '../../toneLink';
import { blockNamSize } from './blockNamSize';
import { key } from './mixedRigViewModel';
import type { RigViewProps } from './useMixedRigSession';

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
  const block = (name: string) =>
    vm.visibleControls.find(
      (c) =>
        c.target.kind === 'native' &&
        c.target.parameter === `block:${eqBlock?.block_id}:${name}`,
    );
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
      <div className="grid min-w-0 items-center gap-x-5 gap-y-1 py-2 @min-[570px]:grid-cols-2">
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
          {control && selectedCapture && variants.length > 1 && (
            <FilterSelect
              label="Model variant"
              className="w-full min-w-0"
              all={null}
              disabled={busy || disabled}
              value={String(selectedCapture.active_model ?? '')}
              base={String(selectedCapture.active_model ?? '')}
              options={variants.map((v) => [String(v.id), v.name])}
              onValue={(value) => {
                const variant = variants.find((v) => String(v.id) === value);
                const current = rig.current.current;
                if (
                  !vm.selected ||
                  !variant ||
                  busy ||
                  disabled ||
                  variant.id === selectedCapture.active_model ||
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
                        model_id: variant.id,
                      },
                    },
                  },
                  true,
                  vm.state,
                );
              }}
            />
          )}
          <ModelSize
            rig={rig}
            vm={vm}
            busy={busy || disabled}
            label={tone?.title ?? label}
          />
        </div>
        <div className="focus-effect-values min-w-0">
          {['inputGain', 'outputGain', 'mix', 'normalize'].map((name) => {
            const raw = block(name);
            const c = raw && controls.find((c) => c.id === key(raw));
            if (!c || !raw) return null;
            if (c.toggle)
              return (
                <label
                  key={c.id}
                  className="flex min-h-11 items-center justify-between gap-3 rounded-md bg-muted/40 px-2.5 text-sm font-medium"
                >
                  {c.label}
                  <Switch
                    aria-label={c.label}
                    checked={c.value === 1}
                    disabled={disabled}
                    onCheckedChange={(on) => onChange(c.id, on ? 1 : 0)}
                  />
                </label>
              );
            const readout =
              c.display ??
              (name === 'mix'
                ? (100 * c.value).toFixed(1) + '%'
                : ((c.value - 0.5) * 48).toFixed(1) + ' dB');
            return (
              <Slider
                key={c.id}
                label={c.label}
                min={c.min}
                max={c.max}
                step={c.step}
                value={[c.value]}
                disabled={disabled}
                readout={readout}
                aria-valuetext={readout}
                onValueChange={([value]) => {
                  if (value !== undefined) onChange(c.id, value);
                }}
              />
            );
          })}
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
