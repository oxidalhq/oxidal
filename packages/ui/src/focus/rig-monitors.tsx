import { EdgeLanes } from '../patterns/edge-lanes';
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
  const { input, output, cpu, dsp } = previewLevels;
  const db = (n: number) => String(n).replace('-', '−') + ' dBFS';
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
        playing
        figureBackdrop
        figuresFrom={0}
        input={{
          level: input,
          peak: -12,
          figures: [
            {
              label: 'Input',
              value: db(input),
              active: true,
              onOpen: levels,
              title: 'Input levels',
            },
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
          figures: [
            {
              label: 'Output',
              value: muted ? 'Muted' : db(output),
              active: true,
              attention: muted,
              onOpen: levels,
              title: 'Output level and Venue EQ',
            },
            {
              label: 'CPU',
              value: cpu + '%',
              active: true,
              onOpen: diagnostics,
              title: 'Processor history',
            },
            {
              label: 'DSP',
              value: dsp + '%',
              active: true,
              onOpen: diagnostics,
              title: 'Audio processing history',
            },
          ],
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
