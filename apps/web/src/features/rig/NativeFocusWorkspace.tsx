// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { CaretDown, CaretUp, Plus } from '@phosphor-icons/react';
import { type ComponentProps, type ReactNode, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import type { ChainCanvasControl } from '@oxidal/design-system/lib/chain-canvas-control';
import { focusDensity } from '@oxidal/design-system/lib/focus-layout';
import { useUprightPhone } from '@oxidal/design-system/lib/use-media';
import { FocusCanvasMenu } from '@oxidal/design-system/patterns/focus-canvas-menu';
import { NowPlayingCard } from '@oxidal/design-system/patterns/now-playing-card';
import { PresetActions } from '@oxidal/design-system/patterns/rig-edit-history';
import { FocusHint } from '@oxidal/design-system/widgets/focus-zoom';

import './focus.css';
import { FocusCanvasTools, PhoneMeters } from './FocusCanvasTools';
import { FocusPanel } from './FocusPanel';
import { FocusTools, type ToolRig } from './FocusTools';
import type { FocusMap, FocusTab, Placement } from './useFocusView';

export type NativeFocus = {
  scope?: string | null;
  tools?: ToolRig;
  clear: () => void;
  onEmptyPreset?: () => void;
  endpoint?: (side: 'input' | 'output') => void;
};

// The native and effects workers own their existing editors. Keep their
// controls mounted when folded, without reserving any of the drawing area.
export function NativeFocusWorkspace({
  focus,
  canvas,
  phone,
  label,
  selected,
  disabled,
  add,
  addWaits,
  undo,
  discard,
  save,
  dock,
  chain,
  children,
}: {
  focus: NativeFocus;
  canvas: ChainCanvasControl;
  phone: boolean;
  label?: string;
  selected?: string;
  disabled: boolean;
  add?: () => void;
  addWaits?: string;
  undo?: {
    canUndo: boolean;
    canRedo: boolean;
    onUndo: () => void;
    onRedo: () => void;
  };
  discard?: () => void;
  save?: ComponentProps<typeof PresetActions>['save'];
  dock?: ReactNode;
  chain: (map: boolean, frame: FocusMap, open: () => void) => ReactNode;
  children: ReactNode;
}) {
  const [view, setView] = useState<'map' | 'tree'>('map');
  const [tab, setTab] = useState<FocusTab | null>(selected ? 'block' : null);
  const [position, place] = useState<Placement>('bottom');
  const [offsets, arrange] = useState<FocusMap['offsets']>({});
  const tidy = () => arrange({});
  const open = () => setTab('block');
  const fold = () => setTab(null);
  const close = () => {
    fold();
    focus.clear();
  };
  const show: FocusMap['show'] = (next) => {
    if (next === 'input' || next === 'output') focus.endpoint?.(next);
    setTab(next);
  };
  const frame: FocusMap = {
    phone,
    position,
    tab,
    show,
    offsets,
    arrange,
    pins: [],
    select: (id) => {
      if (!id) close();
    },
  };
  const upright = useUprightPhone();
  const actions = (
    <PresetActions
      compact
      showHistory={!!undo}
      undo={!disabled && undo?.canUndo ? undo.onUndo : undefined}
      redo={!disabled && undo?.canRedo ? undo.onRedo : undefined}
      save={save}
    />
  );
  return (
    <section
      aria-label="Focus rig"
      className="focus-rig"
      {...focusDensity(canvas.zoom)}
      data-open={!!tab}
      onKeyDown={(e) => {
        if (
          tab &&
          e.key === 'Escape' &&
          !e.defaultPrevented &&
          e.currentTarget.contains(e.target as Node) &&
          !(e.target as HTMLElement).closest(
            'input,textarea,[role=slider],[role=dialog],[role=menu]',
          )
        ) {
          e.preventDefault();
          close();
        }
      }}
    >
      <div className="focus-stage">
        <FocusCanvasMenu
          onEmptyPreset={disabled ? undefined : focus.onEmptyPreset}
          onFit={canvas.fit}
          onTidy={tidy}
        >
          {chain(view === 'map', frame, open)}
        </FocusCanvasMenu>
      </div>
      {upright ? (
        <div className="focus-top" data-card={tab ? 'preset' : 'full'}>
          <NowPlayingCard folded={!!tab}>{actions}</NowPlayingCard>
        </div>
      ) : (
        !tab && (
          <div className="focus-top" data-folded>
            <div className="focus-strip">{actions}</div>
          </div>
        )
      )}
      {phone && <PhoneMeters show={show} />}
      <FocusPanel
        label={
          tab === 'input'
            ? 'Input'
            : tab === 'output'
              ? 'Output'
              : (label ?? 'Preset')
        }
        phone={phone}
        active
        open={!!tab}
        pinned={false}
        locked={disabled}
        placement={position}
        place={place}
        index={0}
        count={1}
        actions={tab && actions}
        onClose={close}
        onFold={fold}
        onLocate={selected ? canvas.centre : undefined}
      >
        <div className="focus-native-editor">{children}</div>
        {discard && (
          <Button variant="outline" disabled={disabled} onClick={discard}>
            Discard all changes…
          </Button>
        )}
      </FocusPanel>
      <div className="focus-bottom">
        <FocusHint />
        <div className="focus-strip">
          {add && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Add block"
              title={addWaits}
              disabled={!!addWaits}
              onClick={() => {
                open();
                add();
              }}
            >
              <Plus />
            </Button>
          )}
          <Button
            variant="ghost"
            data-focus-toggle=""
            aria-expanded={!!tab}
            aria-label={tab ? 'Fold' : 'Controls'}
            onClick={tab ? fold : open}
          >
            {tab ? <CaretDown /> : <CaretUp />}
            <span>{tab ? 'Fold' : 'Controls'}</span>
          </Button>
          {focus.tools && <FocusTools rig={focus.tools} />}
        </div>
        <FocusCanvasTools
          phone={phone}
          map={view === 'map'}
          tidy={tidy}
          canvas={canvas}
          onChainView={setView}
        />
      </div>
      {dock && <div className="focus-dock">{dock}</div>}
    </section>
  );
}
