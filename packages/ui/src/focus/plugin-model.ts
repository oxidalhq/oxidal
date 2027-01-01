// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { oxidalEffectFor } from '../lib/oxidal-effects';
import { controlLabel } from '../lib/plugin';
import type { EffectChoice } from '../patterns/block-chooser';
import { EFFECTS } from '../patterns/block-chooser.data';
import type { PluginControl } from '../patterns/plugin-panel';
import type { BlockControl, BlockModel } from '../widgets/block-editor';
import catalog from './lv2.fixture.json';

type Port = Omit<PluginControl, 'value'> & { logarithmic?: boolean };
type Plugin = {
  name: string;
  uri: string;
  category?: string;
  author?: string;
  ports: Port[];
};
export const plugins = catalog as Plugin[];
const byUri = new Map(plugins.map((p) => [p.uri, p]));
export type PluginBlock = BlockModel & { pluginUri?: string };
export function pluginFor(model: Pick<PluginBlock, 'pluginUri'> | BlockModel) {
  return 'pluginUri' in model && model.pluginUri
    ? byUri.get(model.pluginUri)
    : undefined;
}
export function pluginName(p: Plugin) {
  return oxidalEffectFor(p.uri)?.name ?? p.name;
}
export const pluginMaker = (p: Plugin) =>
  oxidalEffectFor(p.uri) ? 'Oxidal' : p.author;
export const pluginKind = (p: Plugin) =>
  oxidalEffectFor(p.uri)?.kind ?? p.category ?? 'Effect';
const suggested: Record<string, string[]> = {
  Echo: ['time', 'feedback', 'mix'],
  Bloom: ['decay', 'tone', 'mix'],
  Motion: ['rate', 'depth', 'mix'],
  Moment: ['clock', 'length', 'mix'],
  Sustain: ['drive', 'bloom', 'level'],
  Fuzz: ['drive', 'tone', 'level'],
  Wah: ['position', 'depth', 'mix'],
  EQ: ['low', 'low_mid', 'high_mid', 'high'],
  GxCompressor: ['THRESHOLD', 'RATIO', 'ATTACK'],
  '3 Band EQ': ['low', 'mid', 'high'],
  'Dragonfly Hall Reverb': ['decay', 'size', 'late_level'],
  'Calf Vintage Delay': ['ms', 'feedback', 'amount'],
};
export function portName(p: Port) {
  if (p.name) return p.name;
  const symbol = /^[A-Z_]+$/.test(p.symbol) ? p.symbol.toLowerCase() : p.symbol;
  return controlLabel({ symbol });
}
function step(p: Port) {
  if (p.integer || p.kind !== 'range') return 1;
  if (p.unit === 'ms' || p.unit === '%') return 1;
  if (p.max - p.min <= 2) return 0.001;
  return p.max - p.min <= 100 ? 0.01 : 0.1;
}
export function pluginBlock(
  plugin: Plugin,
  id: string,
  values: Record<string, number> = {},
): PluginBlock {
  const name = pluginName(plugin);
  const main =
    suggested[name] ??
    plugin.ports
      .filter((p) => p.kind === 'range')
      .slice(0, 3)
      .map((p) => p.symbol);
  const controls: BlockControl[] = plugin.ports.map((p) => ({
    id: p.symbol,
    label: portName(p),
    value: values[p.symbol] ?? p.default ?? p.min,
    min: p.min,
    max: p.max,
    step: step(p),
    unit: p.unit,
    main: main.includes(p.symbol),
    toggle: p.kind === 'toggle',
    hidden: p.kind === 'choice',
    group: p.group,
  }));
  const own = oxidalEffectFor(plugin.uri);
  const role =
    own?.id === 'echo'
      ? 'delay'
      : own?.id === 'bloom'
        ? 'reverb'
        : own?.id === 'motion'
          ? 'mod'
          : own?.id === 'fuzz'
            ? 'drive'
            : undefined;
  const original = EFFECTS.find(
    (e) => e.id === own?.id && e.from === 'oxidal',
  )?.origin;
  return {
    id,
    label: name,
    caption: pluginKind(plugin),
    pluginUri: plugin.uri,
    on: true,
    kind:
      role === 'mod'
        ? 'mod'
        : role === 'delay' || role === 'reverb'
          ? 'time'
          : 'lv2',
    role,
    // Keep the chosen quick controls in musical order. The panel uses port order.
    controls: [
      ...main.flatMap((symbol) => controls.filter((c) => c.id === symbol)),
      ...controls.filter((c) => !c.main),
    ],
    origin: original,
  };
}
export function livePorts(p: Plugin, model: BlockModel): PluginControl[] {
  const values = new Map(model.controls.map((c) => [c.id, c.value]));
  return p.ports.map((port) => ({
    ...port,
    name: portName(port),
    value: values.get(port.symbol) ?? port.default ?? port.min,
    priority:
      port.priority ??
      (model.controls.find((c) => c.id === port.symbol)?.main
        ? 2
        : port.kind === 'choice'
          ? 1
          : 0),
  }));
}
export const catalogEffects: EffectChoice[] = [
  ...EFFECTS.filter((e) => e.installed === false),
  ...plugins.map((p): EffectChoice => {
    const own = oxidalEffectFor(p.uri);
    return {
      id: p.uri,
      label: own ? own.name + ' · ' + own.kind : p.name,
      kind: pluginKind(p),
      from: own ? 'oxidal' : 'lv2',
      installed: true,
      pack: pluginMaker(p),
      glyph: own?.glyph,
      make: (id) => pluginBlock(p, id),
    };
  }),
];
export function upgradeEffect(model: BlockModel): PluginBlock {
  if (model.origin?.kind !== 'oxidal') return model;
  const title = model.origin.title;
  const plugin = plugins.find((p) => pluginName(p) === title);
  if (!plugin) return model;
  const base = pluginBlock(plugin, model.id);
  return {
    ...base,
    label: model.label,
    on: model.on,
    controls: base.controls.map((c) => {
      const old = model.controls.find(
        (item) => item.id === c.id && item.min === c.min && item.max === c.max,
      );
      return old ? { ...c, value: old.value } : c;
    }),
  };
}
