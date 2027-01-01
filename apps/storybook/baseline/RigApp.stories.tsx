// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { lazy, Suspense } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';

import { simulator } from './rigDevice';

// Loaded with the page, so a slow machine does not fail the story. The app
// still starts after the simulated device is ready.
const [app] = await Promise.all([
  import('../../web/src/App'),
  import('../../web/src/MixedRig'),
]);
const App = lazy(() => Promise.resolve(app));

const meta = {
  title: 'Focus/Experience/App rig',
  parameters: { layout: 'fullscreen' },
  beforeEach: () => simulator(),
  render: () => (
    <Suspense fallback="Loading rig…">
      <App />
    </Suspense>
  ),
} satisfies Meta;
export default meta;
const PINNED = 'oxidal.rig.scenes-pinned';
/** A pinned Scenes panel is already open when a preset arrives. */
export const ScenesPinned: StoryObj<typeof meta> = {
  beforeEach: () => {
    const before = localStorage.getItem(PINNED);
    localStorage.setItem(PINNED, 'true');
    return () => {
      if (before === null) localStorage.removeItem(PINNED);
      else localStorage.setItem(PINNED, before);
    };
  },
  play: async ({ canvasElement }) => {
    const scenes = await within(canvasElement).findByRole(
      'region',
      { name: 'Pinned Scenes' },
      { timeout: 15000 },
    );
    await waitFor(() => expect(scenes).toBeVisible());
    await expect(
      within(scenes).getByRole('button', { name: 'Unpin Scenes' }),
    ).toBeVisible();
  },
};
export const ParallelEchoes: StoryObj<typeof meta> = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const echo = await canvas.findByText(
      'Echo A',
      { selector: '[data-block] strong' },
      { timeout: 15000 },
    );
    // The map fades in.
    await waitFor(() => expect(echo).toBeVisible());
    await expect(
      await canvas.findByText('Echo B', { selector: '[data-block] strong' }),
    ).toBeVisible();
  },
};

/** A preset outside the Gapless Bank loads first: the map before it waits. */
export const LoadPreset: StoryObj<typeof meta> = {
  beforeEach: () => simulator({ loaded: false }),
};

/** Step through one, two and ten blocks: the map keeps the zoom you had. */
export const ChangePreset: StoryObj<typeof meta> = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const zoom = () =>
      canvas.getByRole('button', { name: 'Fit rig' }).getAttribute('title');
    const go = async (blocks: number) => {
      await userEvent.click(
        await canvas.findByRole('button', { name: /^Next preset/ }),
      );
      await waitFor(
        async () => {
          await expect(
            canvasElement.querySelectorAll(
              ':not([data-leaving]) > * [data-block]',
            ).length,
          ).toBeGreaterThanOrEqual(blocks);
          await expect(
            canvasElement.querySelector('[data-leaving]'),
          ).toBeNull();
        },
        { timeout: 8000 },
      );
    };
    await canvas.findByText(
      'Echo A',
      { selector: '[data-block] strong' },
      { timeout: 15000 },
    );
    // The button says 100% until the map has opened and fitted the chain.
    await waitFor(() => expect(zoom()).not.toBe('Fit rig · 100%'));
    const before = zoom();
    await go(1);
    await expect(zoom()).toBe(before);
    await go(10);
    await expect(zoom()).toBe(before);
  },
};

/**
 * Library, Set list, then Practise on the first song: its preset, track, tempo
 * and chord sheet arrive together, and nothing plays until Play.
 */
export const PractiseSong: StoryObj<typeof meta> = {
  beforeEach: () => simulator({ songs: true, hash: '#library/setlist' }),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await page.findByRole(
        'button',
        { name: 'Practise Ten Echoes' },
        { timeout: 15000 },
      ),
    );
    const sheet = await page.findByRole(
      'region',
      { name: 'Harbour Lights sheet' },
      { timeout: 8000 },
    );
    await waitFor(() => expect(sheet).toBeVisible());
    // Cued, not started. The tempo comes from the sheet.
    await expect(
      (await page.findAllByRole('button', { name: /^Play/ }))[0],
    ).toBeVisible();
    await expect(page.queryByRole('button', { name: 'Pause' })).toBeNull();
  },
};
