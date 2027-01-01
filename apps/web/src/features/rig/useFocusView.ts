// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useState } from 'react';

import type { PanelPosition } from '@oxidal/design-system/lib/use-panel-drag';
import { useRemembered } from '@oxidal/design-system/lib/use-remembered';

import { layoutBlocks } from '../../layoutBlocks';
import { laneBlockId } from './mixedRigViewModel';
import type { RigViewProps } from './useMixedRigSession';

export type FocusTab = 'block' | 'scenes' | 'input' | 'output';
type Offset = { x: number; y: number };
export type Placement = PanelPosition | 'bottom' | 'right';
export function useFocusView({ rig, vm }: RigViewProps, phone: boolean) {
  const { state, selected, selectedLaneTile } = vm;
  // Revisions of the same working preset share the viewport and inspector placements.
  const scope =
    rig.copyOnEdit && rig.copyOnEdit.copy === rig.revision
      ? rig.copyOnEdit.source
      : (rig.revision ?? state.configured?.revision ?? '');
  const target =
    selectedLaneTile ?? (selected ? laneBlockId(selected.id, '') : undefined);
  const [saved, setSaved] = useState<
    {
      id: string;
      node: string;
      block: string;
      instance?: string | null;
      name: string;
    }[]
  >([]);
  // Scenes belong to every preset, so this pin outlives the one it was set on.
  const [scenesPinned, pinScenes] = useRemembered(
    'oxidal.rig.scenes-pinned',
    false,
  );
  const [placements, setPlacements] = useState<Record<string, Placement>>({});
  const [grouped, group] = useState(false);
  const [folded, fold] = useState<string[]>([]);
  const pins = saved.filter((p) => {
    const node = vm.nodes.find(
      (n) => n.id === p.node && n.instance === p.instance,
    );
    return (
      !!node &&
      (!p.block || vm.nativeTiles(node).some((t) => t.id === p.id && !t.empty))
    );
  });
  const unpin = (id: string) => {
    if (id === 'scenes') pinScenes(false);
    setPlacements((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setSaved((previous) => previous.filter((p) => p.id !== id));
    fold((prev) => prev.filter((key) => key !== id));
  };
  const activePin = pins.find((p) => p.id === target);
  const anchor = activePin?.id ?? 'current';
  const position = placements[anchor] ?? 'bottom';
  const placeAt = (key: string, next: Placement) =>
    setPlacements((prev) => ({ ...prev, [key]: next }));
  const place = (next: Placement) => placeAt(anchor, next);
  const nativeTile =
    selected?.kind === 'tone3000'
      ? vm.nativeTiles(selected).find((t) => t.id === target && !t.empty)
      : undefined;
  const label = nativeTile?.label ?? vm.selectedView?.label;
  const canPin = selected?.kind === 'lv2' || !!nativeTile;
  const togglePin = () => {
    if (!selected || !target || !canPin || !label) return;
    if (activePin) {
      unpin(target);
      return;
    }
    const at = vm.laneTarget(target);
    if (!at) return;
    setSaved([
      ...pins,
      { ...at, id: target, name: label, instance: selected.instance },
    ]);
    setPlacements((prev) => ({
      ...prev,
      [target]: position,
      current: 'bottom',
    }));
  };
  // A native host can be selected before any of its actual capture tiles.
  // Leave the map open until the player chooses a block in that host.
  const initialTab =
    target && (selected?.kind !== 'tone3000' || nativeTile) ? 'block' : null;
  const [tab, show] = useState<FocusTab | null>(
    scenesPinned ? 'scenes' : initialTab,
  );
  const preset = rig.matching?.manifest.id;
  const [previous, remember] = useState({
    scope,
    target,
    preset,
    revision: rig.revision,
  });
  const [offsets, arrange] = useState<Record<string, Offset>>({});
  const tidy = () => arrange({});
  if (previous.scope !== scope || previous.target !== target) {
    if (previous.scope !== scope) {
      tidy();
      setSaved([]);
      // Only the Scenes pin stays, where it was and folded if it was.
      const kept = (id: string) => scenesPinned && id === 'scenes';
      fold((prev) => prev.filter(kept));
      setPlacements((prev) =>
        Object.fromEntries(Object.entries(prev).filter(([id]) => kept(id))),
      );
    }
    if (target) fold((prev) => prev.filter((id) => id !== target));
    const samePreset =
      (!!preset && previous.preset === preset) ||
      (!!previous.revision && rig.copyOnEdit?.source === previous.revision);
    const keepScenes =
      previous.scope === scope
        ? // The new preset's first block arrives after Scenes has opened.
          tab === 'scenes' && scenesPinned && !previous.preset
        : samePreset
          ? tab === 'scenes'
          : scenesPinned && !folded.includes('scenes');
    remember({ scope, target, preset, revision: rig.revision });
    show(keepScenes ? 'scenes' : initialTab);
  } else if (preset && !previous.preset) remember({ ...previous, preset });
  if (previous.scope === scope && rig.matching && pins.length !== saved.length)
    setSaved(pins);
  const pending =
    !rig.connected || rig.readError
      ? 'Connection lost · Sound unknown'
      : rig.switching
        ? 'Changing preset…'
        : rig.awaitingControl
          ? 'Waiting for preset confirmation…'
          : rig.documentError
            ? 'Signal path unavailable'
            : vm.running && !rig.matching
              ? 'Loading signal path…'
              : undefined;
  return {
    phone,
    pins,
    activePin,
    canPin,
    label,
    togglePin,
    unpin,
    grouped,
    group,
    placements,
    placeAt,
    folded,
    fold,
    scope,
    toneFor: (id: string) => {
      const tile = vm.laneTarget(id);
      if (!tile?.block) return;
      const layout = state.control?.authoring?.find((a) => a.node === tile.node)
        ?.status.layout;
      return layoutBlocks(layout).find((b) => b.id === tile.block)?.tone_id;
    },
    position,
    place,
    tab,
    scenesPinned,
    toggleScenesPin: () => {
      if (scenesPinned) return unpin('scenes');
      pinScenes(true);
      setPlacements((prev) => ({
        ...prev,
        scenes: prev.current ?? 'bottom',
        current: 'bottom',
      }));
    },
    show: (next: FocusTab | null) => {
      if (next === 'scenes')
        fold((prev) => prev.filter((key) => key !== 'scenes'));
      show(next);
    },
    offsets,
    arrange,
    tidy,
    pending,
    select: (id: string | null) => {
      if (id) {
        fold((prev) => prev.filter((key) => key !== id));
        rig.selectLaneTile(id);
        show('block');
      } else {
        rig.clearSelection();
        show(null);
      }
    },
  };
}
export type FocusView = ReturnType<typeof useFocusView>;

// Only the interactions owned by the map are shared across audio engines.
export type FocusMap = Pick<
  FocusView,
  | 'phone'
  | 'offsets'
  | 'position'
  | 'tab'
  | 'show'
  | 'arrange'
  | 'pins'
  | 'select'
>;
