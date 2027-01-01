// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useRef, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
} from '@oxidal/design-system/components/dialog';
import { Slider } from '@oxidal/design-system/components/slider';
import { Switch } from '@oxidal/design-system/components/switch';
import { glyphFor } from '@oxidal/design-system/lib/block-glyphs';
import { cn } from '@oxidal/design-system/lib/cn';
import { effectSummary } from '@oxidal/design-system/lib/effect-summary';
import { controlLabel as pluginLabel } from '@oxidal/design-system/lib/plugin';
import { pluginStep, pluginValue } from '@oxidal/design-system/lib/plugin';
import { useAllControls } from '@oxidal/design-system/lib/use-all-controls';
import { DockableSheet } from '@oxidal/design-system/patterns/tool-dock';
import {
  type BlockControl,
  BlockFullEditor,
} from '@oxidal/design-system/widgets/block-editor';
import { BlockPower } from '@oxidal/design-system/widgets/block-panel-groups';
import { SourceCard } from '@oxidal/design-system/widgets/block-source';
import { IrStereo } from '@oxidal/design-system/widgets/ir-facts';
import {
  BlockPanelControl,
  blockPanelVisualClass,
  SelectedBlockPanel as BlockPanel,
} from '@oxidal/design-system/widgets/selected-block-panel';
import { VisualControl } from '@oxidal/design-system/widgets/visual-control';

import { controlLabel } from '../../lv2Control';
import { useTempo } from '../../resourceContext';
import { type IdStep, routeAfter } from '../../rigChain';
import { usePluginSource } from '../../usePluginSource';
import { useToneSource } from '../../useToneSource';
import { BlockEq } from './BlockEq';
import { BlockPresetSettings } from './BlockPresetSettings';
import { FocusCapture } from './FocusCapture';
import { FocusEffect } from './FocusEffect';
import { FocusRouting } from './FocusRouting';
import { KnobScope } from './KnobScope';
import { LiveLv2Panel } from './LiveLv2Panel';
import { key, rigBusy } from './mixedRigViewModel';
import { NativeLoad } from './NativeLoad';
import { sceneFollowTarget } from './sceneFollow';
import { SelectedBlockPanel as RoutingPanel } from './SelectedBlockPanel';
import { SelectedModelControls } from './SelectedModelControls';
import { useBlockControls } from './useBlockControls';
import { selectedEffect } from './useLv2Controls';
import type { RigViewProps } from './useMixedRigSession';

/** The capture engine's tone controls, as the amp drawing names its points. */
const TONE_POINTS: Record<string, string> = {
  toneBass: 'bass',
  toneMid: 'mid',
  toneTreble: 'treble',
};

/** Where a block sits, as the Rig surface says it: "Main line · 3 of 6" or "Path 2 · 1 of 2". */
function whereIn(route: IdStep[], id: string, path?: number): string | null {
  const blocks = route.filter((s) => typeof s === 'string');
  for (const step of route) {
    if (typeof step === 'string') {
      if (step === id)
        return `${path === undefined ? 'Main line' : `Path ${path + 1}`} · ${blocks.indexOf(step) + 1} of ${blocks.length}`;
    } else
      for (const [i, branch] of step.branches.entries()) {
        const found = whereIn(branch, id, i);
        if (found) return found;
      }
  }
  return null;
}

/**
 * The selected block as the Storybook Rig surface draws it: who it is on the
 * left (position, picture, maker, on/off, change, all controls), its drawing
 * in the middle and its main values on the right, with no scrolling. The
 * full control list and the routing buttons open from the same box.
 * @see docs/interface.md
 */
