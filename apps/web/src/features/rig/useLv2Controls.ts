// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useState } from 'react';

import type { BlockReading } from '@oxidal/design-system/lib/block-readings';
import { controlLabel, plainValue } from '@oxidal/design-system/lib/plugin';
import type { PluginControl } from '@oxidal/design-system/patterns/plugin-panel';

import { installedLv2, type Lv2Plugin, type RigControl } from '../../api';
import type { SceneNativeControl } from '../../generated/contract';
import {
  liveLv2Controls,
  mainControls,
  quickEffectLayout,
} from '../../lv2PluginPanel';
import type { NewScene, SceneControl } from '../../sceneEdit';
import { atTempo, type PlayedTempo } from './tempoSync';
import type { RigViewProps } from './useMixedRigSession';

const NONE: Lv2Plugin[] = [];

/**
 * The installed LV2 plugins, read once per session and sample rate, so the
 * chain and the block box can show each effect's own kind, names and units.
 * An audio restart reads them again and keeps showing the ones it had.
 * Undefined until the first answer.
 * @see docs/lv2.md
 */
export function useLv2Catalog({ rig, vm }: RigViewProps) {
  const { connected } = rig;
  // Every preset has its own control session, but the installed plugins stay
  // the same, so only losing and regaining control reads them again.
  const running = !!vm.state.control?.session;
  const rate = vm.state.configured?.stream?.input?.sample_rate ?? 48000;
  const [catalog, setCatalog] = useState<{
    rate: number;
    plugins: Lv2Plugin[];
  }>();
  // An effect installed since the last read: look once for each new one.
  const unknown =
    catalog?.rate === rate
      ? (rig.matching?.manifest.oxidal?.lv2.find(
          ({ pluginUri }) =>
            !catalog.plugins.some((plugin) => plugin.uri === pluginUri),
        )?.pluginUri ?? '')
      : '';
  useEffect(() => {
    if (!connected || !running) return;
    let active = true;
    void Promise.resolve()
      .then(() => installedLv2(rate))
      .then(
        (plugins) => {
          if (active) setCatalog({ rate, plugins: plugins ?? NONE });
        },
        () => {
          if (active) setCatalog({ rate, plugins: NONE });
        },
      );
    return () => {
      active = false;
    };
  }, [connected, rate, running, unknown]);
  if (!connected || !running) return NONE;
  return catalog?.rate === rate ? catalog.plugins : undefined;
}

/**
 * One effect's controls with the plugin's names and units, the live control
 * behind each, and the main ones to show first: the effect's own layout for
 * Oxidal effects, else its first ordinary controls.
 */
export function effectControls(
  plugins: readonly Lv2Plugin[] = NONE,
  uri: string | undefined,
  node: string,
  controls: readonly RigControl[],
  tempo: PlayedTempo = null,
) {
  const live = new Map<string, RigControl>();
  for (const control of controls)
    if (control.target.kind === 'lv2' && control.target.node === node)
      live.set(control.target.symbol, control);
  const plugin = plugins.find((item) => item.uri === uri);
  const all: PluginControl[] = atTempo(
    uri,
    liveLv2Controls(plugin, live).filter((control) => !control.hidden),
    tempo,
  );
  const layout = quickEffectLayout(uri);
  const first: readonly string[] | undefined =
    layout?.main ?? mainControls(uri);
  const main: PluginControl[] = (
    first
      ? first.flatMap((symbol) => {
          const found = all.find((c) => c.symbol === symbol);
          return found ? [found] : [];
        })
      : all.filter((c) => c.kind === 'range')
  ).slice(0, 4);
  return {
    controls: all,
    live,
    layout,
    main,
    /** The plugin's own kind, such as "Reverb". */
    category: plugin?.category ?? undefined,
    /** The installed plugin, for its maker, website and pack. */
    plugin,
  };
}

/** A main value as the chain card and block box show it: "2.0 s". */
function shortValue(c: PluginControl) {
  if (c.kind === 'choice')
    return (
      c.choices?.find((x) => x.value === c.value)?.label ?? String(c.value)
    );
  // Off, or a percentage, as the settings panel says it.
  const plain = plainValue(c, c.value);
  if (plain !== undefined) return plain;
  // Below 1 a second digit keeps the card in step with the graph: 0.05 Hz.
  const size = Math.abs(c.value);
  const digits = c.integer || size >= 100 ? 0 : size > 0 && size < 1 ? 2 : 1;
  return `${c.value.toFixed(digits)}${c.unit ? ` ${c.unit}` : ''}`;
}

/** Where a control's knob stands, from 0 to 1. */
const knobAt = ({ min, max, value }: PluginControl) =>
  max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0;

