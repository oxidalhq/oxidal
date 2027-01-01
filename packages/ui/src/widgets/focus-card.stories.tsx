// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ComponentProps } from 'react';
import { expect, within } from 'storybook/test';

import { pluginBlock, plugins } from '../focus/plugin-model';
import { type GlyphKey, glyphs } from '../lib/block-glyphs';
import { useBlockStyle } from '../lib/block-style';
import { CAPTURE_PICTURES } from '../lib/capture-picture';
import { cn } from '../lib/cn';
import { OXIDAL_EFFECT_IDS } from '../lib/oxidal-art';
import { OXIDAL_EFFECTS } from '../lib/oxidal-effects';
import { BlockGlyph } from './block-glyph';
import { BlockStyleSetting } from './block-style-menu';
import { CaptureArt } from './capture-art';
import { EffectArt } from './effect-art';
import { FocusCard } from './focus-card';

type Card = ComponentProps<typeof FocusCard>;
const reading = (label: string, value: string, varies = false) => ({
  symbol: label,
  label,
  value,
  varies,
  at: 0.5,
});
const levels = (input: string, output: string, mix: string) => [
  reading('In', input),
  reading('Out', output),
  reading('Mix', mix),
];
const blocks: (Omit<Card, 'pin' | 'enabled'> & { on?: boolean })[] = [
  {
    name: '1966 British combo with alnico speakers - edge of breakup',
    category: 'Full rig',
    brand: 'tone3000',
    detail: 'NAM · Lite',
    icon: <BlockGlyph glyph="rig" />,
    drawing: 'rig',
    readings: levels('-12.5 dB', '-3.5 dB', '100 %'),
  },
  {
    name: 'Tweed head',
    category: 'Amp',
    brand: 'tone3000',
    detail: 'NAM · Full',
    icon: <BlockGlyph glyph="amp" />,
    drawing: 'amp',
    readings: levels('0 dB', '0 dB', '100 %'),
  },
  {
    name: 'Open 2×12',
    category: 'Cab',
    brand: 'tone3000',
    icon: <BlockGlyph glyph="cab" />,
    drawing: 'cab',
    readings: levels('0 dB', '-2 dB', '100 %'),
  },
  {
    name: 'Oxidal Echo (Stereo)',
    category: 'Delay',
    brand: 'oxidal',
    detail: 'Oxidal',
    icon: <BlockGlyph glyph="delay" />,
    drawing: 'delay',
    art: 'echo',
    readings: [reading('Time', '375 ms'), reading('Mix', '10 %', true)],
  },
  {
    name: 'Oxidal Wah (Stereo)',
    category: 'Wah',
    brand: 'oxidal',
    detail: 'Oxidal',
    icon: <BlockGlyph glyph="wah" />,
    drawing: 'wah',
    art: 'wah',
    readings: [reading('Position', '42 %'), reading('Mix', '100 %')],
  },
  {
    name: 'Dynamic Compressor Stereo',
    category: 'Compressor',
    brand: 'lv2',
    detail: 'Sample maker',
    icon: <BlockGlyph glyph="comp" />,
    drawing: 'comp',
    on: false,
    readings: [reading('Threshold', '-20 dB'), reading('Ratio', '2')],
  },
];

function Cards({ zoom = 'normal' }: { zoom?: 'normal' | 'far' }) {
  const gear = useBlockStyle() === 'gear';
  return (
    <div className="mx-auto grid max-w-4xl gap-6 p-6">
      <BlockStyleSetting />
      <div className="focus-rig" data-overview={zoom === 'far'}>
        <div
          className={cn(
            'focus-stage flex flex-wrap',
            gear ? 'items-center gap-x-28 gap-y-28' : 'gap-5',
          )}
          style={
            {
              '--rf-card-width': '224px',
              '--rf-card-height': '136px',
            } as React.CSSProperties
          }
        >
          {[false, true].map((selected) =>
            blocks
              .filter((_, i) => !selected || i % 3 === 0)
              .map(({ on = true, ...block }) => (
                <div
                  key={block.name + selected}
                  data-block={block.name}
                  className="relative"
                >
                  <button
                    type="button"
                    aria-pressed={selected}
                    className="relative border"
                  >
                    <FocusCard {...block} enabled={on} pin={-1} />
                  </button>
                </div>
              )),
          )}
        </div>
      </div>
    </div>
  );
}

