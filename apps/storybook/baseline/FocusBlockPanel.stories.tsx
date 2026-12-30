// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { type ReactNode, useState } from 'react';
import { expect, screen, spyOn, within } from 'storybook/test';

import { Switch } from '@oxidal/design-system/components/switch';
import { effectSummary } from '@oxidal/design-system/lib/effect-summary';
import { BlockPower } from '@oxidal/design-system/widgets/block-panel-groups';

import '../../web/src/features/rig/focus.css';
import { FocusCapture } from '../../web/src/features/rig/FocusCapture';
import { FocusEffect } from '../../web/src/features/rig/FocusEffect';
import { FocusRouting } from '../../web/src/features/rig/FocusRouting';
import { KnobScope } from '../../web/src/features/rig/KnobScope';
import type { RigViewProps } from '../../web/src/features/rig/useMixedRigSession';
import { forgetPacks } from '../../web/src/features/rig/usePackModels';

const none = () => {};

function Panel({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="grid min-h-dvh content-end p-3">
      <section
        aria-label={name + ' editor'}
        className="mx-auto w-full max-w-3xl rounded-xl border border-border bg-card px-3 pb-3"
      >
        {children}
      </section>
    </div>
  );
}

function Power({ name }: { name: string }) {
  const [on, setOn] = useState(true);
  return (
    <BlockPower on={on}>
      <Switch aria-label={name + ' on'} checked={on} onCheckedChange={setOn} />
    </BlockPower>
  );
}

type Knobs = { label: string; own: boolean }[];

/** Which scenes a turned knob changes, as the app shows it. */
function Scope({
  knobs,
  held = 1,
  capture,
}: {
  knobs: Knobs;
  held?: number;
  capture?: boolean;
}) {
  const [scope, setScope] = useState<'scene' | 'preset'>('scene');
  const scene = (id: string, name: string) => ({
    id,
    name,
    controls: Array.from({ length: held }, (_, i) => ({
      node: 'block' + i,
      symbol: 'gain',
      value: 0,
    })),
  });
  const scenes = [scene('verse', 'Verse'), scene('chorus', 'Chorus')];
  const session = {
    rig: { knobScope: scope, setKnobScope: setScope },
    vm: {
      state: { control: { scenes: { scenes } } },
      soundingScene: scenes[1],
    },
  } as unknown as RigViewProps;
  return (
    <KnobScope
      {...session}
      knobs={knobs}
      capture={capture}
      onEditScenes={none}
    />
  );
}
const own = (...labels: string[]): Knobs =>
  labels.map((label) => ({ label, own: true }));
const shared = (...labels: string[]): Knobs =>
  labels.map((label) => ({ label, own: false }));

const echoSummary = effectSummary({ uri: 'urn:oxidal:plugin:echo#stereo' });

const start = { time: 375, feedback: 42, mix: 28, tone: 60 };

