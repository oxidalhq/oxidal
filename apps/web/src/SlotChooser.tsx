// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { ArrowLeft, MagnifyingGlass } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetHeader,
} from '@oxidal/design-system/components/sheet';
import { Loading } from '@oxidal/design-system/components/states';
import { Caption } from '@oxidal/design-system/components/text';
import {
  BranchChoice,
  EffectChoices,
  EffectFilters,
  type EffectOption,
  EffectPlacement,
} from '@oxidal/design-system/patterns/block-chooser';

import {
  type EffectPacks,
  effectPacks,
  installedLv2,
  type Lv2Plugin,
} from './api';
import {
  EFFECT_TYPES,
  effectGlyph,
  effectSource,
  type EffectType,
  effectType,
} from './effectCatalog';
import { GearIcon } from './GearIcon';
import { friendlyError } from './lib/friendlyError';
import { lv2Source } from './lv2Source';
import { lv2EffectProblem } from './rigDraft';
import type { Placement } from './slotEffects';

/**
 * What goes in an empty slot: an amp/pedal capture or a cab/room straight into
 * the chain, or an effect. Effects cannot enter a TONE3000 chain, so for one
 * the player chooses before it, after it, or a split beside it; that makes a
 * new preset with effects and leaves the original as it is.
 * @see docs/interface.md
 */
