// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  ArrowDown,
  ArrowUp,
  ClockCounterClockwise,
  Faders,
  GitFork,
  MusicNote,
  PencilSimple,
  SquaresFour,
  Trash,
} from '@phosphor-icons/react';
import * as React from 'react';

import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { useConfirm } from '../components/ui/confirm';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '../components/ui/popover';
import { Switch } from '../components/ui/switch';
import { Caption, Title } from '../components/ui/text';
import { Toggle } from '../components/ui/toggle';
import { glyphForBlock } from '../lib/block-glyphs';
import { useChainCanvasControl } from '../lib/chain-canvas-control';
import { cn } from '../lib/cn';
import { scaleFromMidi } from '../lib/midi';
import { originOf } from '../lib/model-origin';
import { previewOf } from '../lib/preview';
import {
  blocksOf,
  branchName,
  getList,
  insertStep,
  isSplit,
  type ListPath,
  locate,
  moveStep,
  removeStep,
  type Split,
  startBranch,
  type Step,
  updateBlock,
} from '../lib/route';
import { type Change, diffRoutes } from '../lib/route-diff';
import { edgeKey, type RouteAt, routeGraph } from '../lib/route-graph';
import {
  applyScene,
  sceneDifferences,
  sceneValueCount,
  setSceneValue,
  splitSceneEdit,
} from '../lib/scene';
import { sceneColour } from '../lib/scene-colours';
import { useAllControls } from '../lib/use-all-controls';
import { useVerticalRig } from '../lib/use-media';
import { useRemembered } from '../lib/use-remembered';
import {
  BlockEditor,
  BlockFullEditor,
  type BlockModel,
} from '../widgets/block-editor';
import { SourceCard } from '../widgets/block-source';
import { ChainCanvas } from '../widgets/chain-canvas';
import { ChangeScope } from '../widgets/change-scope';
import { BlockOutputLevels, IrFacts, IrStereo } from '../widgets/ir-facts';
import { MidiTarget } from '../widgets/midi';
import { ModelStepper } from '../widgets/model-stepper';
import { NativeBandGraph } from '../widgets/native-band-graph';
import { PanZoom } from '../widgets/pan-zoom';
import { RouteView } from '../widgets/route-view';
import { SceneChange, type SceneChangeSettings } from '../widgets/scene-change';
import { SceneEditor, type SceneModel } from '../widgets/scene-editor';
import { type Scene, ScenePads } from '../widgets/scene-pad';
import {
  BlockPanelControl,
  blockPanelVisualClass,
  SelectedBlockPanel,
} from '../widgets/selected-block-panel';
import {
  ChangeList,
  CompareToggle,
  type PresetVersion,
  VersionPicker,
} from '../widgets/versions';
import { VisualControl } from '../widgets/visual-control';
import { BlockActions } from './block-actions';
import { BlockChooser, type EffectChoice } from './block-chooser';
import { ChainWorkspace } from './chain-workspace';
import type { ToneCatalogue, ToneSelect } from './model-browser';
import { RigEditHistory } from './rig-edit-history';
import { RigHeading } from './rig-heading';
import {
  type BlockType,
  type ModelChoice,
  SwapSheet,
  type Trial,
} from './swap-sheet';
import { DockableSheet } from './tool-dock';

export type RigRoute = Step<BlockModel>[];