function EchoPanel({
  loading = false,
  scope,
}: {
  loading?: boolean;
  scope?: ReactNode;
}) {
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
        loading={loading}
        controls={[
          setting('time', 'Time', 4000, 'ms'),
          setting('feedback', 'Feedback', 110, '%'),
          setting('mix', 'Mix', 100, '%'),
          setting('tone', 'Tone', 100, '%'),
        ]}
        saved={start}
        category="Delay"
        summary={echoSummary}
        glyph="delay"
        source={{
          kind: 'oxidal',
          title: 'Oxidal Echo',
          crate: 'oxidal-echo',
          licence: 'AGPL-3.0',
          repo: 'https://github.com/oxidalhq/oxidal',
        }}
        power={<Power name="Echo" />}
        scope={scope}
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

function AmpPanel({
  tone = false,
  matched,
  scope,
}: {
  tone?: boolean;
  /** One capture with a stored level: Match original drive, on or off. */
  matched?: boolean;
  scope?: ReactNode;
}) {
  const [values, setValues] = useState<Record<string, number>>(opening);
  const [on, setOn] = useState(!!matched);
  const ids = Object.keys(names) as (keyof typeof names)[];
  const session = {
    rig: {
      current: { current: { control: { session: 's', revision: 1 } } },
      command: () => {
        setOn((v) => !v);
        return Promise.resolve(true);
      },
    },
    vm: {
      state: {
        control:
          matched != null
            ? {
                session: 's',
                controls: [],
                authoring: [
                  {
                    node: 'amp',
                    status: {
                      layout: {
                        left: [{ id: 'amp', insert: false, input_dbu: 13.4 }],
                        right: [],
                      },
                      settings: [
                        { target: 'calibrateInput', value: on ? 1 : 0 },
                        { target: 'inputCalibrationLevel', value: 0.6 },
                      ],
                    },
                  },
                ],
              }
            : tone
              ? { controls: [] }
              : null,
      },
      selected: { id: 'amp', kind: 'tone3000' },
      eqBlock: { block_id: 'amp' },
      visibleControls: ids.map((id) => ({
        target: target(id),
        saved: opening[id],
      })),
      selectedToneId: tone ? 42 : null,
      selectedCapture: tone
        ? { id: 'amp', model_id: 0, active_model: null, variants: [] }
        : null,
    },
  } as unknown as RigViewProps;
  return (
    <Panel name="Amp">
      <FocusCapture
        {...session}
        label="Studio amp"
        source={
          tone
            ? {
                kind: 'tone3000',
                title: 'Morning Glory V4',
                creator: { name: 'Sample creator', username: 'sample' },
                licence: 'TONE3000 license',
                page: 'https://www.tone3000.com/',
                gear: 'Pedal',
                format: 'NAM',
                models: variations.length,
                onDevice: 1,
              }
            : undefined
        }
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
        power={<Power name="Studio amp" />}
        scope={scope}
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

/** One capture that stores its level can be driven as it was recorded. */
export const MatchOriginalDrive: StoryObj<typeof meta> = {
  render: () => <AmpPanel matched={false} />,
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    const control = canvas.getByRole('switch', {
      name: /^Match original drive/,
    });
    await expect(control).not.toBeChecked();
    await userEvent.click(control);
    await expect(control).toBeChecked();
    await expect(canvas.getByText(/−1\.4 dB into this capture/)).toBeVisible();
  },
};

/** In a preset with scenes, a turned knob belongs to the playing scene. */
export const KnobsInAScene: StoryObj<typeof meta> = {
  render: () => (
    <EchoPanel
      scope={<Scope knobs={own('Time', 'Feedback', 'Mix', 'Tone')} />}
    />
  ),
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', { name: /^Changes: Chorus only/ }),
    );
    await userEvent.click(
      await screen.findByRole('radio', { name: 'All scenes' }),
    );
    await expect(
      await canvas.findByRole('button', { name: /^Changes: all scenes/ }),
    ).toBeVisible();
  },
};

/** An amp's own controls are shared; a scene can hold its levels. */
export const AmpInAScene: StoryObj<typeof meta> = {
  render: () => (
    <AmpPanel
      scope={
        <Scope
          capture
          knobs={[
            ...own('Input gain', 'Output gain', 'Mix'),
            ...shared('Normalize'),
          ]}
        />
      }
    />
  ),
};

/** The scenes hold all the knobs they can, so these stay shared. */
export const ScenesFull: StoryObj<typeof meta> = {
  render: () => (
    <EchoPanel
      scope={
        <Scope held={32} knobs={shared('Time', 'Feedback', 'Mix', 'Tone')} />
      }
    />
  ),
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

/** An effect waiting for its plugin's names and ranges: the places are held. */
export const Loading: StoryObj<typeof meta> = {
  render: () => <EchoPanel loading />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Loading Echo')).toBeInTheDocument();
    await expect(canvas.queryByRole('slider')).toBeNull();
    await expect(canvas.getByRole('button', { name: 'Routing' })).toBeVisible();
  },
};

