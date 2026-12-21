// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import * as React from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';

import {
  ModelBrowser,
  type ModelChoice,
  type ToneCatalogueStatus,
  type ToneSelect,
} from './model-browser';
import { DeviceFilesDemo } from './model-browser.demo';
import { useModelDownloads, useToneSelect } from './swap.demo';
import { MODELS } from './swap.fixtures';

/** Find the next tone from the rig: the device and TONE3000 in one list. */
const meta: Meta = {
  id: 'patterns-model-browser',
  title: 'Classic/Tones/Model browser',
  parameters: { layout: 'padded' },
};
export default meta;

function Browser({
  status,
  window: start = 'closed',
}: {
  status?: ToneCatalogueStatus;
  window?: ToneSelect['state'];
}) {
  const store = useModelDownloads(MODELS);
  const select = useToneSelect(store, { start });
  const [playing, setPlaying] = React.useState<string | null>('plexi');
  const [wanted, setWanted] = React.useState<ModelChoice | null>(null);
  return (
    <div className="mx-auto max-w-xl">
      <ModelBrowser
        models={store.models}
        kind="amp"
        playing={wanted ? null : playing}
        downloads={store.downloads}
        catalogue={status ? { ...store.catalogue, status } : store.catalogue}
        select={select}
        onTry={(m) => {
          setWanted(null);
          setPlaying(m.id);
        }}
        onGet={store.onGet}
      />
    </div>
  );
}

export const SearchFilterAndTry: StoryObj = {
  name: 'Search, filter, open a tone and try it',
  render: () => <Browser />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const results = canvas.getByRole('region', { name: 'From TONE3000' });
    await userEvent.type(
      canvas.getByRole('searchbox', { name: 'Search models' }),
      'plexi',
    );
    await expect(
      await canvas.findByRole('button', { name: 'Try Plexi lead 1969' }),
    ).toBeVisible();
    await expect(
      canvas.queryByRole('button', { name: 'Try JCM 800 crunch' }),
    ).not.toBeInTheDocument();
    await expect(
      within(results).queryByRole('button', { name: 'Try High gain lead' }),
    ).not.toBeInTheDocument();
    await expect(
      within(results).queryByRole('button', { name: 'Show more' }),
    ).not.toBeInTheDocument();
    await userEvent.click(
      canvas.getByRole('button', { name: /^Plexi lead 1969/ }),
    );
    await expect(
      await canvas.findByRole('region', { name: 'About Plexi lead 1969' }),
    ).toBeVisible();
    await userEvent.click(
      canvas.getByRole('button', { name: 'Try Plexi lead 1969' }),
    );
    await expect(await canvas.findAllByText('Playing')).toHaveLength(1);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Clear filters' }),
    );
    await expect(
      await canvas.findByRole('button', { name: 'Try JCM 800 crunch' }),
    ).toBeVisible();
  },
};

export const OnlyTone3000: StoryObj = {
  name: 'Only TONE3000, with more to load',
  render: () => <Browser />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('radio', { name: 'TONE3000' }));
    await expect(
      canvas.queryByRole('region', { name: 'On this device' }),
    ).not.toBeInTheDocument();
    // The TONE3000 lists are tabs: Trending, Latest, Favourites and so on.
    await userEvent.click(
      within(canvas.getByRole('tablist', { name: 'TONE3000 list' })).getByRole(
        'tab',
        { name: 'Favourites' },
      ),
    );
    await waitFor(() =>
      expect(
        canvas.queryByRole('button', { name: 'Try Plexi lead 1969' }),
      ).not.toBeInTheDocument(),
    );
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Show more' }),
    );
    await expect(
      await canvas.findByRole('button', { name: 'Try Plexi lead 1969' }),
    ).toBeVisible();
  },
};

export const SignedOut: StoryObj = {
  name: 'Not signed in to TONE3000',
  render: () => <Browser status={{ state: 'signed-out' }} />,
};

export const Offline: StoryObj = {
  name: 'No internet',
  render: () => <Browser status={{ state: 'offline' }} />,
};

