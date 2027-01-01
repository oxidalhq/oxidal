// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { blocksOf, isSplit, type Step } from '../lib/route';
import { bigRig } from '../patterns/big-rig.fixtures';
import {
  amp,
  cab,
  delay,
  gate,
  PARALLEL_ROUTE,
  reverb,
} from '../patterns/rig.fixtures';
import type { BlockControl, BlockModel } from '../widgets/block-editor';
import type { SceneChangeSettings } from '../widgets/scene-change';
import type { SceneModel } from '../widgets/scene-editor';
import {
  type PluginBlock,
  pluginBlock,
  pluginFor,
  pluginKind,
  pluginMaker,
  pluginName,
  plugins,
  upgradeEffect,
} from './plugin-model';
import {
  type Block,
  concert,
  type Gear,
  nameOf,
  original,
  quiet,
  restored,
  sceneRig,
  scenes,
} from './rig-model';

export type Route = Step<BlockModel>[];
export type Sound = {
  settings?: import('./preset-settings').PresetSettings;
  balance?: Record<string, import('./path-mix').PathBalance[]>;
  route: Route;
  scenes: SceneModel[];
  transition: SceneChangeSettings;
};
export type Example =
  | 'studio'
  | 'show'
  | 'quiet'
  | 'long'
  | 'restored'
  | 'stage'
  | 'splits'
  | 'nested'
  | 'empty'
  | 'perform';
