// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useContext } from 'react';

import { useSideLabels } from '../lib/rig-preferences';
import { CompactRig } from '../patterns/compact-rig';
import { EdgeLanes } from '../patterns/edge-lanes';
import { matchFigure, rigFigures } from '../patterns/rig-figures';
import { usePerformancePreview } from '../patterns/rig-performance.demo';
import { KnobView } from './knob-view';
import { SimulatedMeter } from './meter-audiocn.demo';
import { type Block, previewLevels, sizeLabel } from './rig-model';
import type { Tool } from './workspace-tools';

/** @see docs/interface.md */
export function RigMonitors({
  muted,
  selected,
  compact,
  launch,
}: {
  muted: boolean;
  selected?: Block;
  compact: boolean;
  launch: (t: Tool, id?: string) => void;
}) {
  const audiocn = useContext(KnobView) !== null;
  const { percent } = useSideLabels();
  const { input, output, cpu, dsp } = previewLevels;
  const { left, right } = rigFigures(input, muted ? -60 : output, {
    muted,
    sceneName: 'Lead',
    offset: 1.5,
    presetXruns: 0,
    readings: {
      cpu,
      temperature: 52,
      ram: { used: 38, total: 100 },
      clips: 0,
      dsp: { p95: dsp / 100, peak: dsp / 100 },
      xruns: 0,
    },
    timing: { over: false, text: `${(dsp / 50).toFixed(2)} / 2.00 ms` },
  });
  right.splice(
    1,
    0,
    matchFigure({ reading: { lufs: -19.5, offset_db: -5.5 }, factory: true }),
  );
  const levels = () => launch('Levels');
  const diagnostics = () => launch('Diagnostics');
  const performance = usePerformancePreview(96, diagnostics);
  right.splice(2, 0, ...performance.figures);
  const guitars = () => launch('Guitars');
  if (compact)
    return (
      <CompactRig
        className="rf-monitor-strip"
        input={[input]}
        output={[output]}
        cpu={cpu}
        dsp={dsp}
        muted={muted}
        guitar={guitars}
        levels={levels}
        processing={diagnostics}
      />
    );
  const tone = selected?.gear.tone;
  const creator = tone?.creator.username
    ? '@' + tone.creator.username
    : tone?.creator.name;
  const maker = creator ?? selected?.gear.maker;
  const status =
    selected?.namSize !== undefined
      ? 'A2 · ' + sizeLabel(selected.namSize)
      : (selected?.mode ?? tone?.format ?? selected?.category);
  return (
    <div className="rf-monitor-lanes">
      {performance.sheet}
      <EdgeLanes
        figureScale={percent / 100}
        playing
        figureBackdrop
        figuresFrom={0}
        input={{
          level: input,
          peak: -12,
          meter: audiocn ? (
            <SimulatedMeter label="In" level={-12} />
          ) : undefined,
          figures: [
            ...left.map((f) =>
              f.label === 'Input'
                ? { ...f, onOpen: levels, title: 'Input levels' }
                : { ...f, onOpen: diagnostics },
            ),
            {
              label: 'Load',
              value: '3 blocks',
              title: 'Three TONE3000 blocks play together.',
            },
            {
              label: 'MIDI',
              value: 'STD 10',
              active: true,
              light: 'on',
              onOpen: () => launch('MIDI'),
              title: 'MIDI Captain STD 10 · MIDI settings',
            },
          ],
        }}
        output={{
          level: muted ? -60 : output,
          peak: muted ? null : -3.2,
          meter: audiocn ? (
            <SimulatedMeter label="Out" level={-3.2} muted={muted} />
          ) : undefined,
          figures: right.map((f) =>
            f.label === 'Output'
              ? { ...f, onOpen: levels }
              : f.label === 'Xruns'
                ? { ...f, onOpen: diagnostics }
                : f,
          ),
        }}
      />
      {selected && maker && (
        <button
          className="rf-context rf-left"
          onClick={() =>
            launch(tone ? 'Tone details' : 'All controls', selected.id)
          }
        >
          <small>{tone ? 'Creator' : 'Maker'}</small>
          <span>{maker}</span>
        </button>
      )}
      {selected && status && (
        <button
          className="rf-context rf-right"
          onClick={() =>
            launch(
              selected.namSize !== undefined
                ? 'Preset settings'
                : 'All controls',
              selected.id,
            )
          }
        >
          <small>
            {selected.namSize !== undefined
              ? 'NAM size'
              : selected.mode
                ? 'Mode'
                : 'Type'}
          </small>
          <span>{status}</span>
        </button>
      )}
    </div>
  );
}