export function SlotChooser({
  sampleRate,
  presetName,
  modified,
  allowEffects,
  modelsAllowed = true,
  choosePosition = false,
  parallelPath = false,
  afterNativeChain = false,
  placement,
  newPreset = false,
  effectTitle = 'Add an effect',
  onModel,
  onEffect,
  onBranch,
  onCancel,
}: {
  sampleRate: number;
  presetName: string;
  /** The sounding native chain has confirmed unsaved edits. */
  modified: boolean;
  allowEffects: boolean;
  /** False at the end of a lane: only an effect fits there. */
  modelsAllowed?: boolean;
  /** The player chooses an available native position after the model type. */
  choosePosition?: boolean;
  /** The selected block will start a new parallel path at this connection. */
  parallelPath?: boolean;
  /** Effects and splits start after the native chain when adding at an internal slot. */
  afterNativeChain?: boolean;
  /** 'here' adds an effect at this slot, with no before/after/split step. */
  placement?: 'here';
  /**
   * Adding an effect makes a new preset on another engine (a TONE3000-only
   * preset): the chooser says so and asks first. Otherwise it adds at once.
   */
  newPreset?: boolean;
  /** The effect step's title, such as "Replace with…" for Replace…. */
  effectTitle?: string;
  onModel: (format: 'nam' | 'ir') => void;
  onEffect: (plugin: Lv2Plugin, placement: Placement) => void;
  onBranch?: () => void;
  onCancel: () => void;
}) {
  const [step, setStep] = useState<'kind' | 'effect' | 'place' | 'confirm'>(
    modelsAllowed || newPreset || onBranch ? 'kind' : 'effect',
  );
  const [returnFocus] = useState(
    () => document.activeElement as HTMLElement | null,
  );
  const [packs, setPacks] = useState<EffectPacks['packs']>([]);
  const [plugins, setPlugins] = useState<Lv2Plugin[] | null>(null);
  const [plugin, setPlugin] = useState<Lv2Plugin | null>(null);
  const [query, setQuery] = useState('');
  const [type, setType] = useState<EffectType | null>(null);
  const [source, setSource] = useState<string | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (step !== 'effect' || plugins) return;
    const abort = new AbortController();
    installedLv2(sampleRate)
      .then((all) => {
        if (abort.signal.aborted) return;
        setPlugins(
          // Our own effects first, then the rest by name.
          [...all].sort(
            (a, b) =>
              Number(!a.uri.startsWith('urn:oxidal:')) -
                Number(!b.uri.startsWith('urn:oxidal:')) ||
              a.name.localeCompare(b.name),
          ),
        );
      })
      .catch((cause) => {
        if (!abort.signal.aborted)
          setError(friendlyError(cause, 'read the available blocks'));
      });
    return () => abort.abort();
  }, [step, plugins, sampleRate]);
  useEffect(() => {
    if (step !== 'effect') return;
    const abort = new AbortController();
    void effectPacks().then(
      (state) => {
        if (!abort.signal.aborted) setPacks(state.packs);
      },
      () => {},
    );
    return () => abort.abort();
  }, [step]);
  const found = query.trim().toLowerCase();
  // The reason an effect cannot be added here, shown beside it.
  const unavailable = (p: Lv2Plugin) => lv2EffectProblem(p);
  const usable = (p: Lv2Plugin) => !unavailable(p);
  // Only the types and sources that have effects here are offered.
  const types = EFFECT_TYPES.filter((t) =>
    plugins?.some((p) => usable(p) && effectType(p) === t),
  );
  const sources = [
    ...new Set(plugins?.filter(usable).map(effectSource) ?? []),
  ].sort(
    (a, b) =>
      Number(a !== 'Oxidal') - Number(b !== 'Oxidal') || a.localeCompare(b),
  );
  const shown = (plugins ?? [])
    .filter(
      (p) =>
        (!type || effectType(p) === type) &&
        (!source || effectSource(p) === source) &&
        (p.name.toLowerCase().includes(found) ||
          effectSource(p).toLowerCase().includes(found) ||
          effectType(p).toLowerCase().includes(found)),
    )
    // Effects that cannot run here go last.
    .sort((a, b) => Number(!usable(a)) - Number(!usable(b)));
  const options: EffectOption[] = shown.map((effect) => ({
    id: effect.uri,
    label: effect.name,
    from: effectSource(effect) === 'Oxidal' ? 'oxidal' : 'lv2',
    kind: effectType(effect),
    glyph: effectGlyph(effect),
    origin: lv2Source(effect, packs),
    disabledReason: unavailable(effect),
  }));
  if (!type && !source) {
    for (const pack of packs) {
      if (
        !pack.installed &&
        `${pack.name} ${pack.package}`.toLowerCase().includes(found)
      )
        options.push({
          id: `pack:${pack.id}`,
          label: pack.name,
          kind: 'Effect pack',
          from: 'lv2',
          pack: pack.name,
          installed: false,
        });
    }
  }
  // Adding an effect makes a new preset that plays on another engine: say
  // so and ask before anything changes the sound.
  const [where, setWhere] = useState<'before' | 'after' | 'split'>('after');
  const [branch, setBranch] = useState(false);
  const openEffect = (id: string) => {
    const effect = shown.find((item) => item.uri === id);
    if (!effect || !usable(effect)) return;
    if (placement === 'here' && !newPreset) return onEffect(effect, 'after');
    setPlugin(effect);
    if (placement === 'here' || branch) {
      setWhere(branch ? 'split' : 'after');
      setStep('confirm');
    } else setStep('place');
  };
  return (
    <Sheet open onOpenChange={(open) => !open && onCancel()}>
      <SheetContent
        onOpenChange={(open) => !open && onCancel()}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocus?.focus({ preventScroll: true });
        }}
        className="md:w-[min(30rem,100vw)]"
      >
        <SheetHeader
          title={
            step === 'kind'
              ? parallelPath
                ? 'Add to a parallel path'
                : 'Add a block'
              : step === 'effect'
                ? effectTitle
                : step === 'confirm'
                  ? 'Play an unsaved Oxidal preset?'
                  : 'Where should it go?'
          }
          description={
            step === 'place'
              ? 'A TONE3000 chain plays as one piece, so effects go around it.'
              : parallelPath
                ? 'The new block goes on a parallel path at this connection.'
                : afterNativeChain && allowEffects
                  ? 'Models go inside this chain. Effects go after it.'
                  : placement === 'here'
                    ? 'It goes where you pressed +.'
                    : undefined
          }
        />
        <SheetBody className="grid content-start gap-3">
          {(step === 'place' ||
            (step === 'effect' &&
              (modelsAllowed || newPreset || onBranch))) && (
            <Button
              size="sm"
              variant="ghost"
              className="w-fit"
              onClick={() => {
                setBranch(false);
                setStep(step === 'place' ? 'effect' : 'kind');
              }}
            >
              <ArrowLeft /> Back
            </Button>
          )}
          {step === 'kind' && (
            <div className="grid divide-y divide-border">
              {newPreset && !modelsAllowed && (
                <Caption className="py-2">
                  All model slots are filled. Effects can still go around the
                  chain.
                </Caption>
              )}
              {modelsAllowed && (
                <Button
                  variant="ghost"
                  type="button"
                  className="grid h-auto min-h-touch grid-cols-[2rem_minmax(0,1fr)] justify-start gap-3 rounded-none px-0 py-3 text-left whitespace-normal [&_svg]:size-7 [&>span]:grid [&>span]:gap-0.5"
                  onClick={() => onModel('nam')}
                >
                  <GearIcon gear="amp" />
                  <span>
                    <strong>Amp, pedal or rig capture</strong>
                    <span>
                      {choosePosition
                        ? 'Choose a position and a NAM model.'
                        : 'A NAM model, straight into this slot.'}
                    </span>
                  </span>
                </Button>
              )}
              {modelsAllowed && (
                <Button
                  variant="ghost"
                  type="button"
                  className="grid h-auto min-h-touch grid-cols-[2rem_minmax(0,1fr)] justify-start gap-3 rounded-none px-0 py-3 text-left whitespace-normal [&_svg]:size-7 [&>span]:grid [&>span]:gap-0.5"
                  onClick={() => onModel('ir')}
                >
                  <GearIcon gear="ir" />
                  <span>
                    <strong>Cabinet or room</strong>
                    <span>
                      {choosePosition
                        ? 'Choose a position and an impulse response.'
                        : 'An impulse response, straight into this slot.'}
                    </span>
                  </span>
                </Button>
              )}
              {allowEffects && (
                <Button
                  variant="ghost"
                  type="button"
                  className="grid h-auto min-h-touch grid-cols-[2rem_minmax(0,1fr)] justify-start gap-3 rounded-none px-0 py-3 text-left whitespace-normal [&_svg]:size-7 [&>span]:grid [&>span]:gap-0.5"
                  onClick={() => {
                    setBranch(false);
                    setStep('effect');
                  }}
                >
                  <GearIcon gear="" name="Effect" />
                  <span>
                    <strong>Effect</strong>
                    <span>
                      {afterNativeChain
                        ? 'Add a compatible LV2 effect after the TONE3000 chain.'
                        : placement === 'here'
                          ? 'Pitch, Hold, delay and other effects, added here.'
                          : 'Pitch, Hold, delay and other effects, before, after or beside this chain.'}
                    </span>
                  </span>
                </Button>
              )}
              {(onBranch || (newPreset && allowEffects)) && (
                <BranchChoice
                  beside={newPreset}
                  atConnection={!newPreset && !afterNativeChain}
                  onClick={() => {
                    if (onBranch) onBranch();
                    else {
                      setBranch(true);
                      setStep('effect');
                    }
                  }}
                />
              )}
            </div>
          )}
          {step === 'effect' && (
            <div className="grid min-w-0 items-start gap-3 [&>button]:max-w-full [&>button]:justify-self-start">
              <label className="flex h-10 items-center gap-2 rounded-md border border-input bg-background px-3 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand">
                <MagnifyingGlass
                  aria-hidden="true"
                  className="size-4 text-muted-foreground"
                />
                <span className="sr-only">Find an effect</span>
                <input
                  type="search"
                  // Ready to type as soon as the player picks Effect.
                  autoFocus
                  className="min-w-0 flex-1 bg-transparent text-sm outline-none"
                  placeholder="Find an effect"
                  style={{ outline: 'none' }}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
              {!plugins && !error && <Loading label="Reading effects…" />}
              <EffectFilters
                types={types}
                type={type}
                onType={(t) => setType(t as EffectType)}
                makers={sources}
                maker={source}
                onMaker={setSource}
              />
              <EffectChoices
                options={options}
                onSelect={openEffect}
                onInstall={() => {
                  onCancel();
                  window.location.hash = 'settings/plugins';
                }}
              />
              {plugins && !options.length && (
                <Caption>No effects match.</Caption>
              )}
            </div>
          )}
          {step === 'confirm' && plugin && (
            <div className="grid gap-3">
              <Caption>
                {presetName} is a TONE3000 preset, and its engine plays TONE3000
                captures only. This opens an unsaved Oxidal preset with the
                whole sounding chain and adds {plugin.name}{' '}
                {where === 'before'
                  ? 'before it'
                  : where === 'split'
                    ? 'in a split beside it'
                    : 'after it'}
                .
              </Caption>
              <Caption>
                The sound switches to the new preset with a short gap.{' '}
                {presetName} stays as it is. Save when you want to keep the new
                preset.
                {modified
                  ? ' Your current edits go with the sounding chain.'
                  : ''}
              </Caption>
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => onEffect(plugin, where)}>
                  Add and play
                </Button>
                <Button
                  variant="outline"
                  onClick={() =>
                    setStep(placement === 'here' || branch ? 'effect' : 'place')
                  }
                >
                  Back
                </Button>
              </div>
            </div>
          )}
          {step === 'place' && plugin && (
            <EffectPlacement
              onPlace={(place) => {
                const at = place === 'beside' ? 'split' : place;
                if (!newPreset) return onEffect(plugin, at);
                setWhere(at);
                setStep('confirm');
              }}
              note={`Opens an unsaved Oxidal preset with ${plugin.name}.`}
            />
          )}
          {error && <p role="alert">{error}</p>}
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
