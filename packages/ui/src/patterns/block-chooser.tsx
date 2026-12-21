// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { ArrowLeft, GitFork, MagnifyingGlass } from '@phosphor-icons/react';
import * as React from 'react';

import { Button } from '../components/ui/button';
import { List, ListRow } from '../components/ui/list-row';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetHeader,
} from '../components/ui/sheet';
import { Caption, Eyebrow } from '../components/ui/text';
import { glyphFor, type GlyphKey } from '../lib/block-glyphs';
import type { BlockModel } from '../widgets/block-editor';
import { BlockGlyph } from '../widgets/block-glyph';
import { type BlockSource, SourceLine } from '../widgets/block-source';
import type { ModelChoice } from './swap-sheet';

/** An effect the chooser offers. LV2 effects come from packs the player installs. */
export type EffectOption = {
  id: string;
  label: string;
  kind: string;
  from: 'oxidal' | 'engine' | 'lv2';
  /** For LV2: the pack, and whether it is installed. */
  pack?: string;
  installed?: boolean;
  /** Who made it and where it comes from. */
  origin?: BlockSource;
  disabledReason?: string;
  glyph?: GlyphKey;
};

export type EffectChoice = EffectOption & { make: (id: string) => BlockModel };

/** Who made an effect, as the Made by filter names them. */
const makerOf = (effect: EffectOption) =>
  effect.from === 'oxidal'
    ? 'Oxidal'
    : effect.from === 'engine'
      ? 'TONE3000 engine'
      : (effect.pack ?? 'Other');

export type Placement = 'before' | 'after' | 'beside';

/** Branch at a connection, or beside or after a whole TONE3000 chain. */
export function BranchChoice({
  onClick,
  beside = false,
  atConnection = false,
}: {
  onClick: () => void;
  beside?: boolean;
  atConnection?: boolean;
}) {
  return (
    <Button
      variant="ghost"
      type="button"
      className="grid h-auto min-h-touch grid-cols-[2rem_minmax(0,1fr)] justify-start gap-3 rounded-none px-0 py-3 text-left whitespace-normal [&_svg]:size-7 [&>span]:grid [&>span]:gap-0.5"
      onClick={onClick}
    >
      <GitFork aria-hidden="true" />
      <span>
        <strong>Branch a parallel path</strong>
        <Caption as="span">
          {atConnection
            ? 'Start a parallel path at this connection.'
            : beside
              ? 'Put an effect beside the whole TONE3000 chain.'
              : 'Add a parallel path after this TONE3000 chain.'}
        </Caption>
      </span>
    </Button>
  );
}

const GROUPS: { from: EffectChoice['from']; title: string }[] = [
  { from: 'oxidal', title: "Oxidal's own" },
  { from: 'engine', title: 'TONE3000 engine' },
  { from: 'lv2', title: 'LV2 packs' },
];

/**
 * What to add at a + in the route, in two steps at most:
 *
 * 1. **What**: an amp or pedal capture (NAM), a cab or room (IR), or an
 *    effect, with search. Effects from LV2 packs that are not installed are
 *    listed with where to install them, never installed from here.
 * 2. **Where**, only when an effect meets a TONE3000 chain, which cannot
 *    take effects inside it: before it, after it, or in a split beside it.
 *    That makes a new preset with the effect; the original stays as it is.
 */
