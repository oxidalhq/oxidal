// SPDX-FileCopyrightText: 2027 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  type ComponentProps,
  type CSSProperties,
  useEffect,
  useId,
  useState,
  useSyncExternalStore,
} from 'react';
import { expect, userEvent, within } from 'storybook/test';

import { Button } from '../components/ui/button';
import {
  type BlockStyle,
  setBlockStyle,
  useBlockStyle,
} from '../lib/block-style';
import { type Gear, type GearLook, MAKER_LOOK, SIZE } from '../lib/gear';
import { BlockGlyph } from './block-glyph';
import { BlockStyleMenu as StyleChoice } from './block-style-menu';
import { FocusCard } from './focus-card';
import { GearShape } from './gear-shape';

const LOOKS: { look: GearLook; name: string; idea: string }[] = [
  {
    look: 'real',
    name: 'Real gear, for TONE3000 captures',
    idea: "The author's picture in full colour. The gear wears its colours.",
  },
  {
    look: 'ink',
    name: 'Ink, for e-paper',
    idea: "Oxidal's setup drawings. The picture is printed on in one ink.",
  },
  {
    look: 'oxide',
    name: "Living oxide, for Oxidal's effects",
    idea: 'Bare metals that oxidise the harder they are driven, each in its own colour.',
  },
  {
    look: 'plain',
    name: 'Brushed metal, for LV2 plug-ins',
    idea: 'Plain metal with an LV2 stencil.',
  },
];

/** Drawn stand-ins for photos, so no product or author's work is copied. */
const TWEED = '/examples/gear-combo.svg';
const RED = '/examples/gear-head.svg';
const SILVER = '/examples/gear-cab.svg';
const HALL = '/examples/gear-room.svg';
const RACK = '/examples/gear-rack.svg';
const PEDAL = '/examples/gear-pedal.svg';

/** Knob positions and their readings, from the same values. */
const set = (values: Record<string, number>) => ({
  knobs: Object.values(values),
  readings: Object.entries(values).map(
    ([name, at]) => name + ' ' + (at * 10).toFixed(1),
  ),
});

/** A four-path rig, with and without pictures. */
const paths = (art?: string): Gear[][] => [
  [
    {
      kind: 'rig',
      name: '1997 boutique combo, edge of breakup',
      art: art ?? TWEED,
      drive: 0.45,
      ...set({ Gain: 0.6, Bass: 0.5, Mid: 0.7, Treble: 0.4 }),
    },
    {
      kind: 'pedal',
      name: 'Motion (Stereo)',
      maker: 'oxidal',
      drive: 0.15,
      ...set({ Rate: 0.4, Depth: 0.6, Mix: 0.5 }),
    },
  ],
  [
    {
      kind: 'pedal',
      name: 'Filter (Stereo)',
      metal: 'brass',
      maker: 'oxidal',
      ...set({ Cutoff: 0.3, Resonance: 0.8, Drive: 0.5, Mix: 0.6 }),
      drive: 0.1,
    },
    {
      kind: 'treadle',
      name: 'Wah',
      maker: 'oxidal',
      ...set({ Position: 0.8 }),
      drive: 0.3,
    },
  ],
  [
    {
      kind: 'amp',
      name: 'High gain head, red channel',
      art: art ?? RED,
      drive: 0.95,
      ...set({ Gain: 0.9, Bass: 0.6, Mid: 0.35, Treble: 0.7, Level: 0.5 }),
    },
    { kind: 'cab', name: 'Oversized 4×12', drive: 0.3 },
    {
      kind: 'rack',
      name: 'Studio compressor',
      art: art ?? RACK,
      drive: 0.2,
      ...set({ Input: 0.5, Output: 0.6, Mix: 0.8 }),
    },
  ],
  [
    {
      kind: 'amp',
      name: 'Small tweed head',
      drive: 0.6,
      ...set({ Gain: 0.6, Bass: 0.5, Mid: 0.4, Treble: 0.5, Level: 0.7 }),
    },
    { kind: 'cab', name: 'Open back 4×12', art: art ?? SILVER, drive: 0.2 },
    {
      kind: 'pedal',
      name: 'Plate reverb',
      maker: 'lv2',
      metal: 'steel',
      on: false,
      drive: 0.1,
      ...set({ Decay: 0.4, Tone: 0.6, Mix: 0.3 }),
    },
  ],
];

const SLOT = 226;
const LANE = 242;
const LEFT = 96;