function usePhone() {
  const [phone, setPhone] = React.useState(false);
  React.useEffect(() => {
    const query = window.matchMedia('(max-width: 47.99rem)');
    const update = () => setPhone(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return phone;
}

/** Where a block sits, in words: "Lead › 2 of 4", or "Main line · 3 of 5". */
function whereOf(route: RigRoute, id: string) {
  const at = locate(route, id);
  if (!at) return '';
  const names: string[] = [];
  for (let k = 0; k < at.path.length; k += 2) {
    const split = getList(route, at.path.slice(0, k))[
      at.path[k]!
    ] as Split<BlockModel>;
    names.push(branchName(split, at.path[k + 1]!));
  }
  const list = getList(route, at.path);
  return `${names.length ? names.join(' › ') : 'Main line'} · ${at.index + 1} of ${list.length}`;
}

function withPreview(route: RigRoute): RigRoute {
  return route.map((s) =>
    isSplit(s)
      ? { ...s, branches: s.branches.map((b) => withPreview(b)) }
      : { ...s, preview: previewOf(s) },
  );
}

/**
 * The rig: where a sound is shaped. One surface for playing and editing.
 *
 * - The heading names the preset and its **version** (Default, Friday gig…);
 *   edits made anywhere sit on top of that version until you save them over
 *   it, save them as a new version, or discard them. **Edited / Saved**
 *   switches what you hear for an instant A/B, and the change count opens
 *   the list of what changed, each with its own undo.
 * - **Changes:** beside the name says where a change goes; blocks the
 *   playing scene changes carry a small mark.
 * - The **route** draws the real signal: splits, branches (an empty one is
 *   dry), joins, splits again. A meter on each wire shows the level after
 *   each block. Hold a block to hear the sound without it.
 * - Tap a block: on laptops its drawing and main values open in the strip
 *   under the route (drag the drawing itself); on phones a bottom sheet with
 *   sliders. "All controls" is always one tap further.
 * - **Edit** adds + targets, long-press drag (drop on "Parallel" to run two
 *   blocks side by side) and a toolbar: earlier, later, parallel, remove.
 * @see docs/development.md#shared-ui-runtime-contracts
 */
export function RigSurface({
  presetName,
  presetSteps,
  presetTitle,
  stompControls,
  playing = false,
  route,
  saved,
  onRoute,
  versions,
  currentVersion,
  onVersion,
  onSaveVersion,
  onSaveVersionAs,
  onMakeDefault,
  scenes,
  activeScene,
  onScene,
  sceneChanged,
  sceneSettings,
  defaultSceneSettings,
  savedSceneSettings,
  onSceneSettings,
  transition,
  onTransition,
  comparison,
  onCompare,
  onDiscard,
  onUndo,
  onRedo,
  onTuner,
  changeList,
  levels,
  inputLevel,
  onAudition,
  onAdd,
  models,
  blockTypes,
  effects,
  blockTools,
  downloads,
  onGetModel,
  catalogue,
  toneSelect,
  chainView = 'route',
  header,
  className,
}: {
  presetName: string;
  presetSteps?: React.ReactNode;
  presetTitle?: React.ReactNode;
  stompControls?: React.ReactNode;
  playing?: boolean;
  /** The route as edited (what plays). */
  route: RigRoute;
  /** The version as saved, for compare and the change list. */
  saved: RigRoute;
  onRoute: (route: RigRoute) => void;
  versions: PresetVersion[];
  currentVersion: string;
  onVersion: (id: string) => void;
  onSaveVersion: () => void;
  onSaveVersionAs: (name: string) => void;
  onMakeDefault: (id: string) => void;
  scenes: Scene[];
  activeScene: string | null;
  onScene: (id: string) => void;
  sceneChanged?: string[];
  /** What each scene plays, for the scene editor; scenes without settings start from the preset. */
  sceneSettings?: SceneModel[];
  /** Story/local-editor initial settings; runtime consumers use sceneSettings. */
  defaultSceneSettings?: SceneModel[];
  savedSceneSettings?: SceneModel[];
  onSceneSettings?: (scenes: SceneModel[]) => void;
  transition?: SceneChangeSettings;
  onTransition?: (settings: SceneChangeSettings) => void;
  /** Confirmed audible comparison, never an optimistic hearing indicator. */
  comparison?: 'edited' | 'saved';
  onCompare?: (comparison: 'edited' | 'saved') => void;
  /** Complete product discard, including non-route settings and scene edits. */
  onDiscard?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  onTuner?: () => void;
  /** Complete product changes, including data absent from the visual route. */
  changeList?: Change[];
  levels?: Record<string, number>;
  inputLevel?: number;
  onAudition?: (id: string | null) => void;
  onAdd?: (path: ListPath, index: number) => void;
  /** Models on the device and from TONE3000 that amps, cabs and pedals can try. */
  models?: ModelChoice[];
  /** Block types a block can turn into, keeping its place. */
  blockTypes?: BlockType[];
  /** With effects, each + opens the block chooser instead of calling onAdd. */
  effects?: EffectChoice[];
  /** Extra tools at the end of a block's full editor, such as NAM capture tools for amps. */
  blockTools?: (block: BlockModel) => React.ReactNode;
  /** TONE3000 downloads in progress for the Change sheet: model id → percent. */
  downloads?: Record<string, number>;
  /** Download a TONE3000 model from the Change sheet. */
  onGetModel?: (choice: ModelChoice) => void;
  /** Search TONE3000 from the Change sheet. */
  catalogue?: ToneCatalogue;
  /** TONE3000's own catalogue page for the Change sheet. */
  toneSelect?: ToneSelect;
  /**
   * `map` draws the chain as a map you pan and zoom (Tree switches back to
   * the route), with the chain bar and the panel under it. The parent gives
   * the surface its height.
   */
  chainView?: 'route' | 'map';
  /** With the map: drawn instead of the heading, such as the top bar and preset row. */
  header?: React.ReactNode;
  className?: string;
}) {
  const mapMode = chainView === 'map';
  const canvas = useChainCanvasControl();
  const [view, setView] = React.useState<'map' | 'tree'>('map');
  const vertical = useVerticalRig();
  const phone = usePhone();
  const [swap, setSwap] = React.useState(false);
  const [adding, setAdding] = React.useState<{
    path: ListPath;
    index: number;
  } | null>(null);
  const before = React.useRef<BlockModel | null>(null);
  const [localCompare, setLocalCompare] = React.useState<'edited' | 'saved'>(
    'edited',
  );
  const compare = comparison ?? localCompare;
  const setCompare = (next: 'edited' | 'saved') => {
    if (comparison === undefined) setLocalCompare(next);
    onCompare?.(next);
  };
  const [scope, setScope] = React.useState<'scene' | 'preset'>(
    sceneSettings && activeScene ? 'scene' : 'preset',
  );
  const [minimised, setMinimised] = useRemembered(
    'oxidal.rig.controls-minimised',
    false,
  );
  const [editing, setEditing] = React.useState(false);
  const [showScenes, setShowScenes] = React.useState(true);
  const [sceneEditor, setSceneEditor] = React.useState(false);
  const [localTransition, setLocalTransition] =
    React.useState<SceneChangeSettings>({
      mode: 'trails',
      fadeMs: 30,
      presetTrails: true,
    });
  const sceneChange = transition ?? localTransition;
  const setSceneChange = (next: SceneChangeSettings) => {
    if (transition === undefined) setLocalTransition(next);
    onTransition?.(next);
  };
  const [localScenes, setLocalScenes] = React.useState<SceneModel[]>(() =>
    scenes.map(
      (s) =>
        defaultSceneSettings?.find((m) => m.id === s.id) ?? {
          id: s.id,
          name: s.name,
          on: {},
          levels: {},
        },
    ),
  );
  const sceneModels = sceneSettings ?? localScenes;
  const setSceneModels = (
    update: SceneModel[] | ((all: SceneModel[]) => SceneModel[]),
  ) => {
    const next = typeof update === 'function' ? update(sceneModels) : update;
    if (sceneSettings === undefined) setLocalScenes(next);
    onSceneSettings?.(next);
  };
  const [sheet, setSheet] = React.useState(false);
  const [full, setFull] = React.useState(false);
  // A laptop opens every control in the block card; a narrower screen, a sheet.
  const allControls = useAllControls();
  const activeIndex = scenes.findIndex((sc) => sc.id === activeScene);
  const sceneModel =
    scope === 'scene' && compare !== 'saved'
      ? sceneModels.find((m) => m.id === activeScene)
      : undefined;
  const shown =
    compare === 'saved'
      ? applyScene(
          saved,
          savedSceneSettings?.find((scene) => scene.id === activeScene),
        )
      : applyScene(route, sceneModel);
  // In "This scene", on or off and branch levels go to the playing scene;
  // settings, moves and new blocks still change the whole preset.
  // A block added while editing a scene plays in that scene only.
  const change = (next: RigRoute) => {
    if (!sceneModel) return onRoute(next);
    const edit = splitSceneEdit(next, route, sceneModel);
    const known = new Set(blocksOf(route).map((b) => b.id));
    const added = blocksOf(next)
      .filter((b) => !known.has(b.id))
      .map((b) => b.id);
    setSceneModels((all) =>
      all.map((m) =>
        m.id === sceneModel.id
          ? edit.scene
          : {
              ...m,
              on: {
                ...m.on,
                ...Object.fromEntries(added.map((id) => [id, false])),
              },
            },
      ),
    );
    onRoute(edit.route);
  };
  const { ask, dialog: confirmDialog } = useConfirm();
  const duplicate = (b: BlockModel) => {
    const at = locate(route, b.id);
    if (!at) return;
    const taken = new Set(blocksOf(route).map((x) => x.label));
    let n = 2;
    while (taken.has(`${b.label} (${n})`)) n++;
    const copy: BlockModel = {
      ...structuredClone(b),
      id: `${b.id}-${n}`,
      label: `${b.label} (${n})`,
    };
    // The copy plays only where you are: this scene, or nowhere until a scene uses it.
    setSceneModels((all) =>
      all.map((m) => ({
        ...m,
        on: { ...m.on, [copy.id]: m.id === sceneModel?.id },
      })),
    );
    onRoute(insertStep(route, at.path, at.index + 1, copy));
    setSelected(copy.id);
  };
  const removeBlock = async (b: BlockModel) => {
    const ok = await ask({
      title: `Remove ${b.label}?`,
      body: scenes.length
        ? `It leaves ${presetName} and every scene. To leave it out of one scene only, choose This scene and switch it off.`
        : `It leaves ${presetName}. The change list can put it back until you save.`,
      confirm: 'Remove',
      destructive: true,
    });
    if (!ok) return;
    onRoute(removeStep(route, b.id));
    setSceneModels((all) =>
      all.map((m) => {
        const on = { ...m.on };
        delete on[b.id];
        return { ...m, on };
      }),
    );
  };
  const blocks = blocksOf(shown);
  const [selected, setSelected] = React.useState<string | null>(
    blocks[2]?.id ?? blocks[0]?.id ?? null,
  );
  const block = blocks.find((b) => b.id === selected) ?? null;
  const changes = changeList ?? [
    ...diffRoutes(saved, route),
    ...(savedSceneSettings &&
    JSON.stringify(savedSceneSettings) !== JSON.stringify(sceneModels)
      ? [{ kind: 'settings' as const, text: 'Scene settings changed' }]
      : []),
  ];
  const reading = compare === 'saved';
  const mapped = routeGraph(shown, glyphForBlock);

  // Several changes can arrive in one gesture (two points of a drawing);
  // each builds on the last, not on the route as it was when drawn.
  const latest = React.useRef(route);
  React.useEffect(() => {
    latest.current = route;
  }, [route]);
  const editNativeBlock = (
    id: string,
    fields: Pick<BlockModel, 'irImage' | 'bands' | 'outputDb'>,
  ) => {
    const next = updateBlock(latest.current, id, (b) => ({
      ...b,
      ...fields,
      unsaved: true,
    }));
    latest.current = next;
    onRoute(next);
  };
  const control = (id: string, controlId: string, value: number) => {
    // In "This scene", a value belongs to the playing scene (H-1).
    if (sceneModel) {
      setSceneModels((all) =>
        all.map((m) =>
          m.id === sceneModel.id ? setSceneValue(m, id, controlId, value) : m,
        ),
      );
      return;
    }
    const next = updateBlock(latest.current, id, (b) => ({
      ...b,
      unsaved: true,
      controls: b.controls.map((c) =>
        c.id === controlId ? { ...c, value } : c,
      ),
    }));
    latest.current = next;
    onRoute(next);
  };
  const toggle = (id: string, on: boolean) =>
    change(updateBlock(shown, id, (b) => ({ ...b, on })));
  const shift = (delta: -1 | 1) => {
    if (!selected) return;
    const at = locate(route, selected);
    if (!at) return;
    onRoute(
      moveStep(
        route,
        selected,
        at.path,
        delta < 0 ? Math.max(0, at.index - 1) : at.index + 2,
      ),
    );
  };

  const canSwap = Boolean(models?.length || blockTypes?.length);
  // Stepping through models in the block panel: the next or previous model
  // of the same kind that is on the device, at matched loudness, with one
  // tap back to where the block started.
  const [stepOrigin, setStepOrigin] = React.useState<BlockModel | null>(null);
  const kindOf = (b: BlockModel) =>
    b.kind === 'amp' || b.kind === 'cab' || b.kind === 'pedal' ? b.kind : null;
  const ready = block
    ? (models ?? []).filter(
        (m) => m.kind === kindOf(block) && (m.from === 'mine' || m.downloaded),
      )
    : [];
  const modelAt = block
    ? ready.findIndex((m) => m.id === block.source?.value)
    : -1;
  const stepped =
    block && stepOrigin?.id === block.id && stepOrigin.label !== block.label;
  const stepModel = (delta: -1 | 1) => {
    if (!block || !ready.length) return;
    const was = stepOrigin?.id === block.id ? stepOrigin : block;
    setStepOrigin(was);
    before.current = was;
    const next =
      ready[
        modelAt < 0
          ? delta > 0
            ? 0
            : ready.length - 1
          : (modelAt + delta + ready.length) % ready.length
      ]!;
    const loud = (models ?? []).find(
      (m) => m.id === was.source?.value,
    )?.loudness;
    trySwap({
      kind: 'model',
      choice: next,
      trim:
        loud !== undefined && next.loudness !== undefined
          ? Math.round((loud - next.loudness) * 10) / 10
          : 0,
    });
  };
  const openSwap = (id: string) => {
    before.current = blocksOf(route).find((b) => b.id === id) ?? null;
    setSelected(id);
    setSwap(true);
  };
  const trySwap = (trial: Trial) => {
    const was = before.current;
    if (!was) return;
    onRoute(
      updateBlock(route, was.id, (b) => {
        if (trial.kind === 'type')
          return { ...trial.type.make(was.id), on: was.on, unsaved: true };
        const { choice } = trial;
        const options = b.source?.options ?? [];
        // Loudness matching moves the block's own level, from where it was.
        const controls = was.controls.map((c) =>
          c.id === 'level' && trial.trim
            ? {
                ...c,
                value: Math.min(c.max, Math.max(c.min, c.value + trial.trim)),
              }
            : c,
        );
        return {
          ...b,
          controls,
          label: choice.label,
          caption: choice.caption,
          origin: originOf(choice),
          unsaved: true,
          source: b.source && {
            ...b.source,
            value: choice.id,
            options: options.some((o) => o.value === choice.id)
              ? options
              : [
                  ...options,
                  {
                    value: choice.id,
                    label: choice.label,
                    caption: choice.caption,
                  },
                ],
          },
        };
      }),
    );
  };

  const stepTo = (delta: -1 | 1) => {
    if (!block) return;
    const next = blocks[blocks.indexOf(block) + delta];
    if (!next) return;
    setSelected(next.id);
    document
      .querySelector(`[data-block="${CSS.escape(next.id)}"]`)
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  const select = (id: string) => {
    setSelected(id);
    if (phone && !editing && !reading) setSheet(true);
  };

  const main = block ? block.controls.filter((c) => c.main).slice(0, 4) : [];
  const blockSwitch = (id: string, labelled = false) =>
    block && (
      <MidiTarget
        id={`${block.id}:on`}
        label={`${block.label} · on/off`}
        kind="switch"
        group="Blocks"
        onMidi={(m) =>
          (m.kind === 'pc' || m.value > 0) && toggle(block.id, !block.on)
        }
      >
        <Switch
          id={id}
          aria-label={labelled ? undefined : `${block.label} on`}
          checked={block.on}
          onCheckedChange={(on) => toggle(block.id, on)}
          disabled={reading}
        />
      </MidiTarget>
    );

  const heading = (
    <RigHeading
      playing={playing}
      identity={
        <>
          <Title size="md" className="truncate" aria-label={presetName}>
            {presetTitle ?? presetName}
          </Title>
          {presetSteps}
          <VersionPicker
            presetName={presetName}
            versions={versions}
            current={currentVersion}
            changes={changes.length}
            onSelect={onVersion}
            onSave={onSaveVersion}
            onSaveAs={onSaveVersionAs}
            onMakeDefault={onMakeDefault}
            onDiscard={
              onDiscard ??
              (() => {
                onRoute(saved);
                if (savedSceneSettings) setSceneModels(savedSceneSettings);
              })
            }
          />
          {!mapMode && (
            <ChangeScope
              scope={scope}
              sceneName={scenes[activeIndex]?.name ?? 'This scene'}
              sceneColour={
                activeIndex >= 0
                  ? (scenes[activeIndex]?.colour ?? sceneColour(activeIndex))
                  : undefined
              }
              onScope={setScope}
              onEditScenes={() => setSceneEditor(true)}
            />
          )}
          {reading && <Badge tone="selected">Hearing the saved version</Badge>}
        </>
      }
    >
      {!mapMode && changes.length > 0 && (
        <>
          <CompareToggle value={compare} onChange={setCompare} />
          <Popover>
            <PopoverTrigger asChild>
              <Button size="sm" variant="outline">
                <ClockCounterClockwise /> {changes.length}{' '}
                {changes.length === 1 ? 'change' : 'changes'}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-96">
              <ChangeList
                changes={changes}
                onRevert={(change) =>
                  change.kind === 'value' &&
                  control(change.block, change.control, change.from)
                }
              />
            </PopoverContent>
          </Popover>
        </>
      )}
      <Toggle size="sm" pressed={showScenes} onPressedChange={setShowScenes}>
        <SquaresFour /> Scenes
      </Toggle>
      <Button
        size="sm"
        variant="outline"
        disabled={reading || !scenes.length}
        onClick={() => setSceneEditor(true)}
      >
        Edit scenes
      </Button>
      <Button size="sm" variant="outline" disabled={!onTuner} onClick={onTuner}>
        <MusicNote /> Tuner
      </Button>
      <Toggle
        size="sm"
        pressed={editing}
        onPressedChange={setEditing}
        disabled={reading}
      >
        <PencilSimple /> Edit
      </Toggle>
    </RigHeading>
  );
  const scenePads = (
    <>
      {showScenes && (
        <div className="grid gap-2 px-page">
          <ScenePads
            scenes={scenes.map((sc, i) => ({
              ...sc,
              colour: sc.colour ?? sceneColour(i),
            }))}
            active={activeScene}
            onSelect={(id) => {
              setScope('scene');
              onScene(id);
            }}
          />
        </div>
      )}
    </>
  );
  const routeView = (
    <RouteView
      route={withPreview(shown)}
      onChange={change}
      selected={selected}
      onSelect={select}
      editing={editing && !reading}
      levels={levels}
      inputLevel={inputLevel}
      onAudition={onAudition}
      sceneChanged={
        sceneModel ? sceneDifferences(route, sceneModel) : sceneChanged
      }
      sceneColour={
        activeIndex >= 0
          ? (scenes[activeIndex]?.colour ?? sceneColour(activeIndex))
          : undefined
      }
      onAdd={effects ? (path, index) => setAdding({ path, index }) : onAdd}
    />
  );
  const editToolbar = (
    <>
      {editing && block && (
        <div
          role="toolbar"
          aria-label={`Edit ${block.label}`}
          className="flex flex-wrap items-center gap-2 border-t border-border px-page py-2"
        >
          <span className="mr-1 text-sm font-medium">{block.label}</span>
          <Button size="sm" variant="outline" onClick={() => shift(-1)}>
            <ArrowUp /> Earlier
          </Button>
          <Button size="sm" variant="outline" onClick={() => shift(1)}>
            <ArrowDown /> Later
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => onRoute(startBranch(route, block.id))}
          >
            <GitFork className="rotate-90" /> Parallel path
          </Button>
          <Button
            size="sm"
            variant="destructive"
            onClick={() => removeBlock(block)}
          >
            <Trash /> Remove
          </Button>
          <BlockActions
            block={block}
            route={route}
            onRoute={onRoute}
            onDuplicate={() => duplicate(block)}
            onRemove={() => removeBlock(block)}
          />
          <Caption as="span" className="text-xs">
            Or hold a block and drag it; drop on “Parallel” to run it beside
            another.
          </Caption>
        </div>
      )}
    </>
  );
  const blockDock = (
    <>
      {block && !editing && (
        <div
          data-slot="block-dock"
          className={cn(
            'hidden px-page md:block',
            mapMode ? 'pb-3' : 'sticky bottom-0 z-strip pt-1 pb-3',
          )}
        >
          <SelectedBlockPanel
            title={block.label}
            caption={block.caption ?? block.kind}
            position={whereOf(shown, block.id)}
            source={block.origin}
            glyph={glyphForBlock(block)}
            on={block.on}
            onPrevious={
              blocks.indexOf(block) > 0 ? () => stepTo(-1) : undefined
            }
            onNext={
              blocks.indexOf(block) < blocks.length - 1
                ? () => stepTo(1)
                : undefined
            }
            onMinimise={() => setMinimised(true)}
            minimised={minimised}
            onExpand={() => setMinimised(false)}
            preview={main
              .map((c) => `${c.label} ${c.value}${c.unit ?? ''}`)
              .join(' · ')}
            renderSwitch={(id) => blockSwitch(id, true)}
            onChange={canSwap ? () => openSwap(block.id) : undefined}
            changeDisabled={reading}
            onAllControls={() =>
              allControls.inPlace ? allControls.toggle() : setFull(true)
            }
            allControls={
              allControls.open ? (
                <>
                  <BlockFullEditor
                    block={block}
                    // The panel draws the block beside its main values.
                    visual={null}
                    onControl={(c, v) => control(block.id, c, v)}
                  />
                  {blockTools?.(block)}
                </>
              ) : undefined
            }
            controlCount={block.controls.length}
            beforeBypass={
              sceneModel &&
              sceneValueCount(sceneModel, block.id) > 0 && (
                <div
                  data-slot="scene-values"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-foreground px-3 py-1.5"
                >
                  <Caption as="span" className="text-xs">
                    {sceneModel.name} sets{' '}
                    {sceneValueCount(sceneModel, block.id)} of its values
                  </Caption>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      setSceneModels((all) =>
                        all.map((m) => {
                          if (m.id !== sceneModel.id) return m;
                          const values = { ...m.values };
                          delete values[block.id];
                          return { ...m, values, edited: true };
                        }),
                      )
                    }
                  >
                    Use the preset's values
                  </Button>
                </div>
              )
            }
            modelStepper={
              ready.length > 1 && (
                <ModelStepper
                  label={`Try another ${kindOf(block) === 'cab' ? 'cab' : kindOf(block) === 'pedal' ? 'pedal' : 'amp'} model`}
                  title="Each model plays as loud as the one you started with"
                  name={block.label}
                  count={ready.length}
                  index={modelAt}
                  units={block.kind === 'cab' ? 'IRs' : 'models'}
                  disabled={reading}
                  onStep={stepModel}
                  backLabel={
                    stepOrigin ? `Back to ${stepOrigin.label}` : undefined
                  }
                  onBack={
                    stepped && stepOrigin
                      ? () =>
                          onRoute(
                            updateBlock(route, stepOrigin.id, () => stepOrigin),
                          )
                      : undefined
                  }
                />
              )
            }
            actions={
              <BlockActions
                block={block}
                route={route}
                onRoute={onRoute}
                onDuplicate={() => duplicate(block)}
                onRemove={() => removeBlock(block)}
                disabled={reading}
              />
            }
            visual={
              <>
                {block.bands ? (
                  <NativeBandGraph
                    bands={block.bands}
                    enabled={block.on}
                    disabled={reading}
                    onBand={(index, band) =>
                      editNativeBlock(block.id, {
                        bands: block.bands!.map((b, i) =>
                          i === index ? band : b,
                        ),
                      })
                    }
                  />
                ) : (
                  <VisualControl
                    kind={block.kind}
                    role={block.role}
                    controls={block.controls}
                    onControl={(c, v) => control(block.id, c, v)}
                    disabled={reading}
                    className={cn(
                      blockPanelVisualClass,
                      !block.on && 'text-muted-foreground',
                    )}
                  />
                )}
                {block.outputDb && (
                  <BlockOutputLevels levels={block.outputDb} />
                )}
                {block.irImage && (
                  <IrStereo
                    image={block.irImage}
                    disabled={reading}
                    onChange={(stereo) =>
                      editNativeBlock(block.id, {
                        irImage: stereo ? 'stereo' : 'mono-user',
                        outputDb: stereo ? [-12, -18] : [-15, -15],
                      })
                    }
                  />
                )}
                {block.kind === 'cab' && (
                  <IrFacts source={block.origin} hint className="pt-2" />
                )}
              </>
            }
            controls={main.map((c) => (
              <BlockPanelControl
                key={c.id}
                caption={c.label}
                wrap={(field) => (
                  <MidiTarget
                    id={`${block.id}:${c.id}`}
                    label={`${block.label} · ${c.label}`}
                    kind="continuous"
                    group="Blocks"
                    onMidi={(m) =>
                      m.kind === 'cc' &&
                      control(
                        block.id,
                        c.id,
                        scaleFromMidi(m.value, c.min, c.max, c.step ?? 0.1),
                      )
                    }
                  >
                    {field}
                  </MidiTarget>
                )}
                field={{
                  label: `${block.label} ${c.label}`,
                  value: c.value,
                  min: c.min,
                  max: c.max,
                  step: c.step ?? 0.5,
                  fine: (c.step ?? 0.5) / 5,
                  unit: c.unit,
                  digits: c.step && c.step >= 1 ? 0 : 1,
                  disabled: reading,
                  onChange: (value) => control(block.id, c.id, value),
                }}
              />
            ))}
          />
        </div>
      )}
    </>
  );
  const overlays = (
    <>
      {phone && (
        <BlockEditor
          block={block}
          open={sheet}
          onOpenChange={setSheet}
          anchor={null}
          onControl={control}
          onToggle={toggle}
          onSwap={canSwap ? openSwap : undefined}
        />
      )}

      {effects && (
        <BlockChooser
          open={Boolean(adding)}
          onOpenChange={(open) => !open && setAdding(null)}
          models={models ?? []}
          effects={effects}
          onChoose={(added) => {
            if (adding)
              change(insertStep(shown, adding.path, adding.index, added));
            setSelected(added.id);
          }}
        />
      )}

      {confirmDialog}
      <DockableSheet
        id="scenes"
        title="Edit scenes"
        description={`Choose which blocks play in each scene of ${presetName}. Switch any capture, cabinet or effect on or off.`}
        icon={<SquaresFour />}
        open={sceneEditor}
        onOpenChange={setSceneEditor}
        className="md:w-[min(56rem,100vw)]"
      >
        <SceneChange value={sceneChange} onChange={setSceneChange} />
        <SceneEditor
          route={route}
          onRoute={onRoute}
          scenes={sceneModels}
          onScenes={setSceneModels}
          active={activeScene}
          onSelect={(id) => {
            setScope('scene');
            onScene(id);
          }}
        />
      </DockableSheet>

      {canSwap && (
        <SwapSheet
          block={block}
          open={swap}
          onOpenChange={setSwap}
          models={models ?? []}
          types={blockTypes ?? []}
          onTry={trySwap}
          downloads={downloads}
          onGet={onGetModel}
          catalogue={catalogue}
          select={toneSelect}
          onBack={() => {
            const was = before.current;
            if (was) onRoute(updateBlock(route, was.id, () => was));
          }}
        />
      )}

      {block && (
        <DockableSheet
          id="block-controls"
          title={block.label}
          description={block.caption ?? block.kind}
          icon={<Faders />}
          open={full}
          onOpenChange={setFull}
          footer={
            <Button variant="outline" onClick={() => setFull(false)}>
              Done
            </Button>
          }
        >
          {block.origin && <SourceCard source={block.origin} />}
          <BlockFullEditor
            block={block}
            onControl={(c, v) => control(block.id, c, v)}
          />
          {blockTools?.(block)}
        </DockableSheet>
      )}
    </>
  );

  if (mapMode) {
    // The chain bar's compact height in the bar; the panel's own height below it.
    const scopeControl = (size: 'sm' | 'xs' = 'sm') => (
      <ChangeScope
        size={size}
        scope={scope}
        sceneName={scenes[activeIndex]?.name ?? 'This scene'}
        sceneColour={
          activeIndex >= 0
            ? (scenes[activeIndex]?.colour ?? sceneColour(activeIndex))
            : undefined
        }
        onScope={setScope}
        onEditScenes={() => setSceneEditor(true)}
      />
    );
    const addHere = (at: RouteAt) =>
      effects ? setAdding(at) : onAdd?.(at.path, at.index);
    const canAdd = Boolean(effects || onAdd) && !reading;
    const where = selected ? locate(route, selected) : null;
    return (
      <section
        data-slot="rig-surface"
        aria-label="Rig"
        className={cn('flex min-h-0 flex-col', className)}
      >
        {header ?? heading}
        <ChainWorkspace
          canvas={canvas}
          chainView={view}
          onChainView={setView}
          selected={block ? { name: block.label, on: block.on } : null}
          onAdd={
            canAdd && where
              ? () => addHere({ path: where.path, index: where.index + 1 })
              : undefined
          }
          edits={{
            count: changes.length,
            showChanges: !!(onUndo || onRedo),
            list: (
              <div className="grid gap-2">
                {changes.length > 0 && (
                  <ChangeList
                    changes={changes}
                    onRevert={(c) =>
                      c.kind === 'value' && control(c.block, c.control, c.from)
                    }
                  />
                )}
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <RigEditHistory undo={onUndo} redo={onRedo} />
                  {onDiscard && changes.length > 0 && (
                    <Button variant="outline" size="sm" onClick={onDiscard}>
                      Discard all changes…
                    </Button>
                  )}
                </div>
              </div>
            ),
            compare,
            onCompare: setCompare,
            scope: scopeControl('xs'),
            onSave: onSaveVersion,
          }}
          chain={
            view === 'map' ? (
              <ChainCanvas
                toolbar="none"
                control={canvas}
                flowing={playing}
                graph={mapped.graph}
                selected={selected}
                onSelect={(id) => id && select(id)}
                laneLabel={(lane) => mapped.lanes[lane] ?? `Path ${lane + 1}`}
                card={(id) => {
                  const b = blocks.find((x) => x.id === id);
                  if (!b) return undefined;
                  return {
                    caption: b.caption ?? b.kind,
                    preview: previewOf(b) || undefined,
                    kind: b.kind,
                    on: b.on,
                    unsaved: b.unsaved,
                    sceneMark: (sceneModel
                      ? sceneDifferences(route, sceneModel)
                      : (sceneChanged ?? [])
                    ).includes(id),
                  };
                }}
                onPlus={
                  editing && canAdd
                    ? (edge) => {
                        const at = mapped.at.get(edgeKey(edge));
                        if (at) addHere(at);
                      }
                    : undefined
                }
                plusLabel={(edge) => {
                  const name = (id: string) =>
                    mapped.graph.nodes.find((n) => n.id === id)?.name ?? id;
                  return `Add a block between ${name(edge[0])} and ${name(edge[1])}`;
                }}
                onMove={
                  editing && !reading
                    ? (id, edge) => {
                        const at = mapped.at.get(edgeKey(edge));
                        if (at) onRoute(moveStep(route, id, at.path, at.index));
                      }
                    : undefined
                }
                disabled={reading}
              />
            ) : (
              // The tree pans, zooms and centres like the map.
              <PanZoom
                control={canvas}
                selected={selected}
                still={vertical}
                className={vertical ? 'h-full overflow-auto py-4' : undefined}
              >
                {routeView}
              </PanZoom>
            )
          }
        >
          {(layout) => (
            <div className="grid gap-2 pt-2">
              {header && (
                <div
                  role="group"
                  aria-label="Rig actions"
                  className="flex flex-wrap items-center gap-2 px-page"
                >
                  <VersionPicker
                    presetName={presetName}
                    versions={versions}
                    current={currentVersion}
                    changes={changes.length}
                    onSelect={onVersion}
                    onSave={onSaveVersion}
                    onSaveAs={onSaveVersionAs}
                    onMakeDefault={onMakeDefault}
                    onDiscard={
                      onDiscard ??
                      (() => {
                        onRoute(saved);
                        if (savedSceneSettings)
                          setSceneModels(savedSceneSettings);
                      })
                    }
                  />
                  <Toggle
                    size="sm"
                    pressed={showScenes}
                    onPressedChange={setShowScenes}
                  >
                    <SquaresFour /> Scenes
                  </Toggle>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={reading || !scenes.length}
                    onClick={() => setSceneEditor(true)}
                  >
                    Edit scenes
                  </Button>
                  <Toggle
                    size="sm"
                    pressed={editing}
                    onPressedChange={setEditing}
                    disabled={reading}
                  >
                    <PencilSimple /> Edit
                  </Toggle>
                </div>
              )}
              {changes.length > 0 && !layout.barHasCompare && (
                <div
                  data-slot="panel-changes"
                  className="flex flex-wrap items-center gap-2 px-page"
                >
                  {scopeControl()}
                  <CompareToggle value={compare} onChange={setCompare} />
                </div>
              )}
              {scenePads}
              {stompControls}
              {editToolbar}
              {blockDock}
            </div>
          )}
        </ChainWorkspace>
        {overlays}
      </section>
    );
  }

  return (
    <section
      data-slot="rig-surface"
      aria-label="Rig"
      className={cn('grid grid-cols-[minmax(0,1fr)] gap-2', className)}
    >
      {heading}

      {scenePads}

      {stompControls}
      {routeView}

      {editToolbar}

      {blockDock}

      {overlays}
    </section>
  );
}