const variations = [
  'Red G2',
  'Red G12',
  'Red G3',
  'Red G9',
  'Blue G2',
  'Blue G9',
  'Green G3',
  'Green G9',
];

/** A TONE3000 block. Its other models arrive four seconds after it opens. */
export const VariationsLoading: StoryObj<typeof meta> = {
  beforeEach: () => {
    forgetPacks();
    const fetch = window.fetch.bind(window);
    const mock = spyOn(window, 'fetch').mockImplementation(
      async (input, init) => {
        const url = String(input instanceof Request ? input.url : input);
        if (url.includes('/tone3000/models')) {
          await new Promise((done) => setTimeout(done, 4000));
          return Response.json({
            data: variations.map((name, id) => ({
              id,
              name: `Morning Glory ${name}`,
              tone_id: 42,
              architecture_version: '2',
            })),
            page: 1,
            page_size: 10,
            total: variations.length,
            total_pages: 1,
          });
        }
        if (url.includes('/api/v1/')) return Response.json({ data: [] });
        return fetch(input, init);
      },
    );
    return () => mock.mockRestore();
  },
  render: () => <AmpPanel tone />,
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    const panel = canvas.getByRole('region', { name: 'Amp editor' });
    const height = panel.getBoundingClientRect().height;
    await userEvent.click(canvas.getByRole('button', { name: /^Model / }));
    const list = within(
      await screen.findByRole('dialog', { name: 'Models in this tone' }),
    );
    await expect(list.getByText('Loading from TONE3000…')).toBeVisible();
    await list.findByRole(
      'button',
      { name: /Morning Glory Red G9/ },
      { timeout: 10000 },
    );
    // The list opens over the form, so the form never changes height.
    await expect(
      Math.abs(panel.getBoundingClientRect().height - height),
    ).toBeLessThan(1);
  },
};

const makerText =
  'An example plug-in that repeats what you play. Time sets the gap between repeats, and Feedback sets how many you hear.\n\nTurn Tone down to darken each repeat, or raise Mix to hear more of the effect.';

/** Another maker's plug-in: its own words, shortened, with the rest on hover or tap. */
export const MakerDescription: StoryObj = {
  render: () => (
    <Panel name="Example Delay">
      <FocusEffect
        label="Example Delay"
        role="delay"
        on
        disabled={false}
        controls={[
          { id: 'mix', label: 'Mix', value: 28, min: 0, max: 100, step: 1 },
        ]}
        saved={{ mix: 28 }}
        category="Delay"
        summary={effectSummary({
          uri: 'https://example.org/delay',
          comment: makerText,
        })}
        glyph="delay"
        power={<Power name="Example Delay" />}
        onChange={none}
        onAll={none}
        onRouting={none}
      />
    </Panel>
  ),
  play: async ({ canvasElement, userEvent }) => {
    const line = within(canvasElement).getByRole('button', {
      name: /^An example plug-in/,
    });
    await userEvent.click(line);
    const all = await within(document.body).findByRole('dialog', {
      name: 'Full description',
    });
    await expect(all).toHaveTextContent('Turn Tone down');
  },
};

/** An effect whose settings are switches and lists keeps the same panel. */
export const NoKnobs: StoryObj = {
  render: () => (
    <Panel name="Moment">
      <FocusEffect
        label="Moment"
        on
        disabled={false}
        controls={[]}
        saved={{}}
        category="Effect"
        glyph="pedal"
        power={<Power name="Moment" />}
        onChange={none}
        onAll={none}
        onRouting={none}
      />
    </Panel>
  ),
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/^No knobs to show here/)).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'All controls' }),
    ).toBeVisible();
    await userEvent.click(canvas.getByRole('switch', { name: 'Moment on' }));
    await expect(canvas.getByText('Bypassed')).toBeVisible();
  },
};