const meta = {
  title: 'Focus/Rig/Block cards',
  component: Cards,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof Cards>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Captures and effects keep the type, maker, name and settings in one place. */
export const AllKinds: Story = {
  beforeEach: () => localStorage.removeItem('oxidal.focus.capture-artwork'),
  play: async ({ canvasElement }) => {
    const cards = [
      ...canvasElement.querySelectorAll<HTMLElement>('[data-block] > button'),
    ];
    await expect(cards).toHaveLength(8);
    const rig = within(cards[0]!);
    for (const text of ['Full rig', 'NAM · Lite', '-12.5 dB', '100 %'])
      await expect(rig.getByText(text)).toBeVisible();
    for (const card of cards) {
      const edge = card.getBoundingClientRect();
      const type = card.querySelector('small')!;
      await expect(type.scrollWidth).toBeLessThanOrEqual(type.clientWidth);
      for (const row of card.children) {
        const at = row.getBoundingClientRect();
        await expect(at.top).toBeGreaterThanOrEqual(edge.top);
        await expect(at.bottom).toBeLessThanOrEqual(edge.bottom);
      }
    }
  },
};

/** Match original drive is on, alone and with unsaved changes. */
export const OriginalDrive: Story = {
  render: () => (
    <div className="focus-rig p-6">
      <div
        className="focus-stage flex flex-wrap gap-8"
        style={
          {
            '--rf-card-width': '224px',
            '--rf-card-height': '136px',
          } as React.CSSProperties
        }
      >
        {[false, true].map((unsaved) => (
          <div key={String(unsaved)} data-block="amp" className="relative">
            <button
              type="button"
              aria-pressed={unsaved}
              className="relative border"
            >
              <FocusCard
                {...blocks[1]!}
                enabled
                matched
                unsaved={unsaved}
                pin={-1}
              />
            </button>
          </div>
        ))}
      </div>
    </div>
  ),
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getAllByText('Original drive'),
    ).toHaveLength(2);
  },
};

/** Captures use their photo, or a symbol without one. Effects use a drawn picture. */
export const WithPictures: Story = {
  beforeEach: () => {
    localStorage.setItem('oxidal.focus.capture-artwork', 'on');
    return () => localStorage.removeItem('oxidal.focus.capture-artwork');
  },
  play: async ({ canvasElement }) => {
    await expect(
      canvasElement.querySelectorAll('[data-art="wah"]').length,
    ).toBeGreaterThan(0);
    const places = new Set(
      [...canvasElement.querySelectorAll('[data-slot="drawing-cover"]')].map(
        (drawing) => {
          const at = drawing.getBoundingClientRect();
          const card = drawing.closest('button')!.getBoundingClientRect();
          return [at.left - card.left, at.top - card.top]
            .map(Math.round)
            .join();
        },
      ),
    );
    // A bypassed card's border is one pixel wider.
    await expect(places.size).toBeLessThanOrEqual(2);
    for (const reading of canvasElement.querySelectorAll('.rf-block-summary'))
      await expect(reading).not.toBeVisible();
  },
};

/** Each block is the gear itself, with its whole name below. */
export const AsGear: Story = {
  beforeEach: () => {
    localStorage.setItem('oxidal.focus.capture-artwork', 'gear');
    return () => localStorage.removeItem('oxidal.focus.capture-artwork');
  },
  play: async ({ canvasElement }) => {
    const gear = canvasElement.querySelectorAll('[data-slot="gear-shape"]');
    await expect(gear).toHaveLength(
      canvasElement.querySelectorAll('[data-block] > button').length,
    );
    // Off is said in words, not only by the dark lamp.
    await expect(within(canvasElement).getAllByText('Bypass')[0]).toBeVisible();
  },
};