/** The samples are TONE3000 captures unless they say otherwise. */
const Shape = ({ gear, ...props }: ComponentProps<typeof GearShape>) => (
  <GearShape {...props} gear={{ maker: 'tone3000', ...gear }} />
);

const lookOf = (gear: Gear) => MAKER_LOOK[gear.maker ?? 'tone3000'];

const KIND_NAMES = {
  amp: 'Amp',
  cab: 'Cab',
  rig: 'Full rig',
  pedal: 'Effect',
  treadle: 'Wah',
  rack: 'Outboard',
  room: 'Space',
  experiment: 'Experimental',
} as const;
const GLYPHS = {
  amp: 'amp',
  cab: 'cab',
  rig: 'rig',
  pedal: 'chorus',
  treadle: 'wah',
  rack: 'rack',
  room: 'space',
  experiment: 'synth',
} as const;

/** Today's block, with or without its picture. */
function PlainBlock({ gear }: { gear: Gear }) {
  return (
    <FocusCard
      name={gear.name}
      category={KIND_NAMES[gear.kind]}
      enabled={gear.on !== false}
      icon={<BlockGlyph glyph={GLYPHS[gear.kind]} />}
      brand={gear.maker ?? 'tone3000'}
      photo={gear.art}
      drawing={gear.art ? undefined : GLYPHS[gear.kind]}
      art={
        gear.kind === 'treadle'
          ? 'wah'
          : gear.name.startsWith('Motion')
            ? 'motion'
            : gear.name.startsWith('Filter')
              ? 'filter'
              : undefined
      }
      pin={-1}
    />
  );
}

/** The selected block's values in words, because a knob only points. */
const CARD = { w: 186, h: 112 };

function Rig({
  look,
  art,
  style = 'gear',
}: {
  /** One look for everything. Without one, each maker has its own. */
  look?: GearLook;
  art?: string;
  style?: BlockStyle;
}) {
  const [picked, pick] = useState('High gain head, red channel');
  const lanes = paths(art);
  const y = (lane: number) => 104 + lane * LANE;
  const middle = (y(0) + y(lanes.length - 1)) / 2;
  const end = LEFT + SLOT * 3 + 24;
  const arrow = useId();
  return (
    <div
      role="group"
      aria-label="Example rig"
      // Keyboard users can scroll a wide rig on a narrow screen.
      tabIndex={0}
      className="focus-rig overflow-x-auto"
      style={{
        backgroundImage:
          'radial-gradient(color-mix(in srgb, var(--foreground) 14%, transparent) 1px, transparent 1px)',
        backgroundSize: '20px 20px',
      }}
    >
      <div
        className="focus-stage relative"
        style={
          {
            width: end + 70,
            height: lanes.length * LANE,
            '--rf-card-width': CARD.w + 'px',
            '--rf-card-height': CARD.h + 'px',
          } as CSSProperties
        }
      >
        <svg
          aria-hidden="true"
          className="absolute inset-0 size-full"
          fill="none"
          stroke="var(--color-muted-foreground)"
          strokeWidth={1.25}
          strokeDasharray="5 5"
          strokeOpacity={look === 'ink' ? 1 : 0.5}
        >
          <defs>
            <marker
              id={arrow}
              viewBox="0 0 8 8"
              refX="7"
              refY="4"
              markerWidth="8"
              markerHeight="8"
              markerUnits="userSpaceOnUse"
              orient="auto"
            >
              <path
                d="M1 1L7 4L1 7"
                stroke="var(--color-muted-foreground)"
                strokeWidth="1.25"
                strokeDasharray="none"
              />
            </marker>
          </defs>
          <path d={`M0 ${middle}H30`} />
          {lanes.map((lane, i) => {
            const width = (gear: Gear) =>
              style === 'gear' ? SIZE[gear.kind].w + 12 : CARD.w;
            const left = (j: number) =>
              LEFT + j * SLOT + (SLOT - width(lane[j]!)) / 2;
            const right = (j: number) => left(j) + width(lane[j]!);
            const last = right(lane.length - 1);
            return (
              <g key={i}>
                <path
                  markerEnd={`url(#${arrow})`}
                  d={`M30 ${middle}C70 ${middle} 50 ${y(i)} ${LEFT} ${y(i)}H${left(0)}`}
                />
                {lane.slice(1).map((gear, j) => (
                  <path
                    key={gear.name}
                    markerEnd={`url(#${arrow})`}
                    d={`M${right(j)} ${y(i)}H${left(j + 1)}`}
                  />
                ))}
                <path
                  d={`M${last} ${y(i)}H${end - 30}C${end + 10} ${y(i)} ${end - 10} ${middle} ${end + 30} ${middle}`}
                />
              </g>
            );
          })}
          <path
            markerEnd={`url(#${arrow})`}
            d={`M${end + 30} ${middle}H${end + 68}`}
          />
        </svg>
        {lanes.map((lane, i) =>
          lane.map((gear, j) => {
            const { w, h } = SIZE[gear.kind];
            if (style !== 'gear')
              return (
                <div
                  key={gear.name}
                  data-block={gear.name}
                  className="absolute"
                  style={{
                    left: LEFT + j * SLOT + (SLOT - CARD.w) / 2,
                    top: y(i) - CARD.h / 2,
                  }}
                >
                  <button
                    type="button"
                    aria-pressed={picked === gear.name}
                    onClick={() => pick(gear.name)}
                    className="relative border"
                  >
                    <PlainBlock gear={gear} />
                  </button>
                </div>
              );
            return (
              <button
                key={gear.name}
                type="button"
                aria-pressed={picked === gear.name}
                onClick={() => pick(gear.name)}
                className="absolute grid justify-items-center"
                style={{
                  left: LEFT + j * SLOT + (SLOT - w) / 2 - 6,
                  top: y(i) - h / 2 - 4,
                  width: w + 12,
                }}
              >
                <Shape
                  gear={gear}
                  look={look ?? lookOf(gear)}
                  selected={picked === gear.name}
                />
                <span className="absolute top-full left-1/2 mt-1 grid w-max -translate-x-1/2 justify-items-center">
                  <span
                    className="line-clamp-3 px-1 text-center text-sm leading-tight font-semibold"
                    style={{ maxWidth: Math.max(w, 130) }}
                  >
                    {gear.name}
                  </span>
                </span>
              </button>
            );
          }),
        )}
      </div>
    </div>
  );
}

