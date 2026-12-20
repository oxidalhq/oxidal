import { useSideLabels } from '../lib/rig-preferences';
import { EdgeLanes } from '../patterns/edge-lanes';
import { rigFigures } from '../patterns/rig-figures';
import { GUITARS } from '../screens/fixtures';
import { Meter } from '../widgets/meter';
import { type Block, previewLevels, sizeLabel } from './rig-model';
import type { Tool } from './workspace-tools';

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
  const { percent } = useSideLabels();
  const { input, output, cpu, dsp } = previewLevels;
  const { left, right } = rigFigures(input, muted ? -60 : output, {
    muted,
    sceneName: 'Lead',
    offset: 1.5,
    presetXruns: 0,
    readings: { cpu, dsp: { p95: dsp / 100, peak: dsp / 100 }, xruns: 0 },
    timing: { over: false, text: `${(dsp / 50).toFixed(2)} / 2.00 ms` },
  });
  const levels = () => launch('Levels');
  const diagnostics = () => launch('Diagnostics');
  const guitars = () => launch('Guitars');
  if (compact)
    return (
      <div
        className="rf-monitor-strip"
        role="group"
        aria-label="Signal and processing"
      >
        <button onClick={guitars} title="Guitar profiles">
          <Meter size="sm" label="In" value={input} />
        </button>
        <button onClick={diagnostics} title="Diagnostics">
          <span>CPU {cpu}%</span>
          <span>DSP {dsp}%</span>
        </button>
        <button onClick={levels} title="Output levels">
          <Meter
            size="sm"
            label={muted ? 'Muted' : 'Out'}
            value={muted ? -60 : output}
          />
        </button>
      </div>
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
      <EdgeLanes
        figureScale={percent / 100}
        playing
        figureBackdrop
        figuresFrom={0}
        input={{
          level: input,
          peak: -12,
          figures: [
            ...left.map((f) =>
              f.label === 'Input'
                ? { ...f, onOpen: levels, title: 'Input levels' }
                : f,
            ),
            {
              label: 'Guitar',
              value: GUITARS[0]!.name,
              active: true,
              onOpen: guitars,
              title: 'Guitar profiles',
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
          figures: right.map((f) => ({
            ...f,
            onOpen: f.label === 'Output' ? levels : diagnostics,
            title:
              f.title ??
              (f.label === 'Output'
                ? 'Output level and Venue EQ'
                : 'Processor history'),
          })),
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