export type Preset = {
  id: string;
  name: string;
  initial: Sound;
  selection: string | null;
};
type WithGear = PluginBlock & {
  selectedModel?: number;
  namSize?: number;
  gearSlot?: Omit<Block, 'slot'> & { slot: Omit<Block['slot'], 'icon'> };
};
export function asModel(b: Block): WithGear {
  const { slot, gear, values, id } = b;
  const names = gear.controls ?? slot.controls;
  if (slot.type === 'LV2') {
    const title =
      gear.name === 'Compressor'
        ? 'GxCompressor'
        : gear.name === 'Guitar EQ'
          ? '3 Band EQ'
          : gear.name;
    const plugin = gear.pluginUri
      ? pluginFor(gear)
      : plugins.find(
          (p) =>
            pluginName(p) === title &&
            (pluginMaker(p) === 'Oxidal') === (gear.maker === 'Oxidal'),
        );
    if (plugin) {
      const initial: Record<string, number> = {};
      if (!gear.pluginUri) {
        const main = pluginBlock(plugin, id).controls.filter((c) => c.main);
        for (const [i, name] of names.entries()) {
          const key =
            (
              { Bass: 'low', Mids: 'mid', Treble: 'high' } as Record<
                string,
                string
              >
            )[name] ?? name.toLowerCase();
          const port = main.find(
            (p) => p.id.toLowerCase() === key.toLowerCase(),
          );
          if (port && values[i] !== undefined) initial[port.id] = values[i]!;
        }
      }
      const result = pluginBlock(plugin, id, initial);
      return {
        ...result,
        label: nameOf(b),
        on: b.enabled,
        gearSlot: {
          ...b,
          gear: { ...gear, pluginUri: plugin.uri },
          slot: { ...slot, choices: [], icon: undefined } as Omit<
            typeof slot,
            'icon'
          >,
        },
      };
    }
  }
  const base =
    slot.type === 'NAM'
      ? amp(id, gear.name, 'plexi')
      : slot.type === 'IR'
        ? cab(id, gear.name, 'gb412')
        : names[0] === 'Decay'
          ? reverb(id, gear.name)
          : names[0] === 'Time'
            ? delay(id)
            : names[0] === 'Threshold'
              ? gate(id)
              : undefined;
  const controls: BlockControl[] = names.map((label, i) => {
    const db =
      ['NAM', 'IR'].includes(slot.type) ||
      names[0] === 'Threshold' ||
      names[0] === 'Bass';
    const key = label.toLowerCase();
    const ref = base?.controls.find(
      (c) =>
        c.id === key ||
        c.id === key + '-gain' ||
        (key === 'level' && c.id === 'output-gain'),
    );
    return {
      ...ref,
      id: ref?.id ?? key,
      label,
      value: values[i]!,
      main: true,
      unit: ref?.unit ?? (db ? 'dB' : '%'),
      step: key === 'time' ? 1 : (ref?.step ?? (db ? 0.5 : 1)),
      min: ref?.min ?? (db ? -12 : 0),
      max: ref?.max ?? (db ? 12 : 100),
    };
  });
  const extra =
    base?.controls
      .filter((c) => !controls.some((k) => k.id === c.id))
      .map((c) => ({ ...c, main: false })) ?? [];
  return {
    id,
    label: nameOf(b),
    kind: base?.kind ?? 'lv2',
    role: base?.role ?? (names[0] === 'Rate' ? 'mod' : undefined),
    bands: base?.bands,
    on: b.enabled,
    origin: gear.tone ?? (names[0] === 'Threshold' ? base?.origin : undefined),
    namSize: b.namSize,
    controls: [...controls, ...extra],
    gearSlot: {
      ...b,
      slot: { ...slot, icon: undefined } as Omit<typeof slot, 'icon'>,
    },
  };
}
const pluginChoices = plugins.map((p) => ({
  name: pluginName(p),
  maker: pluginMaker(p),
  pluginUri: p.uri,
}));
export function quick(model: WithGear): Block {
  const base = model.gearSlot;
  const { id, kind, origin } = model;
  const plugin = pluginFor(model);
  const namPedal =
    kind === 'pedal' &&
    (origin?.kind === 'tone3000' || model.caption?.includes('NAM'));
  const mode = plugin?.ports.find((p) => p.symbol === 'mode' && p.choices);
  const modeName = mode?.choices?.find(
    (c) => c.value === model.controls.find((p) => p.id === mode.symbol)?.value,
  )?.label;
  const template =
    kind === 'amp' || namPedal
      ? quiet[0]!
      : kind === 'cab'
        ? quiet[1]!
        : model.role === 'delay'
          ? original[2]!
          : original[3]!;
  const main = model.controls.filter((c) => c.main && !c.hidden && !c.toggle);
  const ports = (
    main.length ? main : model.controls.filter((c) => !c.hidden && !c.toggle)
  ).slice(0, 3);
  const gear: Gear = base?.gear ?? {
    name: model.label,
    tone: origin?.kind === 'tone3000' ? origin : undefined,
    model: origin?.kind === 'tone3000' ? 1 : undefined,
    maker:
      origin?.kind === 'lv2'
        ? origin.author
        : origin?.kind === 'oxidal'
          ? 'Oxidal'
          : undefined,
  };
  return {
    ...template,
    namSize: model.namSize,
    category: plugin
      ? pluginKind(plugin)
      : (model.role ?? model.caption?.split(' · ')[0]),
    mode: modeName,
    lane:
      base &&
      nameOf({ ...template, ...base, slot: template.slot }) === model.label
        ? base.lane
        : undefined,
    id,
    enabled: model.on,
    values: ports.map((c) => c.value),
    ports,
    gear: {
      ...gear,
      model: model.selectedModel ?? gear.model,
      ...(plugin && {
        pluginUri: plugin.uri,
        maker: pluginMaker(plugin),
        logo:
          pluginMaker(plugin) === 'Oxidal' ? '/brand/wordmark.svg' : undefined,
      }),
      name:
        base &&
        nameOf({ ...template, ...base, slot: template.slot }) !== model.label
          ? model.label
          : gear.name,
      controls: ports.map((c) => c.label),
    },
    slot: {
      ...template.slot,
      ...base?.slot,
      icon:
        concert.find((c) => c.id === id)?.slot.icon ??
        original.find((c) => c.id === id)?.slot.icon ??
        template.slot.icon,
      choices:
        plugin || base?.slot.type === 'LV2'
          ? pluginChoices
          : (base?.slot.choices ??
            (kind === 'amp' || kind === 'cab' || model.role === 'delay'
              ? [
                  gear,
                  ...template.slot.choices.filter((c) => c.name !== gear.name),
                ]
              : [])),
    },
  };
}
export function prepareBlock(model: WithGear): WithGear {
  if (model.pluginUri) return model;
  if (model.kind === 'amp' || model.kind === 'pedal') {
    // Sample engine settings. The device supplies slimSize only on supported blocks.
    const sizes: Record<string, number> = { 'b2-amp': 1, 'b10-amp': 0 };
    const size = model.namSize ?? sizes[model.id];
    const origin =
      model.origin?.kind === 'tone3000' &&
      model.caption?.startsWith('NAM ·') &&
      model.origin.format === 'NAM A2'
        ? { ...model.origin, format: 'NAM' }
        : model.origin;
    if (origin?.kind !== 'tone3000') return { ...model, namSize: size };
    const title = model.label;
    const artwork = title.startsWith('AC30')
      ? '/examples/ac30.svg'
      : title.startsWith('Plexi')
        ? '/examples/plexi-50.svg'
        : undefined;
    return {
      ...model,
      origin: {
        ...origin,
        title,
        ...(artwork && {
          image: artwork,
          images: [artwork, '/examples/amp-head.svg'],
        }),
      },
      namSize: size,
    };
  }
  return upgradeEffect(model);
}
function prepareRoute(route: Route): Route {
  return route.map((step) =>
    isSplit(step)
      ? { ...step, branches: step.branches.map(prepareRoute) }
      : prepareBlock(step),
  );
}
function sound(route: Route, count = 0): Sound {
  const names =
    count === 10
      ? scenes
      : ['Verse', 'Chorus', 'Lead', 'Swells'].slice(0, count);
  return {
    route: prepareRoute(route),
    transition: { mode: 'trails', fadeMs: 30, presetTrails: true },
    scenes: names.map((name, i): SceneModel => {
      const live = sceneRig(i);
      return {
        id: 'initial-' + i,
        name,
        on:
          count === 10
            ? Object.fromEntries(
                live
                  .filter((b) => ['drive', 'motion'].includes(b.id))
                  .map((b) => [b.id, b.enabled]),
              )
            : {},
        levels: {},
        values:
          count === 10
            ? {
                'echo-B': {
                  mix: live.find((b) => b.id === 'echo-B')!.values[2]!,
                },
              }
            : {},
      };
    }),
  };
}
const stage = concert.map(asModel);
const showRoute: Route = [
  ...stage.slice(0, 3),
  {
    split: true,
    id: 'amps',
    branches: [stage.slice(3, 6), stage.slice(6, 9)],
    names: ['A', 'B'],
    levels: [0, 0],
  },
  ...stage.slice(9),
];
function preset(
  id: string,
  name: string,
  initial: Sound,
  index: number,
): Preset {
  return {
    id,
    name,
    initial,
    selection: blocksOf(initial.route)[index]?.id ?? null,
  };
}
export const presets = [
  preset('quiet', 'Clean room', sound(quiet.map(asModel)), 0),
  preset('studio', 'After hours', sound(original.map(asModel), 4), 2),
  preset('show', 'Midnight Run', sound(showRoute, 10), 8),
  preset('splits', 'Parallel amps', sound(PARALLEL_ROUTE, 4), 6),
  preset('nested', 'Ten amps', sound(bigRig(10), 4), 1),
  preset('restored', 'Studio lead', sound(restored.map(asModel)), 0),
  preset('empty', 'Empty rig', sound([]), 0),
];
export function initialPreset(example: Example) {
  return presets.find((p) => p.id === example) ?? presets[2]!;
}
export function mapSplits(
  route: Route,
  change: (
    split: Extract<Step<BlockModel>, { split: true }>,
  ) => Step<BlockModel>,
): Route {
  return route.map((step) =>
    isSplit(step)
      ? change({
          ...step,
          branches: step.branches.map((b) => mapSplits(b, change)),
        })
      : step,
  );
}