/** The effect's main controls, as the knobs its gear shows. */
export const effectKnobs = (
  effect: ReturnType<typeof effectControls>,
): BlockReading[] =>
  effect.main.map((c) => ({
    symbol: c.symbol,
    label: controlLabel(c),
    value:
      c.kind !== 'choice' && c.display && !c.unit ? c.display : shortValue(c),
    varies: false,
    at: knobAt(c),
  }));

/** Compare saved and drafted snapshots, but always show the live setting.
 * Editing a knob or moving Morph must never be masked by a saved value. */
export function effectReadings(
  node: string,
  effect: ReturnType<typeof effectControls>,
  scenes: readonly Pick<NewScene, 'id' | 'controls'>[],
  saved: Record<string, number> = {},
  drafts?: Record<string, SceneControl[]>,
  colour?: string,
): BlockReading[] {
  const snapshots = scenes.map((scene) => {
    const settings = new Map<string, number>();
    for (const group of [scene.controls, drafts?.[scene.id]]) {
      for (const row of group ?? []) {
        if (row.node === node) settings.set(row.symbol, row.value);
      }
    }
    return settings;
  });
  const ordered = [...new Set([...effect.main, ...effect.controls])];
  const varying = ordered.filter(({ symbol, default: fallback }) => {
    const baseline = saved[symbol] ?? fallback;
    const first = snapshots[0]?.get(symbol) ?? baseline;
    return snapshots.some((scene) => (scene.get(symbol) ?? baseline) !== first);
  });
  return [...new Set([...varying, ...ordered])].slice(0, 2).map((c) => ({
    symbol: c.symbol,
    label: controlLabel(c),
    value:
      c.kind !== 'choice' && c.display && !c.unit ? c.display : shortValue(c),
    varies: varying.includes(c),
    sceneColour: varying.includes(c) ? colour : undefined,
  }));
}

const LEVELS = [
  ['inputGain', 'In'],
  ['outputGain', 'Out'],
  ['mix', 'Mix'],
] as const;

/** A level as a card shows it. The engine keeps each from 0 to 1, with 0 dB
 * in the middle of a gain. */
function levelReading(name: string, label: string, value: number) {
  const shown = name === 'mix' ? value * 100 : (value - 0.5) * 48;
  const rounded = Number(shown.toFixed(Math.abs(shown) < 10 ? 1 : 0)) || 0;
  return {
    symbol: name,
    label,
    value: `${rounded} ${name === 'mix' ? '%' : 'dB'}`,
    at: value,
  };
}

/** The same levels for a preset played without a rig, which has no scenes. */
export function presetLevelReadings(
  controls: readonly { target: string; value: number }[],
  block: string,
): BlockReading[] {
  return LEVELS.flatMap(([name, label]) => {
    const control = controls.find((c) => c.target === `block:${block}:${name}`);
    return control
      ? [{ ...levelReading(name, label, control.value), varies: false }]
      : [];
  });
}

/** A capture's own levels as its card shows them: "In 0 dB", "Mix 100 %". */
export function captureReadings(
  node: string,
  block: string,
  controls: readonly RigControl[],
  scenes: readonly Pick<NewScene, 'id' | 'native_controls'>[],
  drafts?: Record<string, SceneNativeControl[]>,
  colour?: string,
): BlockReading[] {
  return LEVELS.flatMap(([name, label]) => {
    const parameter = `block:${block}:${name}`;
    const control = controls.find(
      (c) =>
        c.target.kind === 'native' &&
        c.target.node === node &&
        c.target.parameter === parameter,
    );
    if (!control) return [];
    const base = control.saved ?? control.value;
    const inScene = scenes.map((scene) => {
      const own = (rows?: readonly SceneNativeControl[]) =>
        rows?.find((r) => r.node === node && r.parameter === parameter)?.value;
      return own(drafts?.[scene.id]) ?? own(scene.native_controls) ?? base;
    });
    const varies = inScene.some((value) => value !== inScene[0]);
    return [
      {
        ...levelReading(name, label, control.value),
        varies,
        sceneColour: varies ? colour : undefined,
      },
    ];
  });
}

/** The selected LV2 effect's controls. */
export function selectedEffect(
  plugins: readonly Lv2Plugin[] | undefined,
  vm: RigViewProps['vm'],
  tempo: PlayedTempo = null,
) {
  const { selected, selectedPluginUri, visibleControls } = vm;
  return effectControls(
    plugins,
    selectedPluginUri,
    selected?.kind === 'lv2' ? selected.id : '',
    visibleControls,
    tempo,
  );
}