export function BlockBox({
  rig,
  vm,
  focus,
  fixed = false,
  onEditScenes,
}: RigViewProps & {
  focus?: boolean;
  fixed?: boolean;
  onEditScenes?: () => void;
}) {
  const { command, selectLaneTile, setPicker } = rig;
  const {
    eqBlock,
    nodes,
    running,
    selected,
    selectedSpot,
    selectedToneId,
    selectedView,
    state,
    visibleControls,
  } = vm;
  const addAfter =
    selected && (vm.editable || vm.sceneMixRouting)
      ? routeAfter(vm.fullRoute, selected.id)
      : null;
  const [all, setAll] = useState(false);
  const allControls = useAllControls();
  // Which block's routing is open, so choosing another block shows its knobs.
  const [routingFor, setRoutingFor] = useState<string | null>(null);
  const routing = !!selected && routingFor === selected.id;
  const setRouting = (open: boolean) =>
    setRoutingFor(open ? (selected?.id ?? null) : null);
  const [minimised, setMinimised] = useState(false);
  const tone = useToneSource(selectedToneId ?? null);
  const { plugins, shown, writeControl, controlsBusy } = useBlockControls();
  const tempo = useTempo();
  const lv2 = selectedEffect(plugins, vm, tempo);
  // An effect credits its maker, website and pack (Guitarix and its site,
  // the package and version), as a TONE3000 block credits its creator.
  const pluginSource = usePluginSource(
    selected?.kind === 'lv2' ? lv2.plugin : null,
  );
  const followedScene = useRef<string | null | undefined>(state.control?.scene);
  useEffect(() => {
    const scene = state.control?.scene;
    const previous = followedScene.current;
    followedScene.current = scene;
    if (fixed || !scene || scene === previous || !selected) return;

    // A scene-based parallel preset owns a different block instance on each
    // path. Keep the editor on the sounding path when the player changes
    // scenes; otherwise it continues to show the now-silent path's values and
    // looks as if scene recall did nothing.
    const next = sceneFollowTarget(
      [...vm.sceneLanes, ...vm.effectLanes],
      vm.selectedLaneTile,
    );
    if (next && next !== vm.selectedLaneTile) selectLaneTile(next);
  }, [
    fixed,
    selectLaneTile,
    selected,
    state.control?.scene,
    vm.effectLanes,
    vm.sceneLanes,
    vm.selectedLaneTile,
  ]);
  if (!selected || !selectedView) return null;
  // A rig that is not playing has no live controls, but its chain stays
  // editable: the block's edit buttons are all the panel offers.
  if (!running)
    return !vm.draft ? null : focus ? (
      <FocusRouting rig={rig} vm={vm} />
    ) : (
      <RoutingPanel rig={rig} vm={vm} onRemoved={() => undefined} />
    );
  const busy = rigBusy(vm, rig);
  const bypass = selectedView.branch ? undefined : selectedView.bypass;
  const on = selectedView.branch
    ? selectedView.branch.enabled
    : bypass?.value !== 1;
  const label = selectedView.label;
  const rawKind =
    selected.kind === 'tone3000' ? 'amp' : selectedView.block.kind;
  const kind = rawKind === 'other' ? 'lv2' : rawKind;

  // Neighbours along the drawn chain, blocks only.
  const blocks = nodes.filter((n) => n.kind === 'lv2' || n.kind === 'tone3000');
  const at = blocks.findIndex((n) => n.id === selected.id);
  const go = (to: number) => {
    const next = blocks[to];
    if (next && !busy) selectLaneTile(`${next.id}`);
  };
  const where =
    (vm.canvasRoute && whereIn(vm.canvasRoute, selected.id)) ??
    (selectedSpot
      ? `${selectedSpot.owners.length ? 'Path' : 'Main line'} · ${selectedSpot.index + 1} of ${selectedSpot.length}`
      : '');

  // An effect shows its own main controls with the plugin's names and units;
  // everything else shows its first four ordinary controls.
  const effect = selected.kind === 'lv2' && lv2.main.length > 0;
  // A capture's controls are named as the engine names them (bass, mid,
  // treble), so the amp drawing can find its tone points.
  const idOf = (c: (typeof vm.controls)[number]) =>
    // Per-block settings keep their full key so two blocks never collide.
    c.target.kind === 'native' && !c.target.parameter.startsWith('block:')
      ? (TONE_POINTS[c.target.parameter] ?? c.target.parameter)
      : key(c);
  const ordinary = visibleControls.filter((c) => !c.toggle);
  const plain = ordinary.slice(0, 4);
  const asTile = (c: (typeof vm.controls)[number]): BlockControl => ({
    id: idOf(c),
    label: controlLabel(c.label),
    value: shown(c),
    min: c.minimum,
    max: c.maximum,
    step: c.integer ? 1 : (c.maximum - c.minimum) / 1000,
    main: true,
  });
  // A worker can report a unit before the plugin catalog arrives.
  const unitFor = (id: string, unit?: string) => {
    if (!focus || unit) return unit;
    const c = lv2.live.get(id);
    const parts = c?.display.match(/^([-+]?\d+(?:\.\d+)?)\s*([^\d\s]+)$/);
    return parts && Number(parts[1]) === c?.value ? parts[2] : undefined;
  };
  const tiles: BlockControl[] = effect
    ? lv2.main.map((c) => {
        const live = lv2.live.get(c.symbol);
        return {
          id: c.symbol,
          label: pluginLabel(c),
          value: live ? pluginValue(c, shown(live)) : c.value,
          min: c.min,
          max: c.max,
          step: pluginStep(c),
          unit: unitFor(c.symbol, c.unit),
          percent: c.percent,
          offAt: c.offAt,
          main: true,
        };
      })
    : plain.map(asTile);
  // The drawing sees every ordinary control, not only the four tiles.
  const drawn = effect
    ? lv2.layout
      ? lv2.controls
          .filter((control) => control.kind === 'range')
          .map((control) => {
            const live = lv2.live.get(control.symbol);
            return {
              id: control.symbol,
              label: pluginLabel(control),
              value: live ? pluginValue(control, shown(live)) : control.value,
              min: control.min,
              max: control.max,
              step: pluginStep(control),
              unit: unitFor(control.symbol, control.unit),
            };
          })
      : tiles
    : visibleControls
        .filter((c) => !c.toggle && c.target.kind === 'native')
        .map(asTile);
  const targetOf = (id: string) =>
    effect
      ? lv2.live.get(id)
      : (visibleControls.find((c) => idOf(c) === id || key(c) === id) ??
        vm.controls.find((c) => idOf(c) === id || key(c) === id));
  const setValue = (id: string, value: number) => {
    const control = effect && lv2.controls.find((c) => c.symbol === id);
    writeControl(targetOf(id), control ? pluginValue(control, value) : value);
  };
  const toggle = (next: boolean) => {
    if (!state.control || busy) return;
    if (selectedView.branch)
      void command({
        kind: 'branch',
        command: {
          session: state.control.session,
          expected_revision: state.control.revision,
          branch: selectedView.branch.id,
          enabled: next,
        },
      });
    else if (bypass)
      void command({
        kind: 'control',
        command: {
          session: state.control.session,
          expected_revision: state.control.revision,
          target: bypass.target,
          value: next ? 0 : 1,
        },
      });
  };
  const sectionOf = (label: string) =>
    /gain|level|mix|volume|output|input|normali|boost/i.test(label)
      ? 'Levels'
      : /bass|mid|treble|presence|tone|eq/i.test(label)
        ? 'EQ'
        : 'Settings';
  const fullControls: BlockControl[] = visibleControls.map((c) => ({
    id: key(c),
    label: controlLabel(c.label),
    value: shown(c),
    display: shown(c) === c.value ? c.display : undefined,
    min: c.minimum,
    max: c.maximum,
    step: c.integer ? 1 : (c.maximum - c.minimum) / 1000,
    toggle: c.toggle,
    group: sectionOf(c.label),
  }));
  const change =
    selected.kind === 'tone3000' && eqBlock
      ? () =>
          setPicker({
            opening: state,
            node: selected.id,
            target: eqBlock.block_id,
            name: 'Selected model',
            insert: false,
          })
      : undefined;
  const source = selected.kind === 'lv2' ? pluginSource : tone.source;
  const caption =
    selected.kind === 'tone3000'
      ? (source?.kind === 'tone3000'
          ? [source.gear, source.format].filter(Boolean).join(' · ')
          : '') || 'TONE3000'
      : (lv2.category ?? 'Effect');

  const hasEq = running && !!state.control && !!eqBlock;
  const capture = vm.selectedCapture;
  const irStereo = capture?.ir_image && state.control && (
    <IrStereo
      image={capture.ir_image}
      disabled={busy}
      onChange={(enabled) => {
        if (!state.control) return;
        void command({
          kind: 'authoring',
          command: {
            session: state.control.session,
            expected_revision: state.control.revision,
            node: selected.id,
            action: {
              kind: 'edit',
              edit: { kind: 'ir_stereo', block_id: capture.id, enabled },
            },
          },
        });
      }}
    />
  );

  // Every control of the block: in the card on a laptop, in a sheet on a
  // narrower screen.
  const captureEditor = focus && selected.kind === 'tone3000' && eqBlock;
  // Focus has one panel for every block. A switch or a list among an effect's
  // main controls stays in All controls; only knobs show here.
  const knobs =
    selected.kind === 'lv2' && lv2.controls.length > 0
      ? tiles.filter(({ id }) =>
          lv2.main.some((c) => c.symbol === id && c.kind === 'range'),
        )
      : tiles;
  // Its knobs, units and picture come from the plugin list. Until that
  // arrives their places are held, so the panel does not change shape.
  const reading = !!focus && selected.kind === 'lv2' && !plugins;
  const power = (bypass || selectedView.branch) && (
    <BlockPower on={on}>
      <Switch
        aria-label={label + ' on'}
        title={
          vm.protected
            ? 'Protect is on: turn it off to switch blocks'
            : undefined
        }
        checked={on}
        disabled={busy || vm.protected}
        onCheckedChange={toggle}
      />
    </BlockPower>
  );
  const scope = (
    <KnobScope
      rig={rig}
      vm={vm}
      knobs={(effect
        ? knobs.flatMap(({ id }) => lv2.live.get(id) ?? [])
        : visibleControls.filter(
            // The panel's own switch covers whether the block is on.
            (c) =>
              c.target.kind !== 'native' ||
              !c.target.parameter.endsWith(':enabled'),
          )
      ).map((c) => ({ label: controlLabel(c.label), own: !!c.per_scene }))}
      capture={selected.kind === 'tone3000'}
      onEditScenes={onEditScenes}
    />
  );
  const everything = (
    <>
      {/* LV2 has one authoritative editor. The old generic editor repeated
          every plugin control above PluginPanel and could show a different
          pending value. Native blocks keep their tone controls here and their EQ in the main panel. */}
      {selected.kind === 'lv2' ? (
        <LiveLv2Panel
          rig={rig}
          vm={vm}
          onRange={writeControl}
          shown={shown}
          hideVisual={allControls.inPlace && !focus}
        />
      ) : (
        <>
          <BlockFullEditor
            block={{
              id: selected.id,
              label,
              kind,
              on,
              controls: fullControls,
            }}
            onControl={setValue}
            renderSlider={(c) => (
              <Slider
                label={c.label}
                aria-valuetext={c.display}
                value={[c.value]}
                min={c.min}
                max={c.max}
                step={c.step}
                readout={c.display ?? Number(c.value.toFixed(3))}
                disabled={controlsBusy}
                onValueChange={([next]) => {
                  if (next !== undefined) setValue(c.id, next);
                }}
              />
            )}
            disabled={controlsBusy}
            // In place, the panel already draws the block beside its values.
            visual={hasEq || allControls.inPlace ? null : undefined}
          />
          <NativeLoad load={vm.nativeLoad} />
          <SelectedModelControls rig={rig} vm={vm} inPanel />
          <BlockPresetSettings rig={rig} vm={vm} />
        </>
      )}
    </>
  );
  return (
    <>
      {focus && routing ? (
        <FocusRouting rig={rig} vm={vm} onDone={() => setRouting(false)} />
      ) : captureEditor ? (
        <FocusCapture
          key={JSON.stringify([selected.id, captureEditor.block_id])}
          rig={rig}
          vm={vm}
          label={label}
          source={tone.source}
          glyph={
            vm
              .nativeTiles(selected)
              .find((tile) => tile.id === vm.selectedLaneTile)?.drawing
          }
          controls={fullControls}
          disabled={controlsBusy}
          busy={busy}
          onChange={setValue}
          onAll={() => setAll(true)}
          onRouting={() => setRouting(true)}
          onReplace={change}
          power={power}
          scope={scope}
          visual={<BlockEq rig={rig} vm={vm} />}
          irStereo={irStereo}
        />
      ) : focus ? (
        <FocusEffect
          key={selected.id}
          label={label}
          role={lv2.layout?.role}
          controls={knobs}
          saved={Object.fromEntries(
            [...lv2.live].flatMap(([id, c]) =>
              c.saved == null ? [] : [[id, c.saved]],
            ),
          )}
          on={on}
          disabled={controlsBusy}
          loading={reading}
          onChange={setValue}
          onAll={() => setAll(true)}
          onRouting={() => setRouting(true)}
          category={selected.kind === 'lv2' ? lv2.category : caption}
          format={selected.kind === 'lv2' ? 'LV2' : ''}
          summary={lv2.plugin ? effectSummary(lv2.plugin) : undefined}
          glyph={glyphFor(selectedView.block.kind, label)}
          source={source}
          power={power}
          scope={scope}
        />
      ) : (
        <>
          {scope}
          <BlockPanel
            className="rounded-xl border border-border bg-card [.rig-sheet_&]:rounded-none [.rig-sheet_&]:border-0 [.rig-sheet_&]:bg-transparent"
            title={label}
            caption={caption}
            position={where}
            source={source}
            glyph={glyphFor(selectedView.block.kind, label)}
            on={on}
            onPrevious={at > 0 ? () => go(at - 1) : undefined}
            onNext={
              at >= 0 && at < blocks.length - 1 ? () => go(at + 1) : undefined
            }
            onMinimise={() => setMinimised(true)}
            minimised={minimised}
            onExpand={() => setMinimised(false)}
            preview={tiles
              .map(
                (c) =>
                  // Device values arrive as 32-bit floats (0.3440000116825104):
                  // show at most two decimals, as the tiles do.
                  `${c.label} ${typeof c.value === 'number' ? Number(c.value.toFixed(2)) : c.value}${c.unit ? ` ${c.unit}` : ''}`,
              )
              .join(' · ')}
            renderSwitch={(id) => (
              // A disabled switch shows no tooltip, so its wrapper says why.
              <span
                title={
                  vm.protected
                    ? 'Protect is on: turn it off to switch blocks'
                    : !(bypass || selectedView.branch)
                      ? 'The device reports no on and off control for this block.'
                      : undefined
                }
              >
                <Switch
                  id={id}
                  aria-label={`${label} on`}
                  checked={on}
                  disabled={
                    busy || vm.protected || !(bypass || selectedView.branch)
                  }
                  onCheckedChange={toggle}
                />
              </span>
            )}
            onChange={change}
            changeDisabled={busy}
            onAllControls={() =>
              allControls.inPlace ? allControls.toggle() : setAll(true)
            }
            allControls={allControls.open ? everything : undefined}
            controlCount={visibleControls.length}
            actions={
              <Button
                size="sm"
                variant="outline"
                aria-label="Routing…"
                title="Routing: split, add a path, move or remove"
                onClick={() => setRouting(true)}
              >
                ⋯
              </Button>
            }
            visualEditor={
              hasEq ? (
                <div className="grid min-w-0 gap-2">
                  <BlockEq rig={rig} vm={vm} />
                  {irStereo}
                </div>
              ) : undefined
            }
            visual={
              !hasEq && (tiles.length || irStereo) ? (
                <div className="flex h-full min-h-0 flex-col gap-2">
                  {tiles.length > 0 && (
                    <VisualControl
                      kind={kind}
                      role={lv2.layout?.role}
                      controls={drawn}
                      onControl={setValue}
                      disabled={controlsBusy}
                      className={cn(
                        blockPanelVisualClass,
                        'min-h-0 flex-1',
                        !on && 'text-muted-foreground',
                      )}
                    />
                  )}
                  {irStereo}
                </div>
              ) : undefined
            }
            controls={tiles.map((c) => (
              <BlockPanelControl
                key={c.id}
                caption={c.label}
                field={{
                  label: `${label} ${c.label}`,
                  value: c.value,
                  min: c.min,
                  max: c.max,
                  step: c.step ?? 0.5,
                  fine: (c.step ?? 0.5) / 5,
                  unit: c.unit,
                  digits: c.step && c.step >= 1 ? 0 : 1,
                  disabled: controlsBusy,
                  onChange: (value) => setValue(c.id, value),
                }}
              />
            ))}
          />
        </>
      )}
      <DockableSheet
        id="all-controls"
        title={label}
        description={`${caption} · every control`}
        open={all && (!!focus || !allControls.inPlace)}
        onOpenChange={setAll}
        footer={
          <Button variant="outline" onClick={() => setAll(false)}>
            Done
          </Button>
        }
      >
        {source && (
          <div className="shrink-0">
            <SourceCard source={source} />
          </div>
        )}
        {everything}
      </DockableSheet>
      {!focus && routing && (
        <Dialog open onOpenChange={setRouting}>
          <DialogContent size="lg" aria-describedby={undefined}>
            <DialogHeader title={`${label}: routing`} />
            <DialogBody>
              {addAfter && (
                <Button
                  variant="outline"
                  disabled={!running || busy}
                  onClick={() => {
                    setRouting(false);
                    rig.setCanvasChoice({ kind: 'gap', at: addAfter });
                  }}
                >
                  Add after {label}
                </Button>
              )}
              <RoutingPanel
                rig={rig}
                vm={vm}
                onRemoved={() => setRouting(false)}
              />
            </DialogBody>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
