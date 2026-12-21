// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { ArrowDown, ArrowUp, Trash } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';

import { Badge } from '@oxidal/design-system/components/badge';
import { Button } from '@oxidal/design-system/components/button';
import {
  ActionRow,
  FormField,
} from '@oxidal/design-system/components/form-layout';
import {
  Segment,
  SegmentedControl,
} from '@oxidal/design-system/components/segmented';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@oxidal/design-system/components/select';
import { Loading } from '@oxidal/design-system/components/states';
import { Caption, Eyebrow, Title } from '@oxidal/design-system/components/text';

import { AdjustmentDialog } from './AdjustmentDialog';
import {
  graphAudioState,
  installedLv2,
  type Lv2Plugin,
  playbackState,
  type Preset,
  publishRig,
  rigAudioCommand,
  rigAudioState,
  rigLibrary,
  rigNativeSources,
} from './api';
import { ArtworkDeck } from './AssetArtwork';
import { ChainView } from './ChainView';
import { GearIcon } from './GearIcon';
import type { ResourceSource } from './generated/contract';
import { friendlyError } from './lib/friendlyError';
import { NativeSplitDialog } from './NativeSplitDialog';
import { blockKind, type RigBlockVM } from './rigChain';
import {
  canMoveEffect,
  type DraftEffect,
  type MonoInput,
  type NativeDraft,
  removeEffect,
  sceneRig,
  serialRig,
  terminalEffect,
} from './rigDraft';

/**
 * Draft editing leaves the sounding session alone. Play admits a verified revision.
 * @see docs/interface.md
 */
