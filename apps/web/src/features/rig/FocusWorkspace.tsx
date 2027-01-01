// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  CaretDown,
  CaretUp,
  ListDashes,
  Plus,
  PushPin,
  SlidersHorizontal,
} from '@phosphor-icons/react';
import { type ComponentProps, type ReactNode, useRef } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@oxidal/design-system/components/popover';
import { bankAlert } from '@oxidal/design-system/lib/bank-progress';
import { focusDensity } from '@oxidal/design-system/lib/focus-layout';
import { useUprightPhone } from '@oxidal/design-system/lib/use-media';
import type { ChainWorkspace } from '@oxidal/design-system/patterns/chain-workspace';
import {
  FocusConnection,
  FocusLoading,
} from '@oxidal/design-system/patterns/focus-loading';
import { NowPlayingCard } from '@oxidal/design-system/patterns/now-playing-card';
import { PresetActions } from '@oxidal/design-system/patterns/rig-edit-history';
import { FocusHint } from '@oxidal/design-system/widgets/focus-zoom';
import { CompareToggle } from '@oxidal/design-system/widgets/versions';

import './focus.css';
import { useBankProgress } from '../../lib/bankLoadingFeed';
import { BlockBox } from './BlockBox';
import { FocusCanvasTools, PhoneMeters } from './FocusCanvasTools';
import { FocusPanel } from './FocusPanel';
import { FocusTools } from './FocusTools';
import { rigBusy, rigLocked } from './mixedRigViewModel';
import { SplitControls } from './RigChainSurface';
import { usePhoneNotice } from './useAutoScene';
import type { FocusView, Placement } from './useFocusView';
import type { RigViewProps } from './useMixedRigSession';

type FrameProps = ComponentProps<typeof ChainWorkspace> & {
  scenes: ReactNode;
  focus: FocusView;
  workspaceWidth: number;
  session: RigViewProps;
  onClassic: () => void;
};