export const Searching: StoryObj = {
  name: 'Searching',
  render: () => <Browser status={{ state: 'searching' }} />,
};

export const Failed: StoryObj = {
  name: 'TONE3000 did not answer',
  render: () => (
    <Browser
      status={{
        state: 'failed',
        message: 'The search timed out. Models on this device still work.',
      }}
    />
  ),
};

/**
 * Library › Tones and IRs: every capture and IR on the device in one list,
 * filtered by TONE3000's gear types (amps, full rigs, pedals, outboard,
 * cabinets, spaces) and by folder, with the open file beside the list.
 */
/**
 * Every TONE3000 filter: Open TONE3000 opens their own catalogue in a window
 * over Oxidal (a tab on a phone). The capture picked there comes back into
 * this list. Here a stand-in picks one after a moment.
 */
export const FindOnTone3000: StoryObj = {
  name: 'Find more on TONE3000',
  render: () => <Browser />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Open TONE3000' }),
    );
    await expect(canvas.getByText('Pick a capture on TONE3000')).toBeVisible();
    const picked = await canvas.findByRole(
      'button',
      { name: 'Try Master volume 2203' },
      { timeout: 4000 },
    );
    await expect(picked).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Open TONE3000' }),
    ).toBeVisible();
  },
};

/** The browser stopped the window opening: open TONE3000 in a tab instead. */
export const Tone3000WindowBlocked: StoryObj = {
  name: 'TONE3000 window blocked',
  render: () => <Browser window="blocked" />,
};

/**
 * Folders › Delete › Delete folder and files: one check for every file in
 * the folder and the folders inside it; the one still used is kept.
 */
export const DeleteFolderAndFiles: StoryObj = {
  name: 'Delete a folder and its files',
  parameters: { layout: 'fullscreen' },
  render: () => (
    <div className="p-6">
      <DeviceFilesDemo />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole('button', { name: /Folders/ }));
    const sheet = within(await page.findByRole('dialog', { name: 'Folders' }));
    await userEvent.click(sheet.getByRole('button', { name: /^Studio 4x12/ }));
    await userEvent.click(canvas.getByRole('button', { name: /Folders/ }));
    const again = within(await page.findByRole('dialog', { name: 'Folders' }));
    await userEvent.click(again.getByRole('button', { name: 'Delete folder' }));
    await userEvent.click(
      await page.findByRole('button', { name: 'Delete folder and files…' }),
    );
    const review = within(
      await page.findByRole('dialog', {
        name: 'Delete Studio 4x12 and its files?',
      }),
    );
    await expect(
      await review.findByText(/2 files \(192 KB\) will be deleted/),
    ).toBeVisible();
    await expect(review.getByText('1 file kept, still used:')).toBeVisible();
    await userEvent.click(
      review.getByRole('button', { name: 'Delete 2 files' }),
    );
    await expect(
      await page.findByRole('heading', { name: 'Deleted 2 files' }),
    ).toBeVisible();
  },
};

export const OnThisDevice: StoryObj = {
  name: 'On this device, by gear and folder',
  parameters: { layout: 'fullscreen' },
  render: () => (
    <div className="p-6">
      <DeviceFilesDemo />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    const rows = () =>
      within(
        canvas.getByRole('region', { name: 'On this device' }),
      ).getAllByRole('button', { name: /^Try / });
    await expect(rows()).toHaveLength(10);
    await userEvent.click(canvas.getByRole('combobox', { name: 'Gear' }));
    await userEvent.click(page.getByRole('option', { name: /Space/ }));
    await expect(rows()).toHaveLength(2);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Clear filters' }),
    );
    await userEvent.click(canvas.getByRole('combobox', { name: 'Folder' }));
    await userEvent.click(page.getByRole('option', { name: /57 \(2\)/ }));
    await expect(rows()).toHaveLength(2);
    await expect(
      canvas.getByRole('button', { name: /Move to folder/ }),
    ).toBeVisible();
  },
};