/** Try a picture from this computer. It stays in the browser. */
function usePicture() {
  const [art, setArt] = useState<string>();
  useEffect(() => () => (art ? URL.revokeObjectURL(art) : undefined), [art]);
  return [
    art,
    <label key="picture" className="grid gap-1 text-sm font-semibold">
      Try your own picture
      <input
        type="file"
        accept="image/*"
        className="text-sm font-normal"
        onChange={(e) => {
          const file = e.target.files?.[0];
          setArt(file && URL.createObjectURL(file));
        }}
      />
    </label>,
  ] as const;
}

function Shapes({ look }: { look: GearLook }) {
  const [art, picker] = usePicture();
  const item = LOOKS.find((l) => l.look === look)!;
  return (
    <div className="grid gap-4 p-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="grid gap-1">
          <h1 className="text-xl font-semibold">{item.name}</h1>
          <p className="text-sm text-muted-foreground">{item.idea}</p>
        </div>
        {picker}
      </div>
      <Rig look={look} art={art} />
    </div>
  );
}

/** E-paper shows ink, whatever look is chosen: rust needs colour. */
function useEpaper() {
  return useSyncExternalStore(
    (changed) => {
      const watch = new MutationObserver(changed);
      watch.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-display'],
      });
      return () => watch.disconnect();
    },
    () => document.documentElement.dataset.display === 'epaper',
  );
}

/** The picture button as a menu, in its place on the canvas toolbar. */
function StyleMenu() {
  const style = useBlockStyle();
  const epaper = useEpaper();
  const [art, picker] = usePicture();
  return (
    <div className="relative">
      <div className="p-4">{picker}</div>
      <Rig look={epaper ? 'ink' : undefined} style={style} art={art} />
      <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-1 bg-background p-2">
        <Button variant="ghost">Tidy</Button>
        <Button variant="ghost">Tree</Button>
        <StyleChoice />
        <Button variant="ghost">Fit rig</Button>
      </div>
    </div>
  );
}

const meta = {
  title: 'Experiments/Block shapes',
  component: Shapes,
  parameters: { layout: 'fullscreen' },
  args: { look: 'real' },
} satisfies Meta<typeof Shapes>;
export default meta;
type Story = StoryObj<typeof meta>;

export const RealGear: Story = {};
export const Ink: Story = { args: { look: 'ink' } };
export const LivingOxide: Story = { args: { look: 'oxide' } };

