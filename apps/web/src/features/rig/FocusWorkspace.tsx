import {
  ArrowsClockwise,
  ArrowsOut,
  CaretDown,
  CaretUp,
  ListDashes,
  Minus,
  Plus,
  PushPin,
  SlidersHorizontal,
} from '@phosphor-icons/react';
import { type ComponentProps, useRef } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@oxidal/design-system/components/popover';
import type { ChainWorkspace } from '@oxidal/design-system/patterns/chain-workspace';
import { PresetActions } from '@oxidal/design-system/patterns/rig-edit-history';
import { CompareToggle } from '@oxidal/design-system/widgets/versions';

import './focus.css';
import { useResource } from '../../resourceContext';
import { BlockBox } from './BlockBox';
import { FocusPanel } from './FocusPanel';
import { FocusTools } from './FocusTools';
import { rigBusy, rigLocked } from './mixedRigViewModel';
import { SplitControls } from './RigChainSurface';
import type { FocusView, Placement } from './useFocusView';
import type { RigViewProps } from './useMixedRigSession';

function PhoneMeters({ show }: Pick<FocusView, 'show'>) {
  const data = useResource();
  function peak(channels?: (number | null)[] | null) {
    const values = channels?.filter(
      (n): n is number => n != null && Number.isFinite(n),
    );
    return values?.length ? Math.max(...values).toFixed(1) + ' dBFS' : '—';
  }
  const cpu = data?.readings.cpu;
  const dsp = data?.readings.dsp;
  return (
    <div
      className="focus-peaks"
      role="group"
      aria-label="Signal and processing"
    >
      <button
        type="button"
        aria-label="Input levels and guitar"
        onClick={() => show('input')}
      >
        IN {peak(data?.levels?.input)}
      </button>
      <span>CPU {cpu == null ? '—' : Math.round(cpu) + '%'}</span>
      <span>DSP {dsp == null ? '—' : Math.round(dsp.p95 * 100) + '%'}</span>
      <button
        type="button"
        aria-label="Output and guitar"
        onClick={() => show('output')}
      >
        OUT {peak(data?.levels?.output)}
      </button>
    </div>
  );
}

type FrameProps = ComponentProps<typeof ChainWorkspace> & {
  focus: FocusView;
  workspaceWidth: number;
  session: RigViewProps;
  onClassic: () => void;
};

// The worker and the selected block belong to MixedRig. Only the placement
// and visibility of the inspector belong to this view. See docs/interface.md.
export function FocusWorkspace({
  focus: f,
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
  const pin = f.tab === 'block' ? f.activePin : undefined;
  const position = pin ? f.position : (f.placements.current ?? 'bottom');
  const locked = !!f.pending || rigLocked(rig);
  const place = (id: string, next: Placement) => {
    if (next === 'right')
      for (const [key, value] of Object.entries(f.placements))
        if (value === 'right' && key !== id) f.placeAt(key, 'bottom');
    f.placeAt(id, next);
  };
  const waiting = rigBusy(vm, rig);
  const historyBlocked = waiting || !rig.connected || !!vm.draftCount;
  const map = chainView === 'map';
  const label =
    f.tab === 'block'
      ? (f.label ?? selected?.name ?? 'Block')
      : f.tab === 'scenes'
        ? 'Scenes'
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
        {vm.soundingScene ? <>Scene · {showScene}</> : showScene}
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
          title: edits.saveTitle,
          onClick: edits.canSave && !edits.saving ? edits.onSave : undefined,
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
              aria-label={individual ? 'Review & undo' : 'Preset changes'}
              title="Compare or undo individual changes"
            >
              {individual ? 'Review & undo' : <ListDashes />}
              {edits.count > 0 && edits.count}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="grid max-h-[70dvh] w-[min(22rem,92vw)] gap-3 overflow-auto">
            {changes}
          </PopoverContent>
        </Popover>
      )}
    </PresetActions>
  );
  const sidePins = f.pins.filter(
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
    if (f.placements[id] === 'right') return f.pins.length + 1;
    return id === 'current'
      ? f.pins.length
      : f.pins.findIndex((item) => item.id === id);
  };
  order.sort((a, b) => rank(a) - rank(b));
  const tabs = f.pins.length > 0 && (
    <div className="focus-pin-tabs" role="group" aria-label="Pinned controls">
      {f.pins.map((item, i) => (
        <Button
          variant="ghost"
          key={item.id}
          disabled={locked}
          aria-pressed={pin?.id === item.id}
          aria-label={'Show pinned ' + item.name}
          onClick={() => f.select(item.id)}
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
      <div className="focus-top" data-folded={!open}>
        <div className="focus-strip">
          {!open && sceneButton}
          {!open && actions}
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
              {!narrow && f.pins.length > 0 && (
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
              {barTrail}
              {barCentre}
            </PopoverContent>
          </Popover>
        </div>
      </div>
      {f.phone && <PhoneMeters show={f.show} />}
      {f.pending && (
        <p className="focus-status" role="status">
          {vm.running &&
            !rig.matching &&
            !rig.awaitingControl &&
            rig.connected &&
            !rig.readError &&
            !rig.documentError &&
            !rig.switching && (
              <>
                <ArrowsClockwise
                  aria-hidden="true"
                  className="mr-2 shrink-0 motion-safe:animate-spin"
                />
                <span className="mr-1">Audio running ·</span>
              </>
            )}
          <span>{f.pending}</span>
        </p>
      )}
      {otherPins.map((pin) => {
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
        actions={open ? actions : null}
        open={open}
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
        tabs={grouped && open ? tabs : null}
      >
        {typeof children === 'function'
          ? children({ phone: f.phone, barHasCompare: true })
          : children}
      </FocusPanel>
      {(!open || !grouped) &&
        f.pins.some((p) => grouped || f.folded.includes(p.id)) && (
          <div className="focus-restore">{tabs}</div>
        )}
      <div className="focus-bottom">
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
          <FocusTools rig={rig} />
        </div>
        <div className="focus-strip">
          {map && (
            <Button
              variant="ghost"
              onClick={() => {
                f.tidy();
                requestAnimationFrame(canvas.fit);
              }}
            >
              Tidy
            </Button>
          )}
          <Button
            variant="ghost"
            onClick={() => onChainView?.(map ? 'tree' : 'map')}
          >
            {map ? 'Tree' : 'Map'}
          </Button>
          {!f.phone && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Zoom out"
              onClick={canvas.zoomOut}
            >
              <Minus />
            </Button>
          )}
          <Button variant="ghost" aria-label="Fit graph" onClick={canvas.fit}>
            <ArrowsOut />
            {!f.phone && Math.round(canvas.zoom * 100) + '%'}
          </Button>
          {!f.phone && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Zoom in"
              onClick={canvas.zoomIn}
            >
              <Plus />
            </Button>
          )}
        </div>
      </div>
      {aboveBar && <div className="focus-dock">{aboveBar}</div>}
    </section>
  );
}
