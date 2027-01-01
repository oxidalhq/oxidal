// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  Circuitry,
  Equalizer,
  FadersHorizontal,
  Pulse,
  SlidersHorizontal,
  SpeakerHigh,
  Waveform,
  Waves,
} from '@phosphor-icons/react';

import type { BlockReading } from '../lib/block-readings';
import { namSizeLabel as sizeLabel } from '../lib/nam-size';
import { BUNDLED_EFFECTS, OXIDAL_EFFECTS } from '../lib/oxidal-effects';
import { CORES, PROCESSING } from '../patterns/device-dashboard.data';
import type { BlockControl } from '../widgets/block-editor';
import type { BlockSource } from '../widgets/block-source';
import { SOURCES } from '../widgets/block-source.data';

export type Tone = Extract<BlockSource, { kind: 'tone3000' }>;
export const previewTones: Record<'NAM' | 'IR', Tone> = {
  NAM: {
    ...SOURCES.plexi,
    image: '/examples/plexi-50.svg',
    images: ['/examples/plexi-50.svg', SOURCES.plexi.image],
    onDevice: 2,
  },
  IR: {
    kind: 'tone3000',
    title: 'Studio 212',
    gear: 'Cab',
    format: 'IR',
    image: '/examples/plugin-art.svg',
    creator: { name: 'Porch Tones', username: 'porchtones' },
    models: 2,
    licence: 'Demo',
    page: '',
  },
};
export type Gear = {
  pluginUri?: string;
  tone?: Tone;
  model?: number;
  name: string;
  maker?: string;
  logo?: string;
  controls?: string[];
  initial?: number[];
};

function ownEffect(id: string): Gear {
  const effect = OXIDAL_EFFECTS.find((item) => item.id === id);
  if (!effect) throw new Error('Missing effect ' + id);
  return { name: effect.name, maker: 'Oxidal', logo: '/brand/wordmark.svg' };
}

const littleFly = BUNDLED_EFFECTS.find((item) => item.id === 'littlefly');
if (!littleFly) throw new Error('Missing LittleFly fixture');

type Slot = {
  type: string;
  icon: typeof Circuitry;
  choices: Gear[];
  controls: string[];
  initial: number[];
};
const slots: Slot[] = [
  {
    type: 'LV2',
    icon: Circuitry,
    choices: [
      {
        name: littleFly.name,
        maker: littleFly.maker,
        controls: ['Volume'],
        initial: [0.5],
      },
      ownEffect('fuzz'),
    ],
    controls: ['Gain', 'Tone', 'Level'],
    initial: [34, 55, 70],
  },
  {
    type: 'NAM',
    icon: Equalizer,
    choices: [{ name: 'Tweed 57' }, { name: 'Brit 800' }, { name: 'US Clean' }],
    controls: ['Input', 'Output'],
    initial: [0, -3],
  },
  {
    type: 'LV2',
    icon: Waveform,
    choices: [ownEffect('echo')],
    controls: ['Time', 'Feedback', 'Mix'],
    initial: [375, 42, 28],
  },
  {
    type: 'LV2',
    icon: Waves,
    choices: [ownEffect('bloom')],
    controls: ['Decay', 'Tone', 'Mix'],
    initial: [3.2, 60, 20],
  },
];
function instance(id: string, slot: Slot, lane?: 'A' | 'B') {
  const gear: Gear | undefined = slot.choices[0];
  if (!gear) throw new Error('Each slot needs a default');
  return {
    id,
    lane,
    slot,
    gear,
    enabled: true,
    values: gear.initial ?? slot.initial,
  };
}
export type Block = ReturnType<typeof instance> & {
  ports?: BlockControl[];
  preview?: string;
  summary?: string;
  mode?: string;
  category?: string;
  namSize?: number;
  unsaved?: boolean;
};
export type Rig = Block[];
export const original = slots.map((slot, i) => instance('slot-' + i, slot));
export function nameOf(block: Block) {
  return block.gear.name + (block.lane ? ' ' + block.lane : '');
}