const KINDS: { label: string; gear: Gear }[] = [
  { label: 'Amp, picture', gear: { kind: 'amp', name: 'Amp', art: RED } },
  { label: 'Amp, no picture', gear: { kind: 'amp', name: 'Amp head' } },
  { label: 'Cab, picture', gear: { kind: 'cab', name: 'Cab', art: SILVER } },
  { label: 'Cab, no picture', gear: { kind: 'cab', name: 'Cabinet' } },
  {
    label: 'Full rig, picture',
    gear: { kind: 'rig', name: 'Rig', art: TWEED },
  },
  { label: 'Full rig, no picture', gear: { kind: 'rig', name: 'Full rig' } },
  { label: 'Oxidal', gear: { kind: 'pedal', name: 'Echo', maker: 'oxidal' } },
  {
    label: 'LV2',
    gear: {
      kind: 'pedal',
      name: 'Gate',
      maker: 'lv2',
      metal: 'aluminium',
      knobs: [0.2, 0.5, 0.7, 0.4],
    },
  },
  {
    label: 'Outboard, picture',
    gear: { kind: 'rack', name: 'Compressor', art: RACK },
  },
  { label: 'Outboard, no picture', gear: { kind: 'rack', name: 'Rack' } },
  { label: 'Space, picture', gear: { kind: 'room', name: 'Hall', art: HALL } },
  { label: 'Space, no picture', gear: { kind: 'room', name: 'Live room' } },
  {
    label: 'Experimental, picture',
    gear: { kind: 'experiment', name: 'Odd one', art: RED },
  },
  {
    label: 'Experimental, no picture',
    gear: { kind: 'experiment', name: 'Experiment' },
  },
  {
    label: 'Pedal, picture',
    gear: { kind: 'pedal', name: 'Fuzz', art: PEDAL },
  },
  { label: 'Pedal, no picture', gear: { kind: 'pedal', name: 'Captured' } },
  { label: 'Switched off', gear: { kind: 'pedal', name: 'Off', on: false } },
  { label: 'Wah', gear: { kind: 'treadle', name: 'Wah', knobs: [0.9] } },
];

