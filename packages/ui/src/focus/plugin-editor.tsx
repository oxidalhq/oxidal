// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { Slider } from '../components/ui/slider';
import { PluginPanel } from '../patterns/plugin-panel';
import type { BlockModel } from '../widgets/block-editor';
import {
  livePorts,
  pluginKind,
  pluginMaker,
  type plugins,
} from './plugin-model';
import { ToneGraph } from './tone-graph';

export function PluginEditor({
  model,
  plugin,
  locked,
  gesture,
  change,
}: {
  model: BlockModel;
  plugin: (typeof plugins)[number];
  locked: boolean;
  gesture: { begin: () => void; end: () => void; cancel: () => void };
  change: (patch: Record<string, number>) => void;
}) {
  const ports = livePorts(plugin, model);
  return (
    <div className="grid min-w-0 gap-3">
      <ToneGraph full model={model} disabled={locked} adjust={change} />
      <PluginPanel
        plugin={{
          name: plugin.name,
          author: pluginMaker(plugin),
          category: pluginKind(plugin),
          origin: model.origin,
        }}
        controls={ports}
        on={model.on}
        disabled={locked}
        onControl={(id, value) => change({ [id]: value })}
        onRestoreDefaults={
          ports.length
            ? () =>
                change(
                  Object.fromEntries(
                    ports.map((p) => [p.symbol, p.default ?? p.min]),
                  ),
                )
            : undefined
        }
        renderRange={(p) => {
          const readout =
            Number(p.value.toPrecision(5)) + (p.unit ? ' ' + p.unit : '');
          return (
            <Slider
              className="rf-plugin-slider"
              label={p.name ?? p.symbol}
              min={p.min}
              max={p.max}
              step={p.integer ? 1 : (p.max - p.min) / 1000}
              value={[p.value]}
              disabled={locked}
              readout={readout}
              aria-valuetext={readout}
              onPointerDown={gesture.begin}
              onPointerUp={gesture.end}
              onPointerCancel={gesture.cancel}
              onKeyDown={(e) => {
                if (e.key === 'Escape') gesture.cancel();
              }}
              onValueChange={([next]) => {
                if (next !== undefined) change({ [p.symbol]: next });
              }}
            />
          );
        }}
      />
      {!ports.length && (
        <p className="text-sm">
          This plug-in has no adjustable inputs. Use the block power switch to
          bypass it.
        </p>
      )}
      <span className="font-mono text-xs break-all text-muted-foreground">
        {plugin.uri}
      </span>
    </div>
  );
}
