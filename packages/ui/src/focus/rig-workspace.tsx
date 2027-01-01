// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  AlignCenterHorizontal,
  CaretDown,
  CaretLeft,
  CaretRight,
  Crosshair,
  FadersHorizontal,
  Graph,
  List,
  LockSimple,
  Play,
  Plus,
  SpeakerHigh,
  SpeakerSlash,
  TreeStructure,
} from '@phosphor-icons/react';
import {
  type CSSProperties,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';

import './rig-focus.css';
import './rig-overlays.css';
import { Button } from '../components/ui/button';
import { useConfirm } from '../components/ui/confirm';
import { useBlockStyle } from '../lib/block-style';
import { useChainCanvasControl } from '../lib/chain-canvas-control';
import {
  focusDensity,
  focusDesktopCard,
  focusMeterInset,
} from '../lib/focus-layout';
import { FullscreenContext } from '../lib/fullscreen';
import { gearCard } from '../lib/gear';
import { autoDiscard, useSideLabels } from '../lib/rig-preferences';
import {
  blocksOf,
  insertStep,
  locate,
  moveStep,
  removeStep,
} from '../lib/route';
import type { RouteAt } from '../lib/route-graph';
import { sceneColour } from '../lib/scene-colours';
import { ScreenAwakeContext } from '../lib/screen-awake';
import { useMedia } from '../lib/use-media';
import { BlockChooser } from '../patterns/block-chooser';
import { FullscreenButton } from '../patterns/fullscreen-button';
import { amp, cab } from '../patterns/rig.fixtures';
import { PresetActions } from '../patterns/rig-edit-history';
import { ScreenAwakeButton } from '../patterns/screen-awake';
import { useWakePreview } from '../patterns/screen-awake.demo';
import { MODELS } from '../patterns/swap.fixtures';
import type { BlockModel } from '../widgets/block-editor';
import { BlockFullEditor } from '../widgets/block-editor';
import { SourceCard } from '../widgets/block-source';
import { BlockStyleMenu } from '../widgets/block-style-menu';
import type { CanvasNoteData } from '../widgets/canvas-note';
import { FocusHint, FocusZoom } from '../widgets/focus-zoom';
import { PanZoom } from '../widgets/pan-zoom';
import { PresetUnsaved } from '../widgets/preset-steps';
import { RouteView } from '../widgets/route-view';
import { TunerFace } from '../widgets/tuner-face';
import { CaptureChoice } from './capture-choice';
import { InspectorBank } from './inspector-bank';
import { KnobView } from './knob-view';
import { type PerformMode, PerformView } from './perform-view';
import { Chords, Mixer, Transport } from './performance';
import { ChooseControls, CopyBlocks, Soundcheck } from './player-tools';
import { PluginEditor } from './plugin-editor';
import { catalogEffects, pluginFor } from './plugin-model';
import { PresetOptions } from './preset-settings';
import { RigMetronome } from './rig-metronome.demo';
import { nameOf } from './rig-model';
import { RigMonitors } from './rig-monitors';
import { PreviewPreferences } from './rig-preferences.demo';
import { RoutingTools } from './routing-tools';
import { sceneDelta } from './scene-delta';
import { LeavePreset, SceneReview, Scope } from './scene-review';
import {
  type Example,
  initialPreset,
  prepareBlock,
  type Preset,
  presets,
} from './session-model';
import { PresetList, SceneTools, VersionTools } from './session-tools';
import { BlockFace, type Offsets, SignalPath } from './signal-path';
import { SwapGear } from './swap-gear';
import { useSwitchReview } from './switch-review';
import { ToneGraph } from './tone-graph';
import { ToneDetails, ToneMark } from './tone-source';
import { useBacking } from './use-backing';
import { useFavorites } from './use-favorites';
import { useRigHistory, type Version } from './use-rig-history';
import { type Tool, ToolSheet } from './workspace-tools';

export function RigFocus({
  example = 'studio',
  memory = 'review',
  notes: initialNotes,
  dockInset = 0,
  initialSelection,
  footer,
  credit,
}: {
  example?: Example;
  memory?: string;
  /** Canvas notes for the sample preset; none when left out. */
  notes?: CanvasNoteData[];
  /** Room kept clear on each side for open docks, as Fit rig does. */
  dockInset?: number;
  initialSelection?: string | null;
  /** The product footer: a quiet line at the bottom edge, hidden while performing. */
  footer?: ReactNode;
  /** The same details beside the logo, where the screen has room. */
  credit?: ReactNode;
}) {
  const [preset, setPreset] = useState(() => initialPreset(example));
  const [notes, setNotes] = useState(initialNotes);
  const [clip, copy] = useState<BlockModel[]>([]);
  const [downloads, download] = useState<string[]>([]);
  const [library, store] = useState<Record<string, Version[]>>({});
  const [perform, setPerform] = useState(example === 'perform');
  const [mode, setMode] = useState<PerformMode>('Play');
  const [protect, setProtect] = useState(example === 'stage');
  const [muted, mute] = useState(false);
  const media = useBacking();
  const show = ['show', 'stage', 'perform'].includes(example);
  const [chart, setChart] = useState(
    () => show && !window.matchMedia('(max-height:560px)').matches,
  );
  const [page, turn] = useState(2);
  return (
    <Workspace
      key={preset.id + memory}
      {...{
        preset,
        setPreset,
        clip,
        copy,
        downloads,
        download,
        study: memory === 'switching',
        perform,
        setPerform,
        mode,
        setMode,
        protect,
        setProtect,
        muted,
        mute,
        media,
        show,
        chart,
        setChart,
        page,
        turn,
        notes,
        setNotes,
        dockInset,
        initialSelection,
        footer,
        credit,
      }}
      versions={
        library[preset.id] ?? [
          { name: 'Original', sound: preset.initial, isDefault: true },
        ]
      }
      save={(versions) => store({ ...library, [preset.id]: versions })}
    />
  );
}

function Workspace({
  preset,
  setPreset,
  clip,
  copy,
  downloads,
  download,
  study,
  perform,
  setPerform,
  mode,
  setMode,
  protect,
  setProtect,
  muted,
  mute,
  media,
  show,
  chart,
  setChart,
  page,
  turn,
  notes,
  setNotes,
  dockInset,
  initialSelection,
  footer,
  credit,
  versions,
  save,
}: {
  preset: Preset;
  setPreset: (p: Preset) => void;
  clip: BlockModel[];
  copy: (clip: BlockModel[]) => void;
  downloads: string[];
  download: (ids: string[]) => void;
  study: boolean;
  perform: boolean;
  setPerform: (p: boolean) => void;
  mode: PerformMode;
  setMode: (m: PerformMode) => void;
  protect: boolean;
  setProtect: (p: boolean) => void;
  muted: boolean;
  mute: (v: boolean) => void;
  media: ReturnType<typeof useBacking>;
  show: boolean;
  chart: boolean;
  setChart: (v: boolean) => void;
  page: number;
  turn: (v: number) => void;
  notes?: CanvasNoteData[];
  setNotes: (notes: CanvasNoteData[]) => void;
  dockInset: number;
  initialSelection?: string | null;
  footer?: ReactNode;
  /** The same details beside the logo, where the screen has room. */
  credit?: ReactNode;
  versions: Version[];
  save: (v: Version[]) => void;
}) {
  const phone = useMedia('(max-width:679px)');
  const short = useMedia('(max-height:560px)');
  const compact = phone || short;
  const desktop = useMedia('(min-width: 64rem) and (min-height: 561px)');
  const wide = useMedia('(min-width: 1240px) and (min-height: 561px)');
  const s = useRigHistory(preset, protect, versions, save);
  const { sound, scene } = s;
  const transition = useSwitchReview(preset, setPreset, study);
  const favorites = useFavorites();
  const awake = useWakePreview(false);
  const [whole, setWhole] = useState(false);
  const [leaving, leave] = useState<Preset | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const changes = preview ? sceneDelta(s, preview) : [];
  const rig = preview
    ? s.rig.map((b) => {
        const c = changes.find((c) => 'block' in c && c.block === b.id);
        const hint =
          c?.kind === 'value'
            ? c.label + ' → ' + c.to + (c.unit ? ' ' + c.unit : '')
            : c?.kind === 'bypass'
              ? c.to
                ? 'Turn on'
                : 'Bypass'
              : undefined;
        return { ...b, preview: hint };
      })
    : s.rig;
  const locked = protect || s.compare;
  const [selection, pick] = useState(
    initialSelection === undefined ? preset.selection : initialSelection,
  );
  const [open, setOpen] = useState(
    initialSelection !== null && !['quiet', 'nested'].includes(preset.id),
  );
  const [pins, setPins] = useState<string[]>([]);
  const pinned = pins.filter((id) => rig.some((b) => b.id === id));
  const [inspect, highlight] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [offsets, position] = useState<Offsets>({});
  const [{ tree, zoom }, setView] = useState<{ tree: boolean; zoom?: number }>({
    tree: false,
  });
  const [follow, followBlock] = useState(false);
  const [adding, add] = useState<RouteAt | null>(null);
  const [bank, bankOpen] = useState(false);
  const trigger = useRef<HTMLElement | null>(null);
  const chooser = useRef<HTMLDialogElement>(null);
  const canvas = useChainCanvasControl();
  const { ask, dialog } = useConfirm();
  const block = rig.find((b) => b.id === selection);
  const selected = block?.id ?? null;
  const detail = rig.find((b) => b.id === target) ?? block;
  const model = s.blocks.find((m) => m.id === detail?.id);
  const plugin = model && pluginFor(model);
  const idx = presets.indexOf(preset);
  const sceneIndex = scene ? sound.scenes.indexOf(scene) : -1;
  const showChart = chart && (!phone || !tool);
  const bottomScenes = wide && !perform && !showChart;
  function close() {
    setPreview(null);
    setTool(null);
    setTarget(null);
    trigger.current?.focus({ preventScroll: true });
  }
  function launch(next: Tool, id?: string) {
    setPreview(null);
    if (tool === next && target === (id ?? null)) {
      close();
      return;
    }
    if (!tool) trigger.current = document.activeElement as HTMLElement;
    setTarget(id ?? null);
    setTool(next);
  }
  function select(id: string | null) {
    if (s.editing()) return;
    favorites.show(false);
    pick(id);
    setOpen(!!id);
    if (id && phone) requestAnimationFrame(() => canvas.centre());
  }
  function locateBlock(id: string) {
    select(id);
    requestAnimationFrame(() => canvas.centre());
  }
  function openPreset(next: Preset) {
    leave(null);
    close();
    transition.request(next);
  }
  function choose(next: Preset) {
    if (next === preset) return close();
    if (s.edited && !autoDiscard()) return leave(next);
    openPreset(next);
  }
  function move(id: string, at: RouteAt) {
    if (locked) return;
    const route = moveStep(sound.route, id, at.path, at.index);
    if (route === sound.route) return;
    s.edit({ route });
    position({ ...offsets, [id]: { x: 0, y: 0 } });
    select(id);
  }
  async function remove(id: string) {
    const b = rig.find((k) => k.id === id);
    if (
      !b ||
      locked ||
      !(await ask({
        title: 'Delete ' + nameOf(b) + '?',
        body: 'Remove this block from ' + preset.name + ' and every scene?',
        confirm: 'Delete',
        destructive: true,
      }))
    )
      return;
    const route = removeStep(sound.route, id);
    const scenes = sound.scenes.map((m) => {
      const on = { ...m.on },
        values = { ...m.values };
      delete on[id];
      delete values[id];
      return { ...m, on, values };
    });
    s.edit({ route, scenes });
    setPins(pins.filter((p) => p !== id));
    if (id === selected)
      select(blocksOf(route)[Math.max(0, rig.indexOf(b) - 1)]?.id ?? null);
    close();
  }
  function after(id: string) {
    const at = locate(sound.route, id);
    if (at) add({ ...at, index: at.index + 1 });
  }
  function step(delta: number) {
    const next = presets[idx + delta];
    if (next) void choose(next);
  }
  function togglePerform() {
    close();
    setPerform(!perform);
  }
  const insetTop = short ? 74 : phone ? (showChart ? 216 : 158) : 104;
  const switchView = () => setView({ tree: !tree, zoom: canvas.zoom });
  // On a phone, Routing takes the block panel's place, so the block can be
  // seen moving beside it.
  const audiocn = useContext(KnobView) !== null;
  const routing = audiocn && compact && tool === 'Routing';
  const routingReserve = 366;
  // Bring the block back into view when Routing opens and when it closes.
  const wasRouting = useRef(routing);
  useEffect(() => {
    if (wasRouting.current === routing) return;
    wasRouting.current = routing;
    requestAnimationFrame(() => canvas.centre());
  }, [routing, canvas]);
  const { percent: sideLabels } = useSideLabels();
  const style = useBlockStyle();
  const frame = {
    zoom,
    cardSize:
      style === 'gear'
        ? gearCard(compact)
        : compact
          ? undefined
          : focusDesktopCard,
    right: short && open ? Math.min(440, window.innerWidth * 0.56) : 0,
    side: compact
      ? 0
      : focusMeterInset(sideLabels, window.innerWidth) + dockInset,
    bottom: short
      ? 74
      : routing
        ? routingReserve
        : preset.id === 'nested' && !open
          ? 82
          : phone
            ? Math.min(542, Math.max(70, window.innerHeight - insetTop - 124))
            : preset.id === 'quiet'
              ? 390
              : Math.max(108, window.innerHeight * 0.15) +
                (preset.id === 'nested' ? 380 : 300),
    editorBottom: routing && !short ? routingReserve : undefined,
    showPaths: routing && !short,
  };
  function tidyGraph() {
    position({});
  }
  function swap(id: string) {
    // A pinned panel can target a different model than the current selection.
    if (id !== selected) flushSync(() => select(id));
    chooser.current?.showModal();
  }
  const inEditor = !!selected && open && tool !== 'All controls';
  const actions = !perform && !protect && (
    <PresetActions
      compact={!inEditor}
      undo={s.canUndo ? s.undo : undefined}
      redo={s.canRedo ? s.redo : undefined}
      save={{
        label: 'Save & versions',
        onClick: () => launch('Save & versions'),
      }}
    />
  );
  const wordmark = (
    <Button
      className="rf-wordmark"
      variant="ghost"
      title="Oxidal · Library"
      aria-label="Library"
      onClick={() => launch('Library')}
    >
      <img
        src="/brand/wordmark.svg"
        alt="Oxidal"
        className="w-24 [[data-display=stage]_&]:invert"
      />
    </Button>
  );
  const sceneTools = (
    <div className="rf-scene-tools rf-row rf-paper">
      <Button
        variant="ghost"
        aria-expanded={tool === 'Scenes'}
        onClick={() => launch('Scenes')}
      >
        {scene ? (
          <>
            <span className="font-mono">
              {String(sceneIndex + 1).padStart(2, '0')}
            </span>
            Scene · {scene.name}
          </>
        ) : (
          'Scenes'
        )}
        <CaretDown />
      </Button>
      {!perform && !locked && (
        <Button
          variant="ghost"
          className="rf-edit-scenes"
          onClick={() => launch('Edit scenes')}
        >
          Edit scenes
        </Button>
      )}
      {!perform && (
        <Button
          variant="ghost"
          size="icon"
          title="Preset settings"
          aria-label="Preset settings"
          aria-expanded={tool === 'Preset settings'}
          onClick={() => launch('Preset settings')}
        >
          <FadersHorizontal />
        </Button>
      )}
      {bottomScenes && !inEditor && actions}
    </div>
  );
  const toolButtons = (
    <>
      <Button
        size="icon"
        variant={muted ? 'default' : 'ghost'}
        title={muted ? 'Unmute' : 'Mute'}
        aria-label="Mute"
        aria-pressed={muted}
        onClick={() => mute(!muted)}
      >
        {muted ? <SpeakerSlash /> : <SpeakerHigh />}
      </Button>
      <Button
        variant="ghost"
        aria-label="Tools"
        aria-expanded={!!tool}
        className="px-3"
        onClick={() => launch('Tools')}
      >
        <List />
        <span className="rf-extra">Tools</span>
      </Button>
    </>
  );
  return (
    <main
      className="rf"
      aria-label="Rig preview"
      data-show={show}
      {...focusDensity(canvas.zoom)}
      data-chart={showChart}
      data-performing={perform}
      data-short={short}
      data-routing={routing || undefined}
      onKeyDown={(e) => {
        if (
          e.key !== 'Escape' ||
          e.defaultPrevented ||
          !e.currentTarget.contains(e.target as Node) ||
          chooser.current?.open ||
          s.editing() ||
          (e.target as HTMLElement).closest('dialog')
        )
          return;
        if (tool) close();
        else if (!perform) select(null);
      }}
    >
      {transition.busy && (
        <div className="rf-transition">
          {transition.panel}
          <div className="mt-2 flex justify-center gap-2">
            <Button
              variant="outline"
              aria-pressed={muted}
              onClick={() => mute(!muted)}
            >
              {muted ? 'Unmute' : 'Mute'}
            </Button>
            {show && (
              <Button
                variant="outline"
                onClick={() => media.play(!media.playing)}
              >
                {media.playing ? 'Pause backing' : 'Play backing'}
              </Button>
            )}
          </div>
        </div>
      )}
      <div
        inert={transition.busy}
        aria-hidden={transition.busy || undefined}
        className="contents"
      >
        <div
          className="rf-graph"
          inert={perform}
          style={
            {
              visibility: perform ? 'hidden' : undefined,
              '--rf-gear-scale': gearCard(compact).scale,
              '--rf-card-width': frame.cardSize && frame.cardSize.width + 'px',
              '--rf-card-height':
                frame.cardSize && frame.cardSize.height + 'px',
            } as CSSProperties
          }
        >
          {tree ? (
            <PanZoom
              freePan
              control={{ ...canvas, follow }}
              selected={selected}
              frame={frame}
              insetTop={insetTop}
              insetSide={frame.side}
            >
              <RouteView
                route={s.tree}
                sceneColour={
                  sceneIndex >= 0 ? sceneColour(sceneIndex) : undefined
                }
                dragHandle
                blockContent={(id) => {
                  const block = rig.find((b) => b.id === id);
                  return (
                    block && (
                      <BlockFace
                        block={block}
                        pins={pinned}
                        inspect={inspect}
                      />
                    )
                  );
                }}
                selected={selected}
                onSelect={select}
                editing={!locked}
                onChange={s.editTree}
                onAdd={
                  locked ? undefined : (path, index) => add({ path, index })
                }
              />
            </PanZoom>
          ) : (
            <SignalPath
              sceneIndex={sceneIndex}
              route={s.compare ? s.saved.route : sound.route}
              rig={rig}
              selected={selected}
              select={select}
              pins={pinned}
              canvas={{ ...canvas, follow }}
              frame={frame}
              insetTop={insetTop}
              locked={locked}
              muted={muted}
              add={add}
              levels={(side) =>
                launch(side === 'in' ? 'Input levels' : 'Output levels')
              }
              move={move}
              remove={remove}
              toggle={(id) => {
                const b = rig.find((k) => k.id === id);
                if (b) s.controls(b).update({ enabled: !b.enabled });
              }}
              offsets={offsets}
              position={(id, offset) => position({ ...offsets, [id]: offset })}
              inspect={inspect}
              notes={notes}
              onNotes={locked ? undefined : setNotes}
            />
          )}
        </div>
        <header className="rf-overlay">
          {desktop && (
            <div className="rf-brand">
              {wordmark}
              {!perform && !protect && credit}
            </div>
          )}
          <div className="rf-name" role="group" aria-label="Preset and scenes">
            <small>
              {perform
                ? 'Perform'
                : show
                  ? media.reprise
                    ? '09 / Reprise'
                    : '08 / Live show'
                  : 'Rig'}
            </small>
            <div
              className={
                desktop
                  ? 'rf-preset rf-row focus-nav-group'
                  : 'rf-preset rf-row'
              }
            >
              {!desktop && wordmark}
              <Button
                variant="ghost"
                size="icon"
                aria-label="Previous preset"
                title={presets[idx - 1]?.name}
                disabled={!idx}
                onClick={() => step(-1)}
              >
                <CaretLeft />
              </Button>
              <h1>
                <button
                  aria-label={'Choose preset · ' + preset.name}
                  onClick={() => launch('Presets')}
                >
                  {preset.name}
                  <CaretDown size={16} />
                </button>
              </h1>
              {s.edited && <PresetUnsaved reason="Working copy" />}
              <Button
                variant="ghost"
                size="icon"
                aria-label="Next preset"
                title={presets[idx + 1]?.name}
                disabled={idx === presets.length - 1}
                onClick={() => step(1)}
              >
                <CaretRight />
              </Button>
            </div>
            {!bottomScenes && sceneTools}
          </div>
          <div
            className="rf-row rf-paper rf-toolbar"
            role="group"
            aria-label="Session controls"
          >
            {!short && !bottomScenes && !inEditor && actions && (
              <div className="rf-row rf-history">{actions}</div>
            )}
            <Button
              className="rf-perform-toggle"
              variant={perform ? 'default' : 'ghost'}
              aria-label={perform ? 'Edit, back to Rig' : 'Perform view'}
              onClick={togglePerform}
            >
              {perform ? (
                'Edit'
              ) : (
                <>
                  <Play weight="fill" />
                  Perform
                </>
              )}
            </Button>
            {!perform && (
              <ScreenAwakeContext.Provider value={awake}>
                <FullscreenContext.Provider
                  value={{ on: whole, toggle: () => setWhole(!whole) }}
                >
                  <ScreenAwakeButton />
                  <FullscreenButton offClassName="max-md:hidden" />
                </FullscreenContext.Provider>
              </ScreenAwakeContext.Provider>
            )}
            {protect && (
              <Button
                size="icon"
                variant="ghost"
                aria-label="Protected · editing locked"
                onClick={() => launch('Tools')}
              >
                <LockSimple />
              </Button>
            )}
            {toolButtons}
          </div>
        </header>
        {!perform && (
          <RigMonitors
            selected={open ? block : undefined}
            compact={compact}
            muted={muted}
            launch={launch}
          />
        )}
        {perform && (
          <PerformView
            {...{
              session: s,
              preset,
              choose,
              mode,
              setMode,
              media,
              chart: showChart,
              launch,
              muted,
            }}
          />
        )}
        {!perform && bank && (
          <div className="rf-bank rf-live-bank">
            {sound.scenes.map((m, i) => (
              <Button
                key={m.id}
                variant={m === scene ? 'default' : 'outline'}
                onClick={() => s.recall(m.id)}
              >
                {i + 1} {m.name}
              </Button>
            ))}
          </div>
        )}
        <div
          inert={perform || !!preview}
          style={{ visibility: perform || preview ? 'hidden' : undefined }}
        >
          <InspectorBank
            actions={inEditor ? actions : null}
            favorites={favorites}
            expanded={tool === 'All controls' ? detail?.id : undefined}
            session={s}
            {...{
              selected,
              pinned,
              setPinned: setPins,
              phone,
              select,
              open,
              setOpen,
              inspect: highlight,
              locateBlock,
              launch,
              remove,
              locked,
            }}
            reset={tidyGraph}
            swap={swap}
            add={after}
          />
        </div>
        <footer className="rf-overlay">
          {!inEditor && !perform && <FocusHint />}
          <div className="rf-row rf-paper rf-playback">
            {wide && !show && !perform && !protect && (
              <PreviewPreferences button />
            )}
            {show || perform ? (
              <Transport
                media={media}
                chart={chart}
                open={() => launch('Player')}
                showChart={() => {
                  setChart(!chart);
                  if (phone) setTool(null);
                }}
              />
            ) : (
              <Button variant="ghost" onClick={() => launch('Blocks')}>
                <List />
                Blocks
              </Button>
            )}
            {showChart && (
              <Chords
                reprise={media.reprise}
                page={page}
                turn={turn}
                close={() => setChart(false)}
              />
            )}
          </div>
          {bottomScenes && sceneTools}
          {!perform && (
            <div
              className="rf-row rf-paper"
              role="group"
              aria-label="Graph view"
            >
              {!perform && !locked && (
                <Button
                  variant="ghost"
                  aria-label="Add a block"
                  onClick={() =>
                    selected
                      ? after(selected)
                      : add({ path: [], index: sound.route.length })
                  }
                >
                  <Plus />
                  <span className="rf-wide">Add</span>
                </Button>
              )}
              {!tree && (
                <Button
                  variant="ghost"
                  title="Reset block positions"
                  aria-label="Tidy graph"
                  onClick={tidyGraph}
                >
                  <AlignCenterHorizontal />
                  <span className="rf-wide">Tidy</span>
                </Button>
              )}
              <Button
                variant="ghost"
                aria-label={tree ? 'Show map' : 'Show tree'}
                title={tree ? 'Show map' : 'Show tree'}
                onClick={switchView}
              >
                {tree ? <Graph /> : <TreeStructure />}
                <span className="rf-wide">{tree ? 'Map' : 'Tree'}</span>
              </Button>
              <BlockStyleMenu />
              <FocusZoom canvas={canvas} compact={compact} />
              <Button
                variant="ghost"
                size="icon"
                aria-label="Find selected block"
                disabled={!selected}
                onClick={() => selected && locateBlock(selected)}
              >
                <Crosshair />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Graph options"
                onClick={() => launch('Graph')}
              >
                <Graph />
              </Button>
              {!compact && (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={open ? 'Fold controls' : 'Edit block'}
                  disabled={!selected}
                  onClick={() => setOpen(!open)}
                >
                  <FadersHorizontal />
                </Button>
              )}
            </div>
          )}
        </footer>
        {tool && (
          <ToolSheet
            key={
              tool === 'Tools' || tool === 'Settings' || tool === 'Library'
                ? 'directory'
                : tool
            }
            tool={tool}
            onClose={close}
            left={[
              'Presets',
              'Scenes',
              'Edit scenes',
              'Preset settings',
              'Guitars',
              'MIDI',
              'Player',
            ].includes(tool)}
            muted={muted}
            onNavigate={(next) => {
              setPreview(null);
              setTarget(null);
              setTool(next);
            }}
            show={show || perform}
          >
            {tool === 'Tools' && (
              <div className="grid gap-2">
                <Button
                  variant="outline"
                  aria-pressed={protect}
                  onClick={() => {
                    setProtect(!protect);
                    close();
                  }}
                >
                  {protect ? 'Unlock editing' : 'Protect rig'}
                </Button>
                {!protect && !perform && (
                  <>
                    <Button
                      variant="outline"
                      onClick={() => launch('Save & versions')}
                    >
                      Save & versions
                    </Button>
                    {short && (
                      <div className="flex gap-2">
                        <Button
                          variant="outline"
                          disabled={!s.canUndo}
                          onClick={s.undo}
                        >
                          Undo
                        </Button>
                        <Button
                          variant="outline"
                          disabled={!s.canRedo}
                          onClick={s.redo}
                        >
                          Redo
                        </Button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
            {tool === 'Tuner' && (
              <>
                <TunerFace
                  note={40}
                  frequency={82.4}
                  cents={0}
                  day
                  muted={muted}
                  onMuted={mute}
                />
                <small>Simulated input</small>
              </>
            )}
            {tool === 'Preset settings' && (
              <PresetOptions
                session={s}
                name={preset.name}
                launch={launch}
                locked={locked}
                clear={() => {
                  select(null);
                  close();
                }}
              />
            )}
            {tool === 'Presets' && (
              <PresetList active={preset} choose={choose} />
            )}
            {tool === 'Save & versions' && (
              <>
                <Button
                  className="mb-3 w-full"
                  disabled={!s.edited || locked}
                  onClick={() => {
                    s.commit();
                    close();
                  }}
                >
                  Save preset
                </Button>
                <VersionTools session={s} {...{ preset, versions, save }} />
              </>
            )}
            {tool === 'Tone details' && detail?.gear.tone && (
              <ToneDetails
                tone={detail.gear.tone}
                value={detail.gear.model}
                locked={locked}
                onSelect={(model) =>
                  s.controls(detail).update({ gear: { ...detail.gear, model } })
                }
              />
            )}
            {tool === 'Player' && (
              <Mixer
                media={media}
                page={page}
                turn={turn}
                openMetronome={audiocn ? () => launch('Metronome') : undefined}
              />
            )}
            {tool === 'Metronome' && (
              <RigMetronome
                click={{ bpm: media.bpm, level: media.level }}
                onClick={({ bpm, level }) => {
                  media.setBpm(bpm);
                  media.setLevel(level);
                }}
                running={media.click}
                onRunning={media.setClick}
              />
            )}
            {tool === 'Soundcheck' && (
              <Soundcheck
                session={s}
                preset={preset}
                reprise={media.reprise}
                cue={(id) => {
                  s.recall(id);
                  turn(media.reprise ? 2 : 0);
                  media.nextEntry();
                  setChart(true);
                  close();
                }}
              />
            )}
            {tool === 'My controls' && (
              <ChooseControls
                s={s}
                favorites={favorites}
                selected={selected}
                locked={locked}
                close={close}
              />
            )}
            {tool === 'Copy blocks' && (
              <CopyBlocks
                key={selected}
                s={s}
                selected={selected}
                locked={locked}
                clip={clip}
                copy={copy}
                close={close}
              />
            )}
            {tool === 'Scenes' && (
              <>
                {protect && (
                  <p className="mb-2 text-sm">Protected · Editing is locked</p>
                )}
                <SceneReview
                  session={s}
                  preview={preview}
                  setPreview={setPreview}
                  close={close}
                  perform={perform}
                  reveal={(id) => {
                    if (phone) close();
                    locateBlock(id);
                  }}
                />
                {!sound.scenes.length && <p>No scenes yet.</p>}
                {!perform && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {!locked && (
                      <Button
                        variant="outline"
                        onClick={() => launch('Edit scenes')}
                      >
                        Edit scenes
                      </Button>
                    )}
                    {!!scene && (
                      <Button
                        variant="outline"
                        onClick={() => {
                          bankOpen(!bank);
                          close();
                        }}
                      >
                        {bank ? 'Hide scene bank' : 'Pin scene bank'}
                      </Button>
                    )}
                  </div>
                )}
              </>
            )}
            {tool === 'Edit scenes' && !locked && (
              <SceneTools session={s} close={close} />
            )}
            {tool === 'Graph' && (
              <div className="grid gap-2">
                <Button
                  variant="outline"
                  onClick={() => {
                    switchView();
                    close();
                  }}
                >
                  {tree ? 'Map' : 'Tree'}
                </Button>
                <Button variant="outline" onClick={() => launch('Blocks')}>
                  Blocks
                </Button>
                <Button
                  variant="outline"
                  aria-pressed={follow}
                  onClick={() => followBlock(!follow)}
                >
                  Follow {follow ? 'on' : 'off'}
                </Button>
                <Button
                  variant="outline"
                  aria-pressed={canvas.minimap}
                  onClick={() => {
                    canvas.setMinimap(!canvas.minimap);
                    close();
                  }}
                >
                  Minimap {canvas.minimap ? 'on' : 'off'}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    tidyGraph();
                    close();
                  }}
                >
                  Reset block positions
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    select(null);
                    close();
                  }}
                >
                  Clear selection
                </Button>
              </div>
            )}
            {tool === 'All controls' && model && (
              <>
                <h3 className="mb-2 text-xl font-semibold">{model.label}</h3>
                <div className="mb-2 flex flex-wrap gap-2">
                  {!locked && <Scope session={s} />}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      select(model.id);
                      launch('My controls');
                    }}
                  >
                    My controls
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      select(model.id);
                      launch('Copy blocks');
                    }}
                  >
                    Copy blocks
                  </Button>
                </div>
                {plugin && detail ? (
                  <PluginEditor
                    key={model.id}
                    model={model}
                    plugin={plugin}
                    gesture={s.controls(detail)}
                    locked={locked}
                    change={(v) => s.change(model.id, v)}
                  />
                ) : (
                  <BlockFullEditor
                    visual={
                      <ToneGraph
                        full
                        key={model.id}
                        model={model}
                        disabled={locked}
                        adjust={(v) => s.change(model.id, v)}
                        band={(i, v) => s.band(model.id, i, v)}
                      />
                    }
                    block={model}
                    disabled={locked}
                    onControl={(id, value) =>
                      s.change(model.id, { [id]: value })
                    }
                    details={
                      model.origin ? (
                        <SourceCard source={model.origin} />
                      ) : undefined
                    }
                  />
                )}
              </>
            )}
            {tool === 'Routing' && detail && !locked && (
              <RoutingTools
                {...{ sound, detail, close, add, move, remove, select }}
                edit={s.edit}
              />
            )}
            {tool === 'Blocks' && (
              <>
                {block && !locked && block.slot.choices.length > 1 && (
                  <Button
                    variant="outline"
                    onClick={() => chooser.current?.showModal()}
                  >
                    Swap {block.slot.type}
                  </Button>
                )}
                {rig.map((b) => (
                  <Button
                    key={b.id}
                    className="w-full justify-between"
                    variant={selected === b.id ? 'default' : 'ghost'}
                    onClick={() => {
                      locateBlock(b.id);
                      close();
                    }}
                  >
                    {nameOf(b)}
                    {b.gear.tone && <ToneMark tone={b.gear.tone} />}
                    <small>{b.slot.type}</small>
                  </Button>
                ))}
              </>
            )}
          </ToolSheet>
        )}
        {block && (
          <SwapGear
            {...{ downloads, download }}
            key={block.id}
            chooser={chooser}
            block={block}
            update={s.controls(block).update}
            onSwap={() => {
              close();
              setOpen(true);
            }}
          />
        )}
        <BlockChooser
          atConnection
          open={!!adding}
          onOpenChange={(v) => {
            if (!v) add(null);
          }}
          effects={catalogEffects}
          models={MODELS}
          modelRow={(m, addModel) =>
            m.origin?.kind === 'tone3000' ? (
              <CaptureChoice
                key={m.id}
                model={m}
                installed={downloads.includes(m.id)}
                download={() => download([...downloads, m.id])}
                add={addModel}
              />
            ) : null
          }
          makeModel={(m, id, variant) => ({
            selectedModel: variant,
            ...(m.kind === 'cab' ? cab : amp)(id, m.label, m.id),
            kind:
              m.kind === 'pedal' ? 'pedal' : m.kind === 'cab' ? 'cab' : 'amp',
            caption: m.caption,
            origin: m.origin,
          })}
          onChoose={(b, placement) => {
            if (!adding || locked) return;
            const id = crypto.randomUUID();
            const block = prepareBlock({ ...b, id, on: true });
            const route = insertStep(
              sound.route,
              adding.path,
              adding.index,
              placement === 'beside'
                ? {
                    id: crypto.randomUUID(),
                    split: true,
                    branches: [[block], []],
                    levels: [0, 0],
                  }
                : block,
            );
            const scenes =
              scene && s.local
                ? sound.scenes.map((m) => ({
                    ...m,
                    on: { ...m.on, [id]: m.id === scene.id },
                  }))
                : sound.scenes;
            s.edit({ route, scenes });
            select(id);
            close();
            requestAnimationFrame(() => canvas.centre());
          }}
        />
        {dialog}
        {leaving && (
          <LeavePreset
            session={s}
            preset={preset}
            next={leaving}
            cancel={() => leave(null)}
            go={() => openPreset(leaving)}
            locked={locked}
          />
        )}
      </div>
      {footer && !perform && !protect && (
        <div className="rf-product">{footer}</div>
      )}
    </main>
  );
}