const cabinets: Slot = {
  type: 'IR',
  icon: SpeakerHigh,
  choices: [{ name: 'Open 2×12' }, { name: 'Brit 4×12' }],
  controls: ['Level'],
  initial: [-2],
};
function amp(lane: 'A' | 'B') {
  const base = slots[1]!;
  return instance(
    'nam-' + lane,
    lane === 'A' ? base : { ...base, choices: [...base.choices].reverse() },
    lane,
  );
}
function cab(lane: 'A' | 'B') {
  return instance(
    'cab-' + lane,
    lane === 'A'
      ? cabinets
      : { ...cabinets, choices: [...cabinets.choices].reverse() },
    lane,
  );
}
export const quiet = [amp('A'), cab('A')].map((block) => ({
  ...block,
  lane: undefined,
}));
function restoredAmp(block: Block): Block {
  const tone = previewTones.NAM;
  return { ...block, namSize: 1, gear: { name: tone.title, tone, model: 1 } };
}
export const restored = [restoredAmp(quiet[0]!), quiet[1]!];
export const concert = [
  instance('gate', {
    type: 'LV2',
    icon: Pulse,
    choices: [{ name: 'Gate' }],
    controls: ['Threshold'],
    initial: [-48],
  }),
  instance('comp', {
    type: 'LV2',
    icon: SlidersHorizontal,
    choices: [{ name: 'Compressor' }],
    controls: ['THRESHOLD', 'RATIO', 'ATTACK'],
    initial: [-20, 2, 0.002],
  }),
  instance('drive', slots[0]!),
  restoredAmp(amp('A')),
  cab('A'),
  instance('echo-A', { ...slots[2]!, initial: [250, 24, 12] }, 'A'),
  amp('B'),
  cab('B'),
  instance('echo-B', slots[2]!, 'B'),
  instance('eq', {
    type: 'LV2',
    icon: FadersHorizontal,
    choices: [{ name: 'Guitar EQ' }],
    controls: ['Bass', 'Mids', 'Treble'],
    initial: [0, 2, 0],
  }),
  instance('motion', {
    type: 'LV2',
    icon: Waves,
    choices: [ownEffect('motion')],
    controls: ['Rate', 'Depth', 'Mix'],
    initial: [0.8, 36, 18],
  }),
  instance('bloom', slots[3]!),
];
export const scenes = [
  'Intro',
  'Verse',
  'Lift',
  'Chorus',
  'Verse 2',
  'Bridge',
  'Solo',
  'Breakdown',
  'Final chorus',
  'Outro',
];
export function sceneRig(scene: number) {
  return concert.map((block) => {
    if (block.id === 'drive')
      return { ...block, enabled: [2, 3, 6, 8].includes(scene) };
    if (block.id === 'motion')
      return { ...block, enabled: [0, 2, 5, 7, 9].includes(scene) };
    if (block.id === 'echo-B')
      return {
        ...block,
        values: [375, 42, [22, 12, 18, 24, 10, 16, 28, 40, 32, 46][scene]!],
      };
    return block;
  });
}

export const previewLevels = {
  input: -18.2,
  output: -6.4,
  cpu: Math.round(
    CORES.reduce((sum, core) => sum + core.load, 0) / CORES.length,
  ),
  dsp: PROCESSING.at(-1)!.v,
};

export { sizeLabel };

const UNITS: Record<string, string> = {
  Input: 'dB',
  Output: 'dB',
  Level: 'dB',
  Threshold: 'dB',
  THRESHOLD: 'dB',
  Bass: 'dB',
  Mids: 'dB',
  Treble: 'dB',
  Time: 'ms',
  Decay: 's',
  Rate: 'Hz',
  Volume: '',
  RATIO: '',
  ATTACK: 's',
};
const SHORT: Record<string, string> = { Input: 'In', Output: 'Out' };

/** The settings a card shows: a capture's levels, or an effect's first two. */
export function readingsOf(block: Block): BlockReading[] {
  const reading = (label: string, value: number, unit = '', at?: number) => ({
    at: at ?? (unit.trim() === 'dB' ? (value + 24) / 48 : value / 100),
    symbol: label,
    label: SHORT[label] ?? label,
    value: Number(value.toFixed(2)) + (unit.trim() ? ' ' + unit.trim() : ''),
    varies: false,
  });
  if (block.ports?.length && !block.gear.tone)
    return block.ports
      .slice(0, 2)
      .map((port) =>
        reading(
          port.label,
          port.value,
          port.unit,
          (port.value - port.min) / (port.max - port.min),
        ),
      );
  const names = block.gear.controls ?? block.slot.controls;
  return names
    .slice(0, block.gear.tone ? 3 : 2)
    .map((name, i) => reading(name, block.values[i] ?? 0, UNITS[name] ?? '%'));
}

export function blockSummary(block: Block) {
  const tone = block.gear.tone;
  if (tone)
    return [
      tone.format,
      block.namSize !== undefined ? sizeLabel(block.namSize) : tone.gear,
    ]
      .filter(Boolean)
      .join(' · ');
  const port = block.ports?.[0];
  const value = port
    ? Number(port.value.toFixed(3)) +
      (port.unit?.trim() ? ' ' + port.unit.trim() : '')
    : null;
  const kind = block.slot.type === 'LV2' ? block.category : port?.label;
  return [kind, value].filter(Boolean).join(' · ');
}