// The worker and the selected block belong to MixedRig. Only the placement
// and visibility of the inspector belong to this view. See docs/interface.md.
export function FocusWorkspace({
  focus: f,
  scenes,
  workspaceWidth,
  session: { rig, vm },
  canvas,
  chain,
  children,
  chainView,
  onChainView,
  barTrail,
  barCentre,
  edits,
  aboveBar,
  onAdd,
  addWaits,
  selected,
  onClassic,
}: FrameProps) {
  const stage = useRef<HTMLDivElement>(null);
  const narrow = workspaceWidth < 900;
  const wide = workspaceWidth >= 1320;
  const scenePin = { id: 'scenes', name: 'Scenes' } as const;
  const pins = f.scenesPinned ? [scenePin, ...f.pins] : f.pins;
  const editingScenes = f.tab === 'scenes';
  const pin =
    editingScenes && f.scenesPinned
      ? scenePin
      : f.tab === 'block'
        ? f.activePin
        : undefined;
  const position = f.placements[pin?.id ?? 'current'] ?? 'bottom';
  const sceneKey = f.scenesPinned ? 'scenes' : 'current';
  const locked = !!f.pending || rigLocked(rig);
  const place = (id: string, next: Placement) => {
    if (next === 'right')
      for (const [key, value] of Object.entries(f.placements))
        if (value === 'right' && key !== id) f.placeAt(key, 'bottom');
    f.placeAt(id, next);
  };
  const waiting = rigBusy(vm, rig);
  const loading =
    !rig.documentError &&
    (vm.performSwitching || (!!f.pending && vm.running && !rig.matching));
  // While a preset loads, the card over the map gives the bank's progress.
  const news = !!bankAlert(useBankProgress(vm.state));
  const bankNews = news && !vm.performSwitching;
  const notice = usePhoneNotice(vm.state);
  const bankReading = news && vm.performSwitching ? null : barTrail;
  const historyBlocked = waiting || !rig.connected || !!vm.draftCount;
  const map = chainView === 'map';
  const label =
    f.tab === 'block'
      ? (f.label ?? selected?.name ?? 'Block')
      : f.tab === 'input'
        ? 'Input'
        : 'Output';
  const showScene = vm.soundingScene?.name ?? 'Scenes';
  const open = f.tab !== null;
  const changes = edits?.showChanges && (
    <>
      <CompareToggle
        size="xs"
        value={edits.compare}
        onChange={edits.onCompare}
        disabled={edits.compareDisabled}
      />
      {edits.list}
    </>
  );
  // Parameter changes have individual reverts, separate from rig history.
  const individual =
    open && changes && !rig.canUndo && !rig.canRedo && edits.count > 0;
  const upright = useUprightPhone();
  const sceneButton = (
    <Button
      variant="ghost"
      aria-label={vm.soundingScene ? 'Scenes · ' + showScene : 'Scenes'}
      className="focus-scene"
      aria-expanded={f.tab === 'scenes'}
      onClick={() =>
        f.show(f.tab === 'scenes' ? (selected ? 'block' : null) : 'scenes')
      }
    >
      <span className="truncate">
        {vm.soundingScene && !upright ? <>Scenes · {showScene}</> : showScene}
      </span>
      <CaretDown />
    </Button>
  );
  const actions = (
    <PresetActions
      compact={!open}
      showHistory={!individual}
      undo={
        !historyBlocked && rig.canUndo
          ? () => void rig.stepHistory(-1)
          : undefined
      }
      redo={
        !historyBlocked && rig.canRedo
          ? () => void rig.stepHistory(1)
          : undefined
      }
      save={
        edits && {
          label: 'Save preset',
          title: vm.protected
            ? 'Protect is on: turn it off to save'
            : edits.saveTitle,
          onClick:
            edits.canSave && !edits.saving && !vm.protected
              ? edits.onSave
              : undefined,
        }
      }
    >
      {open && sceneButton}
      {open && changes && (
        <Popover>
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="xs"
              aria-label={
                (individual ? 'Review & undo' : 'Preset changes') +
                (edits.count > 0
                  ? ` · ${edits.count} ${edits.count === 1 ? 'change' : 'changes'}`
                  : '')
              }
              title="Compare or undo individual changes"
            >
              {individual ? 'Review & undo' : <ListDashes />}
              {edits.count > 0 && (
                <span className="font-mono text-muted-foreground tabular-nums">
                  {edits.count}
                </span>
              )}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="grid max-h-[70dvh] w-[min(22rem,92vw)] gap-3 overflow-auto">
            {changes}
          </PopoverContent>
        </Popover>
      )}
    </PresetActions>
  );
  const sidePins = pins.filter(
    (p) => p.id !== pin?.id && !f.folded.includes(p.id),
  );
  const grouped =
    narrow || f.grouped || sidePins.length + Number(open) > (wide ? 3 : 2);
  const otherPins = grouped || f.pending ? [] : sidePins;
  const count = otherPins.length + Number(open);
  // Selecting a pinned block must not shuffle the editors. Reserve the
  // last column for the single panel docked on the right.
  const order = [
    ...otherPins.map((item) => item.id),
    ...(open ? [pin?.id ?? 'current'] : []),
  ];
  const rank = (id: string) => {
    if (f.placements[id] === 'right') return pins.length + 1;
    return id === 'current'
      ? pins.length
      : pins.findIndex((item) => item.id === id);
  };
  order.sort((a, b) => rank(a) - rank(b));
  // The open panel's own pin needs no tab: a tab leads to another panel.
  const tabs = pins.some((item) => item.id !== pin?.id) && (
    <div className="focus-pin-tabs" role="group" aria-label="Pinned controls">
      {pins.map((item, i) => (
        <Button
          variant="ghost"
          key={item.id}
          disabled={locked}
          aria-pressed={pin?.id === item.id}
          aria-label={'Show pinned ' + item.name}
          onClick={() =>
            item.id === 'scenes' ? f.show('scenes') : f.select(item.id)
          }
        >
          <PushPin weight="fill" />
          {i + 1}
          <span className="truncate">{item.name}</span>
        </Button>
      ))}
    </div>
  );
  const foldCurrent = () => {
    if (pin) f.fold([...f.folded, pin.id]);
    f.show(null);
  };
  const toggle = () => {
    if (open) return foldCurrent();
    if (f.activePin) return f.select(f.activePin.id);
    f.show(selected ? 'block' : 'scenes');
  };
  return (
    <section
      ref={stage}
      aria-label="Focus rig"
      className="focus-rig"
      {...focusDensity(canvas.zoom)}
      data-open={open}
      onKeyDown={(e) => {
        if (
          e.key === 'Escape' &&
          !e.defaultPrevented &&
          open &&
          stage.current?.contains(e.target as Node) &&
          !(e.target as HTMLElement).closest(
            'input,textarea,[role=slider],[role=dialog],[role=menu]',
          )
        ) {
          e.preventDefault();
          foldCurrent();
          stage.current
            ?.querySelector<HTMLButtonElement>('[data-focus-toggle]')
            ?.focus();
        }
      }}
    >
      <div className="focus-stage">{chain}</div>
      {upright ? (
        <div className="focus-top" data-card={open ? 'preset' : 'full'}>
          <NowPlayingCard folded={open}>
            {sceneButton}
            {actions}
          </NowPlayingCard>
        </div>
      ) : (
        !open && (
          <div className="focus-top" data-folded>
            <div className="focus-strip">
              {sceneButton}
              {actions}
            </div>
          </div>
        )
      )}
      {f.phone && (
        <PhoneMeters show={f.show} notice={bankNews ? undefined : notice} />
      )}
      {/* A phone's toolbar has no room for the words. */}
      {f.phone && bankNews && (
        <div className="focus-bank-news">{bankReading}</div>
      )}
      {!vm.performSwitching &&
      !(rig.performing && vm.running) &&
      (!rig.connected || rig.readOffline) ? (
        <FocusConnection />
      ) : (
        f.pending &&
        !vm.performSwitching &&
        !rig.readError && (
          <FocusLoading
            label={f.pending}
            detail={
              vm.running &&
              !rig.matching &&
              !rig.awaitingControl &&
              rig.connected &&
              !rig.readError &&
              !rig.documentError &&
              !rig.switching
                ? 'Audio running'
                : undefined
            }
          />
        )
      )}
      <FocusPanel
        label="Scenes"
        active={editingScenes}
        actions={editingScenes ? actions : null}
        open={editingScenes || otherPins.some((p) => p.id === 'scenes')}
        phone={f.phone}
        locked={locked}
        pinned={f.scenesPinned}
        placement={f.placements[sceneKey] ?? 'bottom'}
        place={(p) => place(sceneKey, p)}
        index={order.indexOf(sceneKey)}
        count={count}
        onPin={f.toggleScenesPin}
        loading={loading}
        pinHint="Pin Scenes: open them with every preset"
        onClose={() => {
          if (f.scenesPinned) f.unpin('scenes');
          if (editingScenes) f.show(null);
        }}
        onFold={() =>
          editingScenes ? foldCurrent() : f.fold([...f.folded, 'scenes'])
        }
        tabs={grouped && editingScenes ? tabs : null}
      >
        <div className="rig-dock grid min-w-0 content-start gap-3 pt-2">
          {scenes}
        </div>
      </FocusPanel>
      {otherPins.map((pin) => {
        if (!('node' in pin)) return null;
        const pinnedView = rig.viewForBlock(pin.node, pin.block);
        if (!pinnedView) return null;
        return (
          <FocusPanel
            key={pin.id}
            label={pin.name}
            open
            pinned
            phone={false}
            locked={locked}
            placement={f.placements[pin.id] ?? 'bottom'}
            place={(p) => place(pin.id, p)}
            index={order.indexOf(pin.id)}
            count={count}
            onPin={() => f.unpin(pin.id)}
            onLocate={() => {
              f.select(pin.id);
              requestAnimationFrame(canvas.centre);
            }}
            onClose={() => f.unpin(pin.id)}
            onFold={() => f.fold([...f.folded, pin.id])}
          >
            <div className="grid min-w-0 content-start gap-3 pt-2">
              <BlockBox rig={rig} vm={pinnedView} focus fixed />
            </div>
          </FocusPanel>
        );
      })}
      <FocusPanel
        label={label}
        active
        actions={open && !editingScenes ? actions : null}
        open={open && !editingScenes}
        phone={f.phone}
        locked={locked}
        pinned={!!pin}
        placement={position}
        place={(p) => place(pin?.id ?? 'current', p)}
        index={order.indexOf(pin?.id ?? 'current')}
        count={count}
        onPin={f.tab === 'block' && f.canPin ? f.togglePin : undefined}
        onLocate={f.tab === 'block' ? canvas.centre : undefined}
        onClose={() => {
          if (pin) f.unpin(pin.id);
          if (f.tab === 'block') rig.clearSelection();
          f.show(null);
        }}
        onFold={foldCurrent}
        tabs={grouped && open && !editingScenes ? tabs : null}
        loading={loading}
      >
        {typeof children === 'function'
          ? children({ phone: f.phone, barHasCompare: true })
          : children}
      </FocusPanel>
      {(!open || !grouped) &&
        pins.some((p) => grouped || f.folded.includes(p.id)) && (
          <div className="focus-restore">{tabs}</div>
        )}
      <div className="focus-bottom">
        <FocusHint />
        <div className="focus-strip">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Add after selected block"
            title={addWaits}
            disabled={!!addWaits}
            onClick={onAdd}
          >
            <Plus />
          </Button>
          <Button
            variant="ghost"
            data-focus-toggle=""
            aria-label={open ? 'Fold' : 'Controls'}
            onClick={toggle}
            aria-expanded={open}
          >
            {open ? <CaretDown /> : <CaretUp />}
            <span>{open ? 'Fold' : 'Controls'}</span>
          </Button>
          <FocusTools
            rig={rig}
            host={rig.matching?.manifest.oxidal}
            controls={vm.state.control?.controls}
          />
          {/* A bank that loads or did not load is news: keep it in sight. */}
          {(!narrow || (bankNews && !f.phone)) && bankReading}
        </div>
        <FocusCanvasTools
          onScenes={open ? () => f.show('scenes') : undefined}
          phone={f.phone}
          map={map}
          tidy={f.tidy}
          canvas={canvas}
          options={
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Rig options"
                  title="Rig options"
                >
                  <SlidersHorizontal />
                </Button>
              </PopoverTrigger>
              <PopoverContent
                className="grid max-h-[70dvh] w-[min(22rem,92vw)] grid-cols-1 gap-3 overflow-auto [&_[aria-label=Splits]>button]:h-auto [&_[aria-label=Splits]>button]:w-full [&_[aria-label=Splits]>button]:whitespace-normal"
                align="end"
              >
                <Button
                  variant="outline"
                  onClick={onClassic}
                  disabled={waiting || !!rig.edit || !!rig.picker}
                >
                  Use Classic layout
                </Button>
                {!narrow && pins.length > 0 && (
                  <Button
                    variant="outline"
                    aria-pressed={f.grouped}
                    onClick={() => f.group(!f.grouped)}
                  >
                    {f.grouped
                      ? 'Separate pinned controls'
                      : 'Group pinned controls'}
                  </Button>
                )}
                {changes}
                <SplitControls rig={rig} vm={vm} />
                {narrow && !bankNews && bankReading}
                {barCentre}
              </PopoverContent>
            </Popover>
          }
          onChainView={onChainView}
        />
      </div>
      {aboveBar && <div className="focus-dock">{aboveBar}</div>}
    </section>
  );
}