/** The pedal of every Oxidal effect, on a block and in its settings. */
export const EffectArtwork: Story = {
  ...WithPictures,
  render: () => (
    <div className="focus-rig">
      <div className="focus-stage flex flex-wrap justify-center gap-5 p-6">
        {OXIDAL_EFFECT_IDS.map((id, i) => (
          <div key={id} className="grid justify-items-center gap-3">
            <div data-block={id} className="relative">
              <button
                type="button"
                aria-pressed={i === 1}
                className="relative border"
                style={
                  {
                    '--rf-card-width': '224px',
                    '--rf-card-height': '136px',
                  } as React.CSSProperties
                }
              >
                <FocusCard
                  name={
                    'Oxidal ' + OXIDAL_EFFECTS.find((e) => e.id === id)!.name
                  }
                  brand="oxidal"
                  art={id}
                  enabled={id !== 'pitch'}
                  icon={null}
                  pin={-1}
                />
              </button>
            </div>
            <EffectArt
              effect={id}
              square
              className="size-28 rounded-xl border border-border"
            />
          </div>
        ))}
      </div>
    </div>
  ),
  play: async ({ canvasElement }) => {
    await expect(
      canvasElement.querySelectorAll('[data-block] [data-art]'),
    ).toHaveLength(OXIDAL_EFFECT_IDS.length);
  },
};

const pedals = OXIDAL_EFFECTS.map(({ id, name, kind, glyph }) => {
  const plugin = plugins.find(
    ({ uri }) => uri === `urn:oxidal:plugin:${id}#stereo`,
  )!;
  return {
    id,
    name: `Oxidal ${name} (Stereo)`,
    category: kind,
    drawing: glyph,
    knobs: pluginBlock(plugin, id)
      .controls.filter((control) => control.main)
      .map(({ id, label, value, unit, min, max }) => ({
        symbol: id,
        label,
        value: `${Math.round(value * 10) / 10} ${unit ?? ''}`.trim(),
        varies: false,
        at: (value - min) / (max - min),
      })),
  };
});

