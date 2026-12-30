// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { type ReactNode, useEffect, useRef, useState } from 'react';

import { Caption } from '@oxidal/design-system/components/text';
import { useChainCanvasControl } from '@oxidal/design-system/lib/chain-canvas-control';
import { focusMeterInset } from '@oxidal/design-system/lib/focus-layout';
import { notePoint } from '@oxidal/design-system/lib/note-space';
import { useSideLabels } from '@oxidal/design-system/lib/rig-preferences';
import { useVerticalRig } from '@oxidal/design-system/lib/use-media';
import { useRemembered } from '@oxidal/design-system/lib/use-remembered';
import { useNotice } from '@oxidal/design-system/notices';
import {
  ChainWorkspace,
  type ChainWorkspaceLayout,
} from '@oxidal/design-system/patterns/chain-workspace';
import { FocusCanvasMenu } from '@oxidal/design-system/patterns/focus-canvas-menu';
import { CanvasNoteList } from '@oxidal/design-system/widgets/canvas-note-list';
import { newNoteId } from '@oxidal/design-system/widgets/canvas-note-state';
import { ReadyPresets } from '@oxidal/design-system/widgets/ready-presets';
import { StreamStatus } from '@oxidal/design-system/widgets/stream-status';
import { CompareToggle } from '@oxidal/design-system/widgets/versions';

import { useEpaper } from '../../components/RouteTree.display';
import { useBankProgress } from '../../lib/bankLoadingFeed';
import { routeAfter } from '../../rigChain';
import { requestScreen } from '../../screenNavigation';
import { useDockParts } from '../dock/dockParts';
import { bankSlot, loadBankWaits } from './bankWords';
import { BlockControls } from './BlockControls';
import { useChainView } from './chainView';
import { FocusWorkspace } from './FocusWorkspace';
import { rigBusy, rigLocked } from './mixedRigViewModel';
import { RigChainSurface } from './RigChainSurface';
import { useRigChangeTools } from './RigChanges';
import { RigEdgeLanes } from './RigEdgeLanes';
import { RigFileDrop } from './RigFileDrop';
import { RigPreferencesButton } from './RigPreferences';
import { useBankOrder } from './useBankControllers';
import { useCanvasNotes } from './useCanvasNotes';
import { type FocusTab, useFocusView } from './useFocusView';
import type { RigViewProps } from './useMixedRigSession';

/** The chain always has room to show itself; it can grow from here. */
const CHAIN_MIN_HEIGHT = 260;
/** From this chain width the edge lanes show their figures beside the meters. */
const FIGURES_FROM = 1200;

/** The chain area's width, so the map keeps clear of the edge lanes. */
function useWidth() {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  // The window's width stands in until the first measurement, so the rig is
  // not fitted once with a narrow screen's margins.
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => {
      if (entry) setWidth(entry.contentRect.width);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, width] as const;
}

type RigWorkspaceProps = RigViewProps & {
  scenes: ReactNode;
  focus?: boolean;
  onClassic?: () => void;
  onEmptyPreset?: () => void;
  /** The panel under the bar: scenes, the selected block and the rest. */
  children: (
    layout: ChainWorkspaceLayout & { focusTab?: FocusTab },
  ) => ReactNode;
};

/**
 * The Rig's work area: the chain, the chain bar as the divider, and the
 * panel under it. The bar holds Map or Tree and the map's tools, + Add after
 * the selected block, the changes since saving with their list, Undo and the
 * Edited/Saved compare, Save, how the chain is being run, and Hide. Its grip
 * sets the chain's height, which this browser remembers, as it does Hide;
 * selecting a block brings a hidden panel back.
 * @see docs/interface.md
 */
