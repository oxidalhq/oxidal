// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { type ReactNode, useState } from 'react';
import { expect, within } from 'storybook/test';

import '../../web/src/features/rig/focus.css';
import { FocusCapture } from '../../web/src/features/rig/FocusCapture';
import { FocusEffect } from '../../web/src/features/rig/FocusEffect';
import { FocusRouting } from '../../web/src/features/rig/FocusRouting';
import type { RigViewProps } from '../../web/src/features/rig/useMixedRigSession';

const none = () => {};

function Panel({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="grid min-h-dvh content-end p-3">
      <section
        aria-label={name + ' editor'}
        className="mx-auto w-full max-w-3xl rounded-xl border border-border bg-card p-3"
      >
        {children}
      </section>
    </div>
  );
}

const start = { time: 375, feedback: 42, mix: 28, tone: 60 };

function EchoPanel() {
  const [values, setValues] = useState<Record<string, number>>(start);
  const setting = (id: string, label: string, max: number, unit: string) => ({
    id,
    label,
    value: values[id]!,
    min: id === 'time' ? 20 : 0,
    max,
    step: id === 'time' ? 1 : max / 1000,
    unit,
  });
  return (
    <Panel name="Echo">
      <FocusEffect
        label="Echo"
        role="delay"
        on
        disabled={false}
        controls={[
          setting('time', 'Time', 4000, 'ms'),
          setting('feedback', 'Feedback', 110, '%'),
          setting('mix', 'Mix', 100, '%'),
          setting('tone', 'Tone', 100, '%'),
        ]}
        saved={start}
        credit={null}
        power={null}
        onChange={(id, value) => setValues((v) => ({ ...v, [id]: value }))}
        onAll={none}
        onRouting={none}
      />
    </Panel>
  );
}

const names = {
  inputGain: 'Input gain',
  outputGain: 'Output gain',
  mix: 'Mix',
};
const opening = { inputGain: 0.5, outputGain: 0.5, mix: 1 };
const target = (name: string) => ({
  kind: 'native' as const,
  node: 'amp',
  parameter: 'block:amp:' + name,
});

function AmpPanel() {
  const [values, setValues] = useState<Record<string, number>>(opening);
  const ids = Object.keys(names) as (keyof typeof names)[];
  const session = {
    rig: { command: none, current: { current: null } },
    vm: {
      state: { control: null },
      selected: { id: 'amp', kind: 'tone3000' },
      eqBlock: { block_id: 'amp' },
      visibleControls: ids.map((id) => ({
        target: target(id),
        saved: opening[id],
      })),
      selectedToneId: null,
      selectedCapture: null,
    },
  } as unknown as RigViewProps;
  return (
    <Panel name="Amp">
      <FocusCapture
        {...session}
        label="Studio amp"
        source={undefined}
        controls={ids.map((id) => ({
          id: JSON.stringify(target(id)),
          label: names[id],
          value: values[id]!,
          min: 0,
          max: 1,
          step: 0.001,
        }))}
        disabled={false}
        busy={false}
        power={null}
        visual={null}
        irStereo={null}
        onChange={(id, value) => {
          const name = ids.find((n) => JSON.stringify(target(n)) === id);
          if (name) setValues((v) => ({ ...v, [name]: value }));
        }}
        onAll={none}
        onRouting={none}
      />
    </Panel>
  );
}

const meta = {
  title: 'Focus/Rig/App block panel',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;
export default meta;

/** The product app's effect panel, without audio. */
export const Echo: StoryObj<typeof meta> = {
  render: () => <EchoPanel />,
  play: async ({ canvasElement, userEvent }) => {
    const time = within(canvasElement).getByRole('slider', {
      name: 'Echo Time',
    });
    time.focus();
    await userEvent.keyboard('{ArrowRight}');
    await expect(time).toHaveAttribute('aria-valuetext', '376 ms');
    // A double-click goes back to the saved value.
    await userEvent.dblClick(
      time.querySelector('[data-slot="knob-hit-area"]')!,
    );
    await expect(time).toHaveAttribute('aria-valuetext', '375 ms');
  },
};

/** The product app's amp capture panel, in dB and percent. */
export const Amp: StoryObj<typeof meta> = {
  render: () => <AmpPanel />,
  play: async ({ canvasElement, userEvent }) => {
    const input = within(canvasElement).getByRole('slider', {
      name: 'Studio amp Input gain',
    });
    input.focus();
    await userEvent.keyboard('{ArrowRight}');
    await expect(input).toHaveAttribute('aria-valuetext', '0.1 dB');
  },
};

const mergeAt = (side: string, port: number) => ({
  kind: 'merge' as const,
  node: `merge-${side}`,
  port,
});

function RoutingPanel() {
  const [path, setPath] = useState(1);
  const [gains, setGains] = useState<Record<string, number>>({});
  const session = {
    rig: {
      shift: none,
      shiftPath: (_: string, step: number) => setPath((p) => p + step),
      setPathSides: (sides: [ReturnType<typeof mergeAt>, number][]) => {
        setGains((g) => ({
          ...g,
          ...Object.fromEntries(
            sides.map(([at, value]) => [at.node + at.port, value]),
          ),
        }));
        return Promise.resolve();
      },
      editChain: none,
      setCanvasChoice: none,
      deleteBlock: none,
    },
    vm: {
      editable: true,
      running: true,
      fullRoute: [
        {
          split: 'split',
          merge: 'merge',
          branches: [0, 1, 2].map((p) => (p === path ? ['echo'] : [])),
        },
      ],
      place: { first: false, last: false },
      selected: { id: 'echo', kind: 'lv2' },
      selectedSpot: {
        index: 0,
        length: 1,
        owners: [{ split: 'split', path, paths: 3 }],
      },
      selectedView: { block: { kind: 'delay' }, label: 'Echo' },
      state: {
        control: {
          controls: [0, 1, 2].flatMap((port) =>
            ['left', 'right'].map((side) => {
              const at = mergeAt(side, port);
              return {
                target: at,
                value: gains[at.node + port] ?? [1, 0.7, 0.4][port],
                minimum: -4,
                maximum: 4,
              };
            }),
          ),
        },
      },
    },
  } as unknown as RigViewProps;
  return (
    <Panel name="Echo">
      <FocusRouting {...session} onDone={none} />
    </Panel>
  );
}

/** Routing takes the place of the knobs, so the rig above stays in view. */
export const Routing: StoryObj = {
  render: () => <RoutingPanel />,
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    const own = () => canvasElement.querySelector('[aria-current]');
    await expect(own()).toHaveAccessibleName('Path 2 mix');
    await userEvent.click(
      canvas.getByRole('button', { name: 'Move Echo to the path below' }),
    );
    await expect(own()).toHaveAccessibleName('Path 3 mix');
    const level = canvas.getByRole('slider', { name: 'Path 1 level' });
    level.focus();
    await userEvent.keyboard('{ArrowLeft}');
    await expect(level).toHaveAttribute('aria-valuetext', '-0.5 dB');
    const pan = canvas.getByRole('slider', { name: 'Path 1 pan' });
    pan.focus();
    await userEvent.keyboard('{Home}');
    await expect(pan).toHaveAttribute('aria-valuetext', '100% left');
    await expect(level).toHaveAttribute('aria-valuetext', '-0.5 dB');
    // Every path fits the panel's width.
    await expect(
      canvasElement.ownerDocument.body.scrollWidth,
    ).toBeLessThanOrEqual(window.innerWidth);
  },
};
