// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useState } from 'react';

import { Button } from '../components/ui/button';
import type { BlockModel } from '../widgets/block-editor';
import { type NativeBand, NativeBandGraph } from '../widgets/native-band-graph';
import { VisualControl } from '../widgets/visual-control';
import { plottable } from './graph-controls';

export function ToneGraph({
  model,
  disabled,
  adjust,
  band,
  full = false,
}: {
  model: BlockModel;
  disabled: boolean;
  adjust: (values: Record<string, number>) => void;
  band?: (index: number, value: NativeBand) => void;
  full?: boolean;
}) {
  const [page, setPage] = useState(0);
  const [selected, select] = useState<number>();
  if (model.bands?.length && band)
    return (
      <NativeBandGraph
        bands={model.bands}
        selectedBand={selected}
        onSelect={select}
        enabled={model.on}
        disabled={disabled}
        onBand={band}
      />
    );
  const inputs = model.controls.filter(plottable);
  if (!inputs.length) return null;
  const main = inputs.filter((c) => c.main);
  const controls = full || !main.length ? inputs : main;
  // Keep points far enough apart on narrow panels, even for a plugin with many ports.
  const groups = Math.ceil(controls.length / 4);
  const group = Math.min(page, groups - 1);
  const shown = controls.slice(group * 4, group * 4 + 4);
  return (
    <div className="rf-plot grid min-w-0 gap-1">
      <VisualControl
        key={model.id + ':' + group}
        kind={model.kind}
        role={model.role}
        controls={shown}
        disabled={disabled}
        onControl={(k, v) => adjust({ [k]: v })}
        onCommit={(values) => adjust(Object.fromEntries(values))}
        singleAxisLabel={(label) => 'Graph · ' + label}
        className="rounded-lg border border-border bg-background px-4 py-2"
      />
      {groups > 1 && (
        <div className="flex items-center justify-between text-xs">
          <Button
            size="sm"
            variant="ghost"
            disabled={!group}
            onClick={() => setPage(group - 1)}
          >
            Previous
          </Button>
          {group + 1} / {groups}
          <Button
            size="sm"
            variant="ghost"
            disabled={group === groups - 1}
            onClick={() => setPage(group + 1)}
          >
            Next
          </Button>
        </div>
      )}
    </div>
  );
}