export function RigComposer({
  connected,
  initial,
  initialName,
  onOpenRig,
  onBack,
}: {
  connected: boolean;
  initial: DraftEffect[];
  initialName: string;
  onOpenRig: () => void;
  onBack: () => void;
}) {
  const [id] = useState(() => crypto.randomUUID());
  const [effects, setEffects] = useState(initial);
  const [layout, setLayout] = useState<'serial' | 'scenes'>('serial');
  const [sceneTails, setSceneTails] = useState<'cut' | 'preserve'>('preserve');
  const [name, setName] = useState(initialName);
  const [selected, setSelected] = useState(initial[0]?.id ?? '');
  const [picker, setPicker] = useState<'tones' | 'effects' | null>('tones');
  const [tones, setTones] = useState<
    { preset: Preset; source: ResourceSource }[]
  >([]);
  const [catalog, setCatalog] = useState<Lv2Plugin[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const preparation = useRef<{
    session: string;
    revision: string;
    cancelRequested: boolean;
  } | null>(null);
  const [error, setError] = useState('');
  const [split, setSplit] = useState<NativeDraft | null>(null);
  const alive = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    if (!picker) return;
    async function load() {
      try {
        if (picker === 'tones') {
          const sources = await rigNativeSources(controller.signal);
          if (!controller.signal.aborted) setTones(sources);
        } else {
          const [rig, native, graph] = await Promise.all([
            rigAudioState(),
            playbackState(),
            graphAudioState(),
          ]);
          const rate =
            (
              rig.configured?.stream ??
              native.configured?.stream ??
              graph.configured?.stream
            )?.input.sample_rate ?? 48000;
          const plugins = await installedLv2(rate);
          if (!controller.signal.aborted) setCatalog(plugins);
        }
      } catch (cause) {
        if (!controller.signal.aborted)
          setError(friendlyError(cause, 'read installed effects'));
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [picker]);
  function move(index: number, step: -1 | 1) {
    setEffects((old) => {
      if (
        !canMoveEffect(old, index, step) ||
        (layout === 'scenes' && old[index]?.kind !== old[index + step]?.kind)
      )
        return old;
      const next = [...old];
      [next[index], next[index + step]] = [next[index + step]!, next[index]!];
      return next;
    });
  }
  function moveBefore(id: string, before: string | null) {
    setEffects((old) => {
      const next = [...old];
      let index = next.findIndex((effect) => effect.id === id);
      if (index < 0) return old;
      let destination = before
        ? next.findIndex((effect) => effect.id === before)
        : next.length;
      if (destination < 0) return old;
      if (destination > index) destination -= 1;
      while (index !== destination) {
        const step = index < destination ? 1 : -1;
        if (
          !canMoveEffect(next, index, step) ||
          (layout === 'scenes' &&
            next[index]?.kind !== next[index + step]?.kind)
        )
          return old;
        [next[index], next[index + step]] = [next[index + step]!, next[index]!];
        index += step;
      }
      return next;
    });
  }
  function movable(id: string) {
    const index = effects.findIndex((effect) => effect.id === id);
    return ([-1, 1] as const).some(
      (step) =>
        canMoveEffect(effects, index, step) &&
        (layout !== 'scenes' ||
          effects[index]?.kind === effects[index + step]?.kind),
    );
  }
  const block = (effect: DraftEffect): RigBlockVM => {
    const stage = effect.kind === 'native' ? effect.stage?.role : undefined;
    const kind = stage ?? blockKind('', effect.name);
    return {
      id: effect.id,
      label: effect.name,
      kind,
      on: true,
      face: <GearIcon gear={stage ?? ''} name={effect.name} />,
    };
  };
  const selectedEffect =
    effects.find((effect) => effect.id === selected) ?? effects[0];
  const selectedIndex = selectedEffect
    ? effects.findIndex((effect) => effect.id === selectedEffect.id)
    : -1;
  function remove(id: string) {
    const index = effects.findIndex((effect) => effect.id === id);
    const next = removeEffect(effects, id);
    setEffects(next);
    if (selected === id)
      setSelected(next[Math.min(index, next.length - 1)]?.id ?? '');
  }
  function chooseLayout(next: 'serial' | 'scenes') {
    setLayout(next);
    if (next === 'scenes')
      setEffects((old) => [
        ...old.filter((effect) => effect.kind === 'native'),
        ...old.filter((effect) => effect.kind === 'lv2'),
      ]);
  }
  async function play() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const [rig, native, graph, library] = await Promise.all([
        rigAudioState(),
        playbackState(),
        graphAudioState(),
        rigLibrary(),
      ]);
      if ([rig, native, graph].some((s) => s.device_owned))
        throw new Error('Stop the current audio before playing this draft.');
      const stream =
        rig.configured?.stream ??
        native.configured?.stream ??
        graph.configured?.stream;
      if (!stream)
        throw new Error(
          'Choose the input, output and buffer in Settings → Audio first.',
        );
      if (
        effects.some((e) => e.kind === 'native' && e.stage) &&
        (stream.input.sample_rate !== 48000 ||
          stream.output.sample_rate !== 48000)
      )
        throw new Error(
          'Separate amp/cab stages need 48 kHz. Choose it in Settings → Audio.',
        );
      const document = await publishRig(
        layout === 'scenes'
          ? sceneRig(id, name, effects, library.native_profile, sceneTails)
          : serialRig(id, name, effects, library.native_profile),
      );
      let next = await rigAudioCommand(rig, {
        kind: 'start',
        settings: { revision: document.revision, stream, recall: null },
      });
      const expected = {
        session: next.session,
        revision: document.revision,
        cancelRequested: false,
      };
      preparation.current = expected;
      if (alive.current) setPreparing(true);
      while (alive.current) {
        if (next.session !== expected.session)
          throw new Error('Another audio session replaced this draft.');
        // A rejected candidate restores the previous confirmed configuration.
        // Retain the actual failure before checking the running revision.
        if (next.phase !== 'starting' && next.phase !== 'running')
          throw new Error(
            next.error ?? 'Preparation stopped. Your draft is still here.',
          );
        if (next.configured?.revision !== expected.revision)
          throw new Error('Another audio session replaced this draft.');
        if (next.phase === 'running' && !expected.cancelRequested) {
          onOpenRig();
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
        if (!alive.current) break;
        next = await rigAudioState();
      }
    } catch (cause) {
      if (alive.current) setError(friendlyError(cause, 'build the chain'));
    } finally {
      preparation.current = null;
      if (alive.current) {
        setBusy(false);
        setPreparing(false);
      }
    }
  }
  async function cancelPreparation() {
    if (cancelling || !preparation.current) return;
    const expected = preparation.current;
    expected.cancelRequested = true;
    setCancelling(true);
    try {
      const state = await rigAudioState();
      if (
        state.session !== expected.session ||
        state.configured?.revision !== expected.revision
      )
        throw new Error('Another audio session replaced this draft.');
      await rigAudioCommand(state, { kind: 'stop' });
    } catch (cause) {
      expected.cancelRequested = false;
      if (alive.current) setError(friendlyError(cause, 'build the chain'));
    } finally {
      if (alive.current) setCancelling(false);
    }
  }
  return (
    <section className="min-w-0 space-y-3" aria-label="Compose rig">
      <header className="flex min-w-0 items-center gap-3 max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto] [&_input]:min-h-touch [&_input]:text-md [&_input]:font-semibold [&>[data-slot=form-field]]:m-0 max-sm:[&>[data-slot=form-field]]:col-span-full">
        <FormField className="min-w-0 flex-1">
          <span className="sr-only">Preset name</span>
          <input
            value={name}
            maxLength={80}
            disabled={busy}
            onChange={(event) => setName(event.target.value)}
          />
        </FormField>
        <Badge>Draft</Badge>
        <Button
          disabled={!connected || busy || !name.trim()}
          onClick={() => void play()}
        >
          {busy ? 'Preparing…' : 'Play draft'}
        </Button>
      </header>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 max-sm:items-stretch max-sm:[&>*]:w-full [&>[data-slot=action-row]]:m-0 max-sm:[&>[data-slot=action-row]>*]:flex-1">
        <SegmentedControl
          aria-label="Rig layout"
          value={layout}
          onValueChange={(value) => chooseLayout(value as 'serial' | 'scenes')}
        >
          <Segment value="serial" disabled={busy}>
            Chain
          </Segment>
          <Segment
            value="scenes"
            disabled={
              busy || effects.some((e) => e.kind === 'native' && !!e.stage)
            }
          >
            Scenes
          </Segment>
        </SegmentedControl>
        <ActionRow>
          <Button
            variant="outline"
            disabled={!connected || busy}
            onClick={() => {
              setQuery('');
              setLoading(true);
              setError('');
              setPicker('tones');
            }}
          >
            Add saved tone
          </Button>
          <Button
            variant="outline"
            disabled={!connected || busy}
            onClick={() => {
              setQuery('');
              setLoading(true);
              setError('');
              setPicker('effects');
            }}
          >
            Add effect
          </Button>
        </ActionRow>
      </div>
      {preparing && (
        <Button
          variant="outline"
          disabled={cancelling}
          onClick={() => void cancelPreparation()}
        >
          {cancelling ? 'Cancelling…' : 'Cancel preparation'}
        </Button>
      )}
      <div className="grid min-w-0 items-start gap-4 min-[820px]:grid-cols-[minmax(0,1.65fr)_minmax(15rem,0.75fr)]">
        <div className="min-w-0 rounded-xl border border-border bg-background p-3 sm:p-4">
          <div className="mb-3 flex min-w-0 items-center justify-between gap-3 [&_h2]:m-0 [&_p]:m-0">
            <div>
              <Eyebrow as="p">Signal path</Eyebrow>
              <Title as="h2" size="sm">
                {layout === 'serial' ? 'Chain' : 'Scenes'}
              </Title>
            </div>
            <Caption as="span">
              {effects.length} {effects.length === 1 ? 'block' : 'blocks'}
            </Caption>
          </div>
          {layout === 'serial' ? (
            <ChainView
              label="Draft signal chain"
              lanes={[
                {
                  id: 'Main',
                  input: 'IN',
                  blocks: effects.map(block),
                },
              ]}
              selected={selectedEffect?.id}
              onSelect={setSelected}
              disabled={busy}
              movable={movable}
              onMove={(id, _lane, before) => moveBefore(id, before)}
            />
          ) : (
            <>
              <ChainView
                label="Scene branches"
                parallel
                lanes={effects
                  .filter((effect) => effect.kind === 'native')
                  .map((effect, index) => ({
                    id: `Scene ${index + 1}`,
                    input: String(index + 1),
                    blocks: [block(effect)],
                  }))}
                selected={selectedEffect?.id}
                onSelect={setSelected}
                disabled={busy}
              />
              <div className="mt-4 grid gap-2 border-t border-border pt-4 [&>[data-slot=badge]]:justify-self-start">
                <Badge>Shared after scenes</Badge>
                <ChainView
                  label="Shared effects"
                  lanes={[
                    {
                      id: 'Shared',
                      input: 'SUM',
                      blocks: effects
                        .filter((effect) => effect.kind === 'lv2')
                        .map(block),
                    },
                  ]}
                  selected={selectedEffect?.id}
                  onSelect={setSelected}
                  disabled={busy}
                  movable={movable}
                  onMove={(id, _lane, before) => moveBefore(id, before)}
                />
              </div>
              <label className="mt-4 flex min-w-0 items-center justify-between gap-3 [&>button]:max-w-64 [&>span]:font-semibold">
                <span>Scene tails</span>
                <Select
                  value={sceneTails}
                  disabled={busy}
                  onValueChange={(value) =>
                    setSceneTails(value as 'cut' | 'preserve')
                  }
                >
                  <SelectTrigger aria-label="Scene tails">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="preserve">Keep ringing</SelectItem>
                    <SelectItem value="cut">Cut immediately</SelectItem>
                  </SelectContent>
                </Select>
              </label>
            </>
          )}
          {!effects.length && (
            <div className="grid min-h-32 place-content-center gap-1 text-center text-muted-foreground [&>strong]:text-foreground">
              <strong>Start with a tone or effect</strong>
              <span>
                Add blocks above. The signal path stays editable until you play
                it.
              </span>
            </div>
          )}
        </div>
        <section
          className="grid min-w-0 scroll-mt-4 gap-4 min-[820px]:sticky min-[820px]:top-3 min-[820px]:border-l min-[820px]:border-border min-[820px]:pl-4 [&>[data-slot=form-field]]:m-0"
          aria-label="Block inspector"
        >
          {selectedEffect ? (
            <>
              <div className="flex min-w-0 items-start gap-3 [&_h3]:mt-1.5 [&_h3]:text-md [&_h3]:wrap-anywhere [&>div:last-child]:min-w-0">
                <div className="grid size-14 shrink-0 place-items-center rounded-lg border border-foreground bg-card [&_svg]:size-7">
                  {block(selectedEffect).face}
                </div>
                <div>
                  <Badge>
                    {selectedEffect.kind === 'native'
                      ? selectedEffect.stage?.role === 'amp'
                        ? 'Amp'
                        : selectedEffect.stage?.role === 'cab'
                          ? 'Cab / IR'
                          : 'NAM tone'
                      : 'Effect'}
                  </Badge>
                  <h3>{selectedEffect.name}</h3>
                </div>
              </div>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  className="h-11 w-11 p-0"
                  aria-label={`Move ${selectedEffect.name} earlier`}
                  disabled={
                    busy ||
                    !canMoveEffect(effects, selectedIndex, -1) ||
                    (layout === 'scenes' &&
                      selectedEffect.kind !== effects[selectedIndex - 1]?.kind)
                  }
                  onClick={() => move(selectedIndex, -1)}
                >
                  <ArrowUp size={18} />
                </Button>
                <Button
                  variant="outline"
                  className="h-11 w-11 p-0"
                  aria-label={`Move ${selectedEffect.name} later`}
                  disabled={
                    busy ||
                    !canMoveEffect(effects, selectedIndex, 1) ||
                    (layout === 'scenes' &&
                      selectedEffect.kind !== effects[selectedIndex + 1]?.kind)
                  }
                  onClick={() => move(selectedIndex, 1)}
                >
                  <ArrowDown size={18} />
                </Button>
                <Button
                  variant="ghost"
                  className="h-11 w-11 p-0"
                  aria-label={
                    selectedEffect.kind === 'native' && selectedEffect.stage
                      ? `Remove amp/cab pair ${selectedEffect.name}`
                      : `Remove ${selectedEffect.name}`
                  }
                  disabled={busy}
                  onClick={() => remove(selectedEffect.id)}
                >
                  <Trash size={18} />
                </Button>
              </div>
              {layout === 'scenes' && selectedEffect.kind === 'native' && (
                <FormField>
                  Scene name
                  <input
                    aria-label={`Scene ${
                      effects
                        .filter((effect) => effect.kind === 'native')
                        .findIndex(
                          (effect) => effect.id === selectedEffect.id,
                        ) + 1
                    } name`}
                    value={selectedEffect.name}
                    maxLength={80}
                    disabled={busy}
                    onChange={(event) =>
                      setEffects((old) =>
                        old.map((item) =>
                          item.id === selectedEffect.id
                            ? { ...item, name: event.target.value }
                            : item,
                        ),
                      )
                    }
                  />
                </FormField>
              )}
              {layout === 'serial' &&
                selectedEffect.kind === 'native' &&
                !selectedEffect.stage && (
                  <Button
                    variant="outline"
                    disabled={busy || !connected}
                    onClick={() => setSplit(selectedEffect)}
                  >
                    Separate amp & cab
                  </Button>
                )}
              {selectedEffect.kind === 'native' && selectedEffect.stage && (
                <Caption>
                  {selectedEffect.stage.role === 'amp'
                    ? `Amp · ${selectedEffect.stage.recipe.input === 'left' ? 'L' : 'R'} input`
                    : 'Cab / IR'}{' '}
                  · linked pair · 48 kHz
                </Caption>
              )}
              {selectedEffect.kind === 'lv2' &&
                selectedEffect.plugin.ports.filter(
                  (port) => port.audio && port.input,
                ).length === 1 && (
                  <FormField>
                    Mono input
                    <Select
                      value={selectedEffect.mono}
                      disabled={busy}
                      onValueChange={(value) =>
                        setEffects((old) =>
                          old.map((item) =>
                            item.id === selectedEffect.id && item.kind === 'lv2'
                              ? {
                                  ...item,
                                  mono: value as MonoInput,
                                }
                              : item,
                          ),
                        )
                      }
                    >
                      <SelectTrigger aria-label="Mono input">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="sum">L + R (average)</SelectItem>
                        <SelectItem value="left">Left</SelectItem>
                        <SelectItem value="right">Right</SelectItem>
                      </SelectContent>
                    </Select>
                  </FormField>
                )}
              <Caption>
                Draft changes do not alter the sounding rig until you choose
                Play draft.
              </Caption>
            </>
          ) : (
            <div className="grid gap-1 text-muted-foreground [&>strong]:text-foreground">
              <strong>No block selected</strong>
              <span>Add a tone or effect to begin.</span>
            </div>
          )}
        </section>
      </div>
      <Caption>
        Play to hear it, then save from the sounding rig. Mono effects return
        the same signal to L and R.
      </Caption>
      {error && !picker && <p role="alert">{error}</p>}
      <Button variant="ghost" disabled={busy} onClick={onBack}>
        Discard composition
      </Button>
      {split && (
        <NativeSplitDialog
          effect={split}
          onCancel={() => setSplit(null)}
          onSplit={(pair) => {
            setEffects((old) =>
              old.flatMap((e) => (e.id === split.id ? pair : [e])),
            );
            setSelected(pair[0].id);
            setSplit(null);
          }}
        />
      )}
      {picker && (
        <AdjustmentDialog
          title={picker === 'tones' ? 'Add saved tone' : 'Add effect'}
          onCancel={() => setPicker(null)}
        >
          <div className="space-y-3">
            <FormField>
              Search
              <input value={query} onChange={(e) => setQuery(e.target.value)} />
            </FormField>
            {loading && <Loading label="Loading…" />}
            {error && <p role="alert">{error}</p>}
            <div className="max-h-64 space-y-2 overflow-y-auto">
              {picker === 'tones'
                ? tones
                    .filter((t) =>
                      t.preset.name.toLowerCase().includes(query.toLowerCase()),
                    )
                    .map((t) => (
                      <div key={`${t.source.kind}-${t.preset.sha256}`}>
                        <Button
                          variant="outline"
                          className="min-h-11 w-full justify-start text-left whitespace-normal"
                          disabled={loading}
                          onClick={() => {
                            const item: DraftEffect = {
                              id: `native-${crypto.randomUUID()}`,
                              kind: 'native',
                              name: t.preset.name,
                              ...t,
                            };
                            setEffects((old) => [...old, item]);
                            setSelected(item.id);
                            setPicker(null);
                          }}
                        >
                          {t.preset.name}
                          {t.source.kind === 'owned' ? ' · saved copy' : ''}
                        </Button>
                        <ArtworkDeck
                          id={t.preset.sha256}
                          owned={t.source.kind === 'owned'}
                        />
                      </div>
                    ))
                : catalog
                    .filter((p) =>
                      `${p.name} ${p.uri}`
                        .toLowerCase()
                        .includes(query.toLowerCase()),
                    )
                    .map((plugin) => (
                      <div key={plugin.uri}>
                        <Button
                          variant="outline"
                          className="min-h-11 w-full justify-start text-left whitespace-normal"
                          disabled={
                            loading ||
                            !!plugin.unsupported ||
                            plugin.ports.some((p) => p.atom)
                          }
                          onClick={() => {
                            try {
                              const item = terminalEffect(plugin);
                              setEffects((old) => [...old, item]);
                              setSelected(item.id);
                              setPicker(null);
                            } catch (cause) {
                              setError(friendlyError(cause, 'build the chain'));
                            }
                          }}
                        >
                          {plugin.name}
                        </Button>
                        {(plugin.unsupported ||
                          plugin.ports.some((p) => p.atom)) && (
                          <Caption>
                            {plugin.unsupported ??
                              'Message and file controls are not available yet.'}
                          </Caption>
                        )}
                      </div>
                    ))}
            </div>
            {!loading && picker === 'tones' && !tones.length && (
              <p>Import a TONE3000 preset or save a tone first.</p>
            )}
            <Button variant="ghost" onClick={() => setPicker(null)}>
              Close
            </Button>
          </div>
        </AdjustmentDialog>
      )}
    </section>
  );
}
