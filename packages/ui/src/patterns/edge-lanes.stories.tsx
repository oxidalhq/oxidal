// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { Button } from '../components/ui/button';
import { GuitarSelector } from '../widgets/guitar-selector';
import { OutputLevelControl } from '../widgets/output-level-control';
import { type EdgeFigure, EdgeLanes } from './edge-lanes';

/**
 * The lanes along the chain's edges: IN on the left (the guitar, input peak,
 * calibration, the foot controller), OUT on the right (the output level,
 * output peak, DSP, CPU, temperature, xruns and clips). Active signal and
 * processing come forward; idle readings remain quiet, and pressure or heat
 * lights up in oxide. The figures step aside when the lanes are too narrow.
 */
const meta: Meta = {
  id: 'patterns-edge-lanes',
  title: 'Classic/Workspace/Edge lanes',
  parameters: { layout: 'fullscreen' },
};
export default meta;

const GUITARS = [
  { id: 'telecaster', name: 'Telecaster', trim_db: -6 },
  { id: 'les-paul', name: 'Les Paul', trim_db: -9 },
];

function Lanes({
  inputLevel,
  outputLevel,
  playing = true,
  stopped = false,
  attention = false,
  heavy = false,
  width,
}: {
  inputLevel: number | null;
  outputLevel: number | null;
  playing?: boolean;
  stopped?: boolean;
  attention?: boolean;
  /** The rig is over what the device carries: the Load estimate shows. */
  heavy?: boolean;
  width?: number;
}) {
  const [guitar, setGuitar] = useState('telecaster');
  const [level, setLevel] = useState(-6);
  const [mono, setMono] = useState(false);
  const signal = inputLevel != null && inputLevel > -50;
  const output = outputLevel != null && outputLevel > -50;
  const left: EdgeFigure[] = [
    {
      label: 'Input',
      value: signal ? '−12 dBFS' : '−84 dBFS',
      active: signal,
      light: signal ? 'on' : 'off',
    },
    attention
      ? { label: 'Calibration', value: 'Not set', attention: true }
      : { label: 'Calibrated', value: '−12 dBu' },
    {
      label: 'MIDI',
      value: 'Chocolate',
      light: 'on',
      title: 'Chocolate connected. Open Settings › MIDI',
      onOpen: () => undefined,
    },
  ];
  const right: EdgeFigure[] = [
    {
      label: 'Output',
      value: output ? '−8 dBFS' : '−84 dBFS',
      active: output,
      light: output ? 'on' : 'off',
    },
    ...(heavy
      ? [
          {
            label: 'Load',
            value: '2.5×',
            attention: true,
            stays: true,
            title:
              'About 30 TONE3000 blocks play at once. This device carries about 12 at 64 frames.',
          },
        ]
      : []),
    {
      label: 'DSP',
      value: attention ? '86%' : '31%',
      active: signal || output,
      attention,
    },
    { label: 'CPU', value: '18%', active: signal || output },
    {
      label: 'Temp',
      value: attention ? '78 °C' : '53 °C',
      attention,
    },
    { label: 'Xruns', value: '0' },
    { label: 'Clips', value: '0' },
  ];
  return (
    <div
      className="relative h-[28rem] border-b border-border bg-background"
      style={width ? { maxWidth: width, width: '100%' } : undefined}
    >
      <EdgeLanes
        stopped={stopped}
        playing={playing}
        input={{
          level: inputLevel,
          peak: inputLevel == null ? null : inputLevel + 4,
          figures: left,
          control: (
            <GuitarSelector
              guitars={GUITARS}
              active={guitar}
              onSelect={setGuitar}
            />
          ),
        }}
        output={{
          level: outputLevel,
          peak: outputLevel == null ? null : outputLevel + 3,
          figures: right,
          control: (
            <OutputLevelControl
              levelDb={level}
              onLevel={setLevel}
              mono={mono}
              onMono={setMono}
              boost={
                <Button size="sm" variant="outline">
                  Boost +0.0 dB
                </Button>
              }
            />
          ),
        }}
      />
    </div>
  );
}

export const Playing: StoryObj = {
  name: 'Playing: signal and processing light up',
  render: () => <Lanes inputLevel={-16} outputLevel={-10} />,
};

export const Silent: StoryObj = {
  name: 'Silent: meters rest at 60 %',
  render: () => <Lanes inputLevel={null} outputLevel={null} playing={false} />,
};

export const Attention: StoryObj = {
  name: 'Needs attention: calibration, DSP and temperature light up',
  render: () => <Lanes inputLevel={-16} outputLevel={-10} attention />,
};

export const Narrow: StoryObj = {
  name: 'Narrow: the figures step aside',
  render: () => <Lanes inputLevel={-16} outputLevel={-10} width={760} />,
};

export const Stopped: StoryObj = {
  name: 'Audio stopped',
  render: () => <Lanes inputLevel={null} outputLevel={null} stopped />,
};

export const StoppedHeavy: StoryObj = {
  name: 'Audio stopped, rig over the guide',
  render: () => <Lanes inputLevel={null} outputLevel={null} stopped heavy />,
};