export function RigWorkspace({
  rig,
  vm,
  children,
  scenes,
  focus = false,
  onClassic = () => {},
  onEmptyPreset,
}: RigWorkspaceProps) {
  const bank = useBankOrder(vm.state.control?.session);
  const canvas = useChainCanvasControl();
  const [classicView, setClassicView] = useChainView();
  const [focusView, setFocusView] = useState<'map' | 'tree'>('map');
  const epaper = useEpaper();
  const [height, setHeight] = useRemembered<number>(
    'oxidal.rig.chain-height',
    0,
  );
  const [collapsed, setCollapsed] = useRemembered(
    'oxidal.rig.panel-hidden',
    false,
  );
  const changes = useRigChangeTools({ rig, vm });
  // Tools docked at the bottom sit above the chain bar.
  const dock = useDockParts();
  // A phone has no edge lanes: its guitar and level stay in the panel.
  const phone = useVerticalRig();
  const active = !!focus;
  const f = useFocusView({ rig, vm }, phone);
  const view = active ? focusView : classicView;
  const setView = active ? setFocusView : setClassicView;
  const Layout = active ? FocusWorkspace : ChainWorkspace;
  const [measure, width] = useWidth();
  // Clear the side readings (“○ Not connected”, “TEMP 61 °C”) so Fit never
  // puts IN or OUT under them.
  const { percent: sideLabels } = useSideLabels();
  const insetSide = phone
    ? 0
    : width >= FIGURES_FROM
      ? focus
        ? focusMeterInset(sideLabels, width)
        : 196
      : 56;
  const { matching, copyOnEdit, edit, picker, openSave } = rig;
  const { selected, state, fullRoute, editable, sceneMixRouting, running } = vm;
  const waiting = rigBusy(vm, rig);
  const loading = useBankProgress(state);
  // The same revision the edge lanes place in the Gapless Bank.
  const playing = state.configured?.revision;
  // The Delete key removes a block; this offers it back for a few seconds.
  useNotice(
    'rig-removed',
    rig.removedNote
      ? {
          tone: 'info',
          text: `Removed ${rig.removedNote.label}`,
          action: { label: 'Undo', run: rig.undoRemoved },
        }
      : null,
  );

  // Selecting a block brings the hidden panel back with its settings.
  const selectedKey = vm.selectedLaneTile ?? selected?.id ?? null;
  const lastSelected = useRef(selectedKey);
  useEffect(() => {
    const before = lastSelected.current;
    lastSelected.current = selectedKey;
    if (!active && selectedKey && selectedKey !== before && collapsed)
      setCollapsed(false);
  }, [selectedKey, collapsed, setCollapsed, active]);

  const block = selected ? vm.describeNode(selected).block : null;

  // + Add opens the same chooser as the + in the gap after the selected block.
  const addAt = (() => {
    if (!selected || !fullRoute) return null;
    return routeAfter(fullRoute, selected.id);
  })();
  const canAdd =
    (editable || sceneMixRouting) &&
    !!fullRoute &&
    (running || vm.draft) &&
    !rigLocked(rig);

  const draftCount = vm.draftCount;
  const saveWaits =
    vm.disabled ||
    !matching ||
    !!edit ||
    !!picker ||
    !!state.save?.running ||
    draftCount > 0;
  const stream = state.configured?.stream?.input;
  // Notes sit on the Focus map beside the playing preset; Protect keeps
  // them read-only like the rest of the rig.
  const notes = useCanvasNotes(active ? state.configured?.revision : null);
  useNotice(
    'canvas-notes',
    notes.error ? { tone: 'error', text: notes.error } : null,
  );
  const editNotes = notes.notes && !vm.protected ? notes.change : undefined;
  const addNote = (point: { x: number; y: number }) => {
    const canvas = document
      .elementsFromPoint(point.x, point.y)
      .map((el) => el.closest('[data-slot="chain-canvas"]'))
      .find(Boolean);
    const at = canvas && notePoint(canvas, point.x, point.y);
    if (!at || !notes.notes || !editNotes) return;
    editNotes([
      ...notes.notes,
      { id: newNoteId(), text: '', tone: 'paper', x: at.x, y: at.y },
    ]);
  };

  const chain = (
    <RigFileDrop
      enabled={!!active && !f.pending}
      measure={measure}
      rig={rig}
      vm={vm}
    >
      <RigChainSurface
        changedBlocks={active ? changes.changedBlocks : undefined}
        focus={active ? f : undefined}
        rig={rig}
        vm={vm}
        view={view}
        onView={setView}
        control={canvas}
        insetSide={insetSide}
        notes={active ? (notes.notes ?? undefined) : undefined}
        onNotes={editNotes}
      />
      {/* The Tree has no room for notes on its canvas: list them to read. */}
      {active && view === 'tree' && notes.notes && (
        <div className="focus-notes pointer-events-none absolute inset-x-0 top-20 z-10 flex justify-center">
          <CanvasNoteList
            className="pointer-events-auto"
            notes={notes.notes}
            onShowMap={() => setView('map')}
          />
        </div>
      )}
      {!phone && (
        <RigEdgeLanes
          onScenes={active ? () => f.show('scenes') : undefined}
          className={active ? 'focus-edges' : undefined}
          figureBackdrop={active}
          rig={rig}
          vm={vm}
          bank={bank}
          figuresFrom={FIGURES_FROM}
        />
      )}
    </RigFileDrop>
  );

  return (
    <BlockControls rig={rig} vm={vm}>
      <Layout
        {...{
          focus: f,
          scenes,
          session: { rig, vm },
          onClassic,
          workspaceWidth: width,
        }}
        className="-mx-page"
        canvas={canvas}
        chainMin={CHAIN_MIN_HEIGHT}
        chainHeight={height}
        onChainHeight={setHeight}
        collapsed={collapsed}
        onCollapsedChange={setCollapsed}
        chain={
          active ? (
            <FocusCanvasMenu
              onEmptyPreset={waiting || f.pending ? undefined : onEmptyPreset}
              onFit={canvas.fit}
              onTidy={f.tidy}
              onAddNote={editNotes && view === 'map' ? addNote : undefined}
            >
              {chain}
            </FocusCanvasMenu>
          ) : (
            chain
          )
        }
        // Classic on e-paper keeps the list; the drawing has nothing to switch.
        aboveBar={dock?.bottom || undefined}
        chainView={epaper && !active ? undefined : view}
        onChainView={epaper && !active ? undefined : setView}
        selected={block ? { name: block.label, on: block.on } : null}
        // Add is always on the bar, as C2 draws it; it says why when it waits.
        onAdd={() => {
          if (canAdd && addAt) rig.setCanvasChoice({ kind: 'gap', at: addAt });
        }}
        addWaits={
          !running && !vm.draft
            ? 'Resume audio to add blocks'
            : (!editable && !sceneMixRouting) || !fullRoute
              ? 'This preset has no editable connection here'
              : rigLocked(rig)
                ? 'Finish the open change first'
                : !selected
                  ? 'Select a block to choose where to add'
                  : !addAt
                    ? 'This block has no editable connection'
                    : undefined
        }
        edits={
          matching
            ? {
                count: changes.count,
                showChanges: changes.showChanges,
                list: changes.list,
                compare: changes.compare,
                onCompare: changes.onCompare,
                compareDisabled: changes.compareDisabled,
                canSave:
                  (changes.count > 0 || vm.changed || !!copyOnEdit) &&
                  !saveWaits,
                saveTitle: draftCount
                  ? 'Save or discard your scene updates first'
                  : copyOnEdit
                    ? 'Save a copy to Mine'
                    : undefined,
                saving: !!state.save?.running,
                onSave: () => openSave(state),
              }
            : undefined
        }
        barLead={!active && <RigPreferencesButton />}
        barCentre={
          // A chain edit is saved and played as a revised preset: the bar says
          // so quietly instead of the chain going blank.
          rig.editing ? (
            <span
              role="status"
              className="truncate text-xs text-muted-foreground"
            >
              Applying the change…
            </span>
          ) : running && stream ? (
            <StreamStatus
              stream={stream}
              onAudioSettings={() =>
                requestScreen({ screen: 'settings', section: 'audio' })
              }
            />
          ) : undefined
        }
        barTrail={
          <ReadyPresets
            disabled={waiting}
            bank={bank}
            // The side reading says this where it has room.
            words={width < FIGURES_FROM ? bankSlot(vm, bank) : undefined}
            loading={loading}
            onRetry={() => void rig.command({ kind: 'restart' })}
            retryWaits={loadBankWaits({ rig, vm })}
            onOpenBank={() => requestScreen({ screen: 'gapless' })}
            onSwitch={(revision) => void rig.switchPrepared(revision)}
            presets={[
              {
                id: playing ?? 'playing',
                name: matching?.manifest.name ?? 'Current preset',
                state: 'playing',
              },
              // While a switch settles, the worker can still list the rig
              // that is now playing among its alternatives.
              ...(state.control?.prepared ?? [])
                .filter((p) => p.revision !== playing)
                .map((p) => ({
                  id: p.revision,
                  name: p.name,
                  state: p.rendering
                    ? ('processing' as const)
                    : ('sleeping' as const),
                  note: !p.error && p.modified ? 'Modified' : undefined,
                  unavailable: !!p.error,
                })),
            ]}
          />
        }
        panelClassName="px-page pb-3"
      >
        {(layout) => (
          <div className="grid min-w-0 content-start gap-3 pt-2">
            {changes.count > 0 && !layout.barHasCompare && (
              <div
                data-slot="panel-changes"
                className="flex flex-wrap items-center gap-2"
              >
                <CompareToggle
                  size="xs"
                  value={changes.compare}
                  onChange={changes.onCompare}
                  disabled={waiting}
                />
              </div>
            )}
            {changes.hearingSaved && (
              <Caption role="status" className="text-xs">
                You are hearing the saved sound. Edited brings your changes
                back.
              </Caption>
            )}
            {!active && scenes}
            {children(
              active ? { ...layout, focusTab: f.tab ?? 'block' } : layout,
            )}
          </div>
        )}
      </Layout>
    </BlockControls>
  );
}