/** Every Oxidal effect at its defaults, one bypassed, in the chosen style. */
function Pedals() {
  const gear = useBlockStyle() === 'gear';
  return (
    <div className="mx-auto grid max-w-5xl gap-6 p-6">
      <BlockStyleSetting />
      <div className="focus-rig">
        <div
          className={cn(
            'focus-stage flex flex-wrap justify-center',
            gear ? 'gap-x-24 gap-y-28 px-10 pb-20' : 'gap-5',
          )}
          style={
            {
              '--rf-card-width': '224px',
              '--rf-card-height': '136px',
            } as React.CSSProperties
          }
        >
          {pedals.map(({ id, knobs, ...pedal }) => (
            <div key={id} data-block={id} className="relative">
              <button
                type="button"
                aria-pressed={false}
                className="relative border"
              >
                <FocusCard
                  {...pedal}
                  brand="oxidal"
                  detail="Oxidal"
                  art={OXIDAL_EFFECT_IDS.find((art) => art === id)}
                  icon={<BlockGlyph glyph={pedal.drawing} />}
                  readings={knobs.slice(0, 2)}
                  knobs={knobs}
                  enabled={id !== 'sustain'}
                  pin={-1}
                />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Every Oxidal effect as gear. The menu also shows Plain and Pictures. */
export const OxidalPedals: Story = {
  ...AsGear,
  render: () => <Pedals />,
  play: async ({ canvasElement }) => {
    const shapes = canvasElement.querySelectorAll('[data-slot="gear-shape"]');
    await expect(shapes).toHaveLength(OXIDAL_EFFECTS.length);
    await expect(OXIDAL_EFFECTS).toHaveLength(OXIDAL_EFFECT_IDS.length);
  },
};

/** Zoomed out, the name and type stay readable and the settings step aside. */
export const FarAway: Story = { args: { zoom: 'far' } };

/** Other plug-ins share one pedal, stamped with the effect's own symbol. */
export const Lv2Artwork: Story = {
  ...WithPictures,
  render: () => (
    <div className="focus-rig">
      <div className="focus-stage flex flex-wrap justify-center gap-5 p-6">
        {(Object.keys(glyphs) as GlyphKey[]).map((key) => (
          <div key={key} className="grid justify-items-center gap-3">
            <div data-block={key} className="relative">
              <button
                type="button"
                className="relative border"
                style={
                  {
                    '--rf-card-width': '224px',
                    '--rf-card-height': '136px',
                  } as React.CSSProperties
                }
              >
                <FocusCard
                  name={glyphs[key].label}
                  brand="lv2"
                  drawing={key}
                  enabled
                  icon={null}
                  pin={-1}
                />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  ),
  play: async ({ canvasElement }) => {
    await expect(
      canvasElement.querySelectorAll('[data-art="lv2"] [data-glyph]'),
    ).toHaveLength(Object.keys(glyphs).length);
  },
};

/** A capture with no photo shows plain gear of its kind, never a real product. */
export const CapturesWithoutPhotos: Story = {
  ...WithPictures,
  render: () => (
    <div className="focus-rig">
      <div className="focus-stage flex flex-wrap justify-center gap-5 p-6">
        {CAPTURE_PICTURES.map((key, i) => (
          <div key={key} className="grid justify-items-center gap-3">
            <div data-block={key} className="relative">
              <button
                type="button"
                aria-pressed={i === 1}
                className="relative border"
                style={
                  {
                    '--rf-card-width': '224px',
                    '--rf-card-height': '136px',
                  } as React.CSSProperties
                }
              >
                <FocusCard
                  name={'My ' + key + ' capture'}
                  drawing={key}
                  enabled={key !== 'rack'}
                  icon={null}
                  pin={-1}
                />
              </button>
            </div>
            <CaptureArt
              glyph={key}
              square
              className="size-28 rounded-xl border border-border"
            />
          </div>
        ))}
      </div>
    </div>
  ),
  play: async ({ canvasElement }) => {
    for (const key of CAPTURE_PICTURES)
      await expect(
        canvasElement.querySelectorAll(`[data-art="capture-${key}"]`),
      ).toHaveLength(2);
  },
};

/** On above, bypassed below: a bypassed picture goes dark and says so. */
export const BypassedPictures: Story = {
  ...WithPictures,
  render: () => (
    <div className="focus-rig">
      <div className="focus-stage grid justify-center gap-5 p-6">
        {[true, false].map((enabled) => (
          <div key={String(enabled)} className="flex flex-wrap gap-5">
            {blocks
              .filter((_, i) => i % 2 === 1)
              .map((block, i) => (
                <div
                  key={block.name}
                  data-block={block.name}
                  className="relative"
                >
                  <button
                    type="button"
                    aria-pressed={i === 1}
                    className="relative border"
                    style={
                      {
                        '--rf-card-width': '224px',
                        '--rf-card-height': '136px',
                      } as React.CSSProperties
                    }
                  >
                    <FocusCard {...block} enabled={enabled} pin={-1} />
                  </button>
                </div>
              ))}
          </div>
        ))}
      </div>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const labels = within(canvasElement).getAllByText('Bypass');
    await expect(labels).toHaveLength(3);
    for (const label of labels) {
      await expect(label).toBeVisible();
      const at = label.getBoundingClientRect();
      const card = label.closest('button')!.getBoundingClientRect();
      await expect(at.right).toBeLessThanOrEqual(card.right);
    }
  },
};