export function BlockChooser({
  open,
  onOpenChange,
  models,
  makeModel,
  modelRow,
  effects,
  atConnection = false,
  tone3000Chain = false,
  onChoose,
  onInstall,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  models: ModelChoice[];
  makeModel?: (model: ModelChoice, id: string, variant?: number) => BlockModel;
  modelRow?: (
    model: ModelChoice,
    add: (variant: number) => void,
  ) => React.ReactNode;
  effects: EffectChoice[];
  /** The + is inside a TONE3000 chain: effects need a placement. */
  atConnection?: boolean;
  tone3000Chain?: boolean;
  onChoose: (block: BlockModel, placement?: Placement) => void;
  onInstall?: (pack: string) => void;
}) {
  const [step, setStep] = React.useState<
    'what' | 'nam' | 'ir' | 'effect' | 'where'
  >('what');
  const [query, setQuery] = React.useState('');
  const [effectType, setEffectType] = React.useState<string | null>(null);
  const [effectMaker, setEffectMaker] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState<BlockModel | null>(null);
  const [branch, setBranch] = React.useState(false);
  // Closing starts the next visit from the first step.
  const close = (next: boolean) => {
    if (!next) {
      setStep('what');
      setQuery('');
      setPending(null);
      setBranch(false);
    }
    onOpenChange(next);
  };

  const q = query.toLowerCase();
  const matches = (text: string) => text.toLowerCase().includes(q);
  const finish = (block: BlockModel, placement?: Placement) => {
    onChoose(block, atConnection && branch ? 'beside' : placement);
    close(false);
  };
  const count = React.useRef(0);
  const nextId = () => `added-${(count.current += 1)}`;
  const fromModel = (m: ModelChoice): BlockModel => ({
    id: nextId(),
    label: m.label,
    kind: m.kind === 'cab' ? 'cab' : m.kind === 'pedal' ? 'pedal' : 'amp',
    caption: m.caption,
    on: true,
    unsaved: true,
    controls: [
      {
        id: 'level',
        label: 'Level',
        value: 0,
        min: -24,
        max: 12,
        unit: 'dB',
        main: true,
      },
    ],
  });

  const back = step !== 'what' && (
    <Button
      size="sm"
      variant="ghost"
      onClick={() => {
        setBranch(false);
        setStep(step === 'where' ? 'effect' : 'what');
      }}
    >
      <ArrowLeft /> Back
    </Button>
  );
  const search = (placeholder: string) => (
    <label className="flex h-10 items-center gap-2 rounded-md border border-input bg-background px-3 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand">
      <MagnifyingGlass
        aria-hidden="true"
        className="size-4 text-muted-foreground"
      />
      <span className="sr-only">{placeholder}</span>
      <input
        type="search"
        // Ready to type as soon as the player picks what to add.
        autoFocus
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={placeholder}
        style={{ outline: 'none' }}
        className="min-w-0 flex-1 bg-transparent text-sm"
      />
    </label>
  );

  return (
    <Sheet open={open} onOpenChange={close}>
      <SheetContent onOpenChange={close} className="md:w-[min(30rem,100vw)]">
        <SheetHeader
          title={step === 'where' ? 'Where should it go?' : 'Add a block'}
          description={
            step === 'where'
              ? 'A TONE3000 chain plays as one piece, so effects go around it.'
              : 'It goes where you pressed +.'
          }
        />
        <SheetBody className="grid content-start gap-3">
          {back}
          {atConnection &&
            (branch ? (
              <Button variant="outline" onClick={() => setBranch(false)}>
                Parallel path · Change to series
              </Button>
            ) : (
              step === 'what' && (
                <BranchChoice atConnection onClick={() => setBranch(true)} />
              )
            ))}
          {step === 'what' && (
            <div className="grid gap-2">
              {[
                [
                  'nam',
                  'Amp or pedal',
                  'A NAM capture from your device or TONE3000',
                ],
                ['ir', 'Cab or room', 'An impulse response'],
                [
                  'effect',
                  'Effect',
                  'Drive, delay, reverb, modulation, dynamics and more',
                ],
              ].map(([to, title, caption]) => (
                <button
                  key={to}
                  type="button"
                  onClick={() => setStep(to as 'nam' | 'ir' | 'effect')}
                  className="grid gap-0.5 rounded-lg border border-input bg-card px-4 py-3 text-left hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <span className="text-md font-semibold">{title}</span>{' '}
                  <span className="text-sm text-muted-foreground">
                    {caption}
                  </span>
                </button>
              ))}
              {tone3000Chain && (
                <BranchChoice
                  beside
                  onClick={() => {
                    setBranch(true);
                    setStep('effect');
                  }}
                />
              )}
            </div>
          )}
          {(step === 'nam' || step === 'ir') && (
            <>
              {search(step === 'nam' ? 'Find a capture' : 'Find an IR')}
              <List>
                {models
                  .filter((m) =>
                    step === 'ir' ? m.kind === 'cab' : m.kind !== 'cab',
                  )
                  .filter((m) =>
                    matches(`${m.label} ${m.caption} ${m.creator ?? ''}`),
                  )
                  .map(
                    (m) =>
                      (makeModel &&
                        modelRow?.(m, (variant) =>
                          finish(makeModel(m, crypto.randomUUID(), variant)),
                        )) ?? (
                        <ListRow
                          key={m.id}
                          title={m.label}
                          caption={`${m.caption}${m.from === 'tone3000' ? ' · TONE3000' : ''}`}
                          trailing={
                            <Button
                              size="sm"
                              variant="outline"
                              aria-label={`Add ${m.label}`}
                              onClick={() =>
                                finish(
                                  makeModel
                                    ? makeModel(m, nextId())
                                    : fromModel(m),
                                )
                              }
                            >
                              Add
                            </Button>
                          }
                        />
                      ),
                  )}
              </List>
            </>
          )}
          {step === 'effect' && (
            <>
              {search('Find an effect')}
              <EffectFilters
                types={[...new Set(effects.map((e) => e.kind))].sort()}
                type={effectType}
                onType={setEffectType}
                makers={[...new Set(effects.map(makerOf))].sort()}
                maker={effectMaker}
                onMaker={setEffectMaker}
              />
              <EffectChoices
                options={effects.filter(
                  (effect) =>
                    matches(
                      `${effect.label} ${effect.kind} ${effect.pack ?? ''}`,
                    ) &&
                    (!effectType || effect.kind === effectType) &&
                    (!effectMaker || makerOf(effect) === effectMaker),
                )}
                onSelect={(id) => {
                  const effect = effects.find((item) => item.id === id)!;
                  const made = effect.make(nextId());
                  const block = effect.origin
                    ? { ...made, origin: effect.origin }
                    : made;
                  if (tone3000Chain) {
                    if (branch) return finish(block, 'beside');
                    setPending(block);
                    setStep('where');
                  } else finish(block);
                }}
                onInstall={onInstall}
              />
              <Caption className="text-xs">
                LV2 packs are made by others; install them in Settings › LV2.
              </Caption>
            </>
          )}
          {step === 'where' && pending && (
            <EffectPlacement
              onPlace={(placement) => finish(pending, placement)}
              note="Makes a new preset; the original stays as it is"
            />
          )}
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}

/** @see BlockChooser */
/**
 * Narrowing the effects: what kind of effect and who made it, as two
 * drop-downs on one row under the search. A list that offers only one of a
 * kind leaves that drop-down out.
 */
export function EffectFilters({
  types,
  type,
  onType,
  makers,
  maker,
  onMaker,
}: {
  types: readonly string[];
  type: string | null;
  onType: (type: string | null) => void;
  makers: readonly string[];
  maker: string | null;
  onMaker: (maker: string | null) => void;
}) {
  const pick = (
    label: string,
    options: readonly string[],
    value: string | null,
    choose: (value: string | null) => void,
  ) =>
    options.length > 1 && (
      <label className="grid min-w-0 flex-1 gap-1 text-xs text-muted-foreground">
        {label}
        <Select
          value={value ?? 'all'}
          onValueChange={(v) => choose(v === 'all' ? null : v)}
        >
          <SelectTrigger aria-label={label} size="sm" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All</SelectItem>
            {options.map((option) => (
              <SelectItem key={option} value={option}>
                {option}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </label>
    );
  return (
    <div
      className="flex min-w-0 flex-wrap gap-2"
      role="group"
      aria-label="Filter effects"
    >
      {pick('Effect type', types, type, onType)}
      {pick('Made by', makers, maker, onMaker)}
    </div>
  );
}

export function EffectChoices({
  options,
  onSelect,
  onInstall,
}: {
  options: EffectOption[];
  onSelect: (id: string) => void;
  onInstall?: (pack: string) => void;
}) {
  return GROUPS.map(({ from, title }) => {
    const list = options.filter((effect) => effect.from === from);
    return list.length ? (
      <section key={from} aria-label={title} className="grid gap-1">
        <Eyebrow>{title}</Eyebrow>
        <List>
          {list.map((effect) => (
            <ListRow
              key={effect.id}
              leading={
                <BlockGlyph
                  glyph={
                    effect.glyph ??
                    glyphFor('', `${effect.kind} ${effect.label}`)
                  }
                  className="ml-1"
                />
              }
              title={effect.label}
              caption={
                effect.disabledReason ??
                (effect.origin ? (
                  <>
                    <span className="block">{effect.kind}</span>
                    <SourceLine source={effect.origin} plain />
                  </>
                ) : (
                  [effect.kind, effect.pack].filter(Boolean).join(' · ')
                ))
              }
              trailing={
                effect.from === 'lv2' && effect.installed === false ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => effect.pack && onInstall?.(effect.pack)}
                  >
                    Install in Settings…
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={`Add ${effect.label}`}
                    disabled={!!effect.disabledReason}
                    onClick={() => onSelect(effect.id)}
                  >
                    Add
                  </Button>
                )
              }
            />
          ))}
        </List>
      </section>
    ) : null;
  });
}

const placements: [Placement, string, string][] = [
  [
    'before',
    'Before the TONE3000 chain',
    'Into the amp, like a pedal on the floor',
  ],
  [
    'after',
    'After the TONE3000 chain',
    'Like an effects loop or a studio rack',
  ],
  ['beside', 'In a split beside it', 'Runs in parallel and joins after'],
];

/** @see BlockChooser */
export function EffectPlacement({
  onPlace,
  note,
}: {
  onPlace: (placement: Placement) => void;
  note: string;
}) {
  return (
    <div className="grid gap-2">
      {placements.map(([placement, title, caption]) => (
        <button
          key={placement}
          type="button"
          onClick={() => onPlace(placement)}
          className="grid gap-0.5 rounded-lg border border-input bg-card px-4 py-3 text-left hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <span className="text-md font-semibold">{title}</span>{' '}
          <span className="text-sm text-muted-foreground">{caption}</span>
        </button>
      ))}
      {/* A sentence, not a tag: it explains what choosing does. */}
      <Caption>{note}</Caption>
    </div>
  );
}
