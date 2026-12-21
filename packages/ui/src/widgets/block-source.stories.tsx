// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';

import {
  type BlockSource,
  SourceCard,
  SourceFacts,
  SourceLine,
} from './block-source';
import { SOURCES } from './block-source.data';

/**
 * Where each block comes from: a TONE3000 tone and its creator, your own
 * file, an LV2 plugin and its pack, Oxidal's own code, or an effect inside
 * the TONE3000 engine. The line goes on rows and the docked block panel;
 * the card goes in the block's full editor and Library's About.
 */
const meta: Meta = {
  id: 'widgets-block-source',
  title: 'Shared/Widgets/Block source',
  parameters: { layout: 'padded' },
};
export default meta;

const ALL: BlockSource[] = [
  SOURCES.plexi,
  SOURCES.twin,
  SOURCES.gate,
  SOURCES.bloom,
  SOURCES.hold,
];

/** The one-line form, for rows and the docked panel. */
export const Lines: StoryObj = {
  render: () => (
    <ul className="m-0 grid list-none gap-2 p-0">
      {ALL.map((s) => (
        <li key={s.title} className="grid gap-0.5">
          <span className="text-sm font-semibold">{s.title}</span>
          <SourceLine source={s} />
        </li>
      ))}
    </ul>
  ),
};

/** Technical facts used in the selected block's top-left identity column. */
export const Facts: StoryObj = {
  name: 'Facts beside selected block',
  render: () => (
    <div className="grid max-w-sm gap-4">
      <SourceFacts source={SOURCES.gate} />
      <SourceFacts source={SOURCES.bloom} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Calf 0.90.3 · calf-plugins')).toBeVisible();
    await expect(canvas.getByText('oxidal-bloom')).toBeVisible();
    await expect(
      canvas.getByRole('link', { name: /Licence and copyright/ }),
    ).toHaveAttribute('href', '/api/v1/packs/calf/copyright');
  },
};

/** The full card for each kind of source. */
export const Cards: StoryObj = {
  render: () => (
    <div className="grid gap-3 md:grid-cols-2">
      {ALL.map((s) => (
        <SourceCard key={s.title} source={s} />
      ))}
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const tone = within(canvas.getByRole('region', { name: 'About Plexi 50' }));
    await expect(
      tone.getByRole('link', { name: /View on TONE3000/ }),
    ).toHaveAttribute('href', 'https://www.tone3000.com/tones/12345');
    await expect(
      tone.getByRole('link', { name: 'Jane Capture' }),
    ).toHaveAttribute('target', '_blank');
    await expect(
      tone.getByRole('link', { name: /Powered by/ }),
    ).toHaveAttribute('href', 'https://www.tone3000.com');
    await expect(tone.getByText('CC BY 4.0')).toBeVisible();
    // The small picture opens the tone's own pictures, large.
    await userEvent.click(
      tone.getByRole('button', { name: /^Show pictures of Plexi 50/ }),
    );
    const gallery = within(await within(document.body).findByRole('dialog'));
    await expect(
      gallery.getByRole('img', { name: /picture 1 of 2/ }),
    ).toBeVisible();
    await userEvent.click(gallery.getByRole('button', { name: 'Picture 2' }));
    await expect(
      gallery.getByRole('img', { name: /picture 2 of 2/ }),
    ).toBeVisible();
    await userEvent.keyboard('{Escape}');
    const lv2 = within(canvas.getByRole('region', { name: 'About Gate' }));
    await expect(lv2.getByRole('link', { name: /Calf website/ })).toBeVisible();
    const own = within(canvas.getByRole('region', { name: 'About Bloom' }));
    await expect(own.getByRole('link', { name: /Source code/ })).toBeVisible();
  },
};

/** A link that is not plain https is shown as text, never as a link. */
export const UnsafeLink: StoryObj = {
  name: 'Only https links',
  render: () => (
    <SourceCard
      source={{
        ...SOURCES.plexi,
        page: 'javascript:alert(1)',
        creator: { name: 'Someone', profile: 'http://example.com' },
      }}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Only the fixed "Powered by TONE3000" credit is a link.
    const links = canvas.getAllByRole('link');
    await expect(links).toHaveLength(1);
    await expect(links[0]).toHaveAttribute('href', 'https://www.tone3000.com');
  },
};