/** Every kind in every look, and the drive that oxidises Oxidal's own. */
function Compare() {
  const [drive, setDrive] = useState(0.5);
  return (
    <div className="grid gap-8 p-4">
      <label className="grid max-w-sm gap-1 text-sm font-semibold">
        Drive {Math.round(drive * 10)}
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={drive}
          onChange={(e) => setDrive(Number(e.target.value))}
        />
      </label>
      {LOOKS.map(({ look, name, idea }) => (
        <section key={look} className="grid gap-3">
          <div>
            <h2 className="text-lg font-semibold">{name}</h2>
            <p className="text-sm text-muted-foreground">{idea}</p>
          </div>
          <div className="flex flex-wrap items-end gap-x-6 gap-y-8">
            {KINDS.map(({ label, gear }) => (
              <figure key={label} className="grid justify-items-center gap-2">
                <Shape
                  look={look}
                  gear={{
                    ...gear,
                    drive,
                    knobs: gear.knobs ?? [drive, 0.5, 0.6],
                  }}
                />
                <figcaption className="text-sm">{label}</figcaption>
              </figure>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

export const EveryLook: Story = { render: () => <Compare /> };

const TURN = ['Gain', 'Bass', 'Mid', 'Treble', 'Level'];

/** Turn the values and watch the gear follow. */
function Turn({ look }: { look: GearLook }) {
  const [values, setValues] = useState([0.3, 0.6, 0.35, 0.7, 0.5]);
  const now = set(
    Object.fromEntries(TURN.map((name, i) => [name, values[i]!])),
  );
  const shared = { ...now, drive: values[0], art: RED };
  return (
    <div className="grid max-w-3xl gap-6 p-4">
      <div className="grid gap-3 sm:grid-cols-5">
        {TURN.map((name, i) => (
          <label key={name} className="grid gap-1 text-sm font-semibold">
            {now.readings[i]}
            <input
              type="range"
              aria-label={name}
              min={0}
              max={1}
              step={0.01}
              value={values[i]}
              onChange={(e) =>
                setValues(
                  values.map((v, at) =>
                    at === i ? Number(e.target.value) : v,
                  ),
                )
              }
            />
          </label>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-8">
        <Shape look={look} gear={{ ...shared, kind: 'amp', name: 'Head' }} />
        <Shape look={look} gear={{ ...shared, kind: 'rig', name: 'Rig' }} />
        <Shape
          look={look}
          gear={{
            ...shared,
            kind: 'pedal',
            name: 'Drive',
            maker: 'oxidal',
            art: undefined,
          }}
        />
        <Shape look={look} gear={{ ...shared, kind: 'treadle', name: 'Wah' }} />
      </div>
    </div>
  );
}

/** Knobs, tread and rust follow the block's real values. */
export const KnobValues: Story = {
  args: { look: 'oxide' },
  argTypes: {
    look: { control: 'inline-radio', options: ['oxide', 'ink', 'real'] },
  },
  render: ({ look }) => <Turn look={look} />,
};

const FILE_KINDS: Record<string, Gear['kind']> = {
  amp: 'amp',
  'amp-cab': 'rig',
  cab: 'cab',
  pedal: 'pedal',
  outboard: 'rack',
  space: 'room',
  experimental: 'experiment',
};

/** Several pictures at once. A file called "cab__Name.png" becomes a cab. */
function YourPictures() {
  const [gear, setGear] = useState<Gear[]>([]);
  const look = useEpaper() ? 'ink' : 'real';
  useEffect(
    () => () => gear.forEach((g) => g.art && URL.revokeObjectURL(g.art)),
    [gear],
  );
  return (
    <div className="grid gap-6 p-4">
      <label className="grid gap-1 text-sm font-semibold">
        Choose pictures
        <input
          type="file"
          accept="image/*"
          multiple
          className="text-sm font-normal"
          onChange={(e) =>
            setGear(
              [...(e.target.files ?? [])].map((file) => {
                const [kind, name] = file.name
                  .replace(/\.\w+$/, '')
                  .split('__');
                return {
                  kind: FILE_KINDS[kind!] ?? 'amp',
                  name: name ?? kind!,
                  art: URL.createObjectURL(file),
                };
              }),
            )
          }
        />
      </label>
      <p className="text-sm text-muted-foreground">
        They stay in this browser. Start a file name with amp, amp-cab, cab,
        pedal, outboard, space or experimental and two underscores to choose its
        gear.
      </p>
      <div className="flex flex-wrap items-end gap-x-8 gap-y-8">
        {gear.map((g) => (
          <figure key={g.art} className="grid justify-items-center gap-2">
            <Shape look={look} gear={g} />
            <figcaption className="max-w-40 text-center text-sm">
              {g.name}
            </figcaption>
          </figure>
        ))}
      </div>
    </div>
  );
}

export const TryPictures: Story = { render: () => <YourPictures /> };

/** Plain, Pictures and Gear on one rig, from the canvas toolbar. */
export const BlockStyleMenu: Story = {
  beforeEach: () => {
    setBlockStyle('gear');
    return () => setBlockStyle('plain');
  },
  render: () => <StyleMenu />,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    for (const name of ['Plain', 'Pictures', 'Gear']) {
      await userEvent.click(page.getByRole('button', { name: /^Block style/ }));
      await userEvent.click(
        await page.findByRole('menuitemcheckbox', {
          name: new RegExp('^' + name),
        }),
      );
      await expect(
        await page.findByRole('button', { name: 'Block style: ' + name }),
      ).toBeVisible();
    }
  },
};

const LOGO_GEAR: Gear[] = [
  ['Sustain', 'iron', 4],
  ['Motion', 'copper', 4],
  ['Echo', 'steel', 3],
  ['Filter', 'brass', 3],
  ['Bloom', 'aluminium', 4],
].map(([name, metal, knobs]) => ({
  kind: 'pedal',
  name: name as string,
  metal: metal as Gear['metal'],
  maker: 'oxidal',
  knobs: Array.from({ length: knobs as number }, (_, i) => 0.3 + i * 0.15),
}));
const LV2_GEAR: Gear[] = [
  {
    kind: 'pedal',
    name: 'Compressor',
    maker: 'lv2',
    knobs: [0.3, 0.6, 0.5, 0.4],
  },
  { kind: 'pedal', name: 'Drive', maker: 'lv2', knobs: [0.5, 0.6, 0.4] },
  { kind: 'rack', name: 'Reverb', maker: 'lv2', knobs: [0.5, 0.6, 0.4] },
];
/** Oxidal's and LV2's logos are cut into the gear itself, without a plate. */
export const Logos: Story = {
  render: () => (
    <div className="flex flex-wrap items-end gap-5 p-4">
      {[...LOGO_GEAR, ...LV2_GEAR].flatMap((gear) =>
        (['own', 'ink'] as const).map((look) => (
          <GearShape
            key={gear.name + look}
            gear={gear}
            look={look === 'ink' ? 'ink' : MAKER_LOOK[gear.maker!]}
          />
        )),
      )}
    </div>
  ),
};
