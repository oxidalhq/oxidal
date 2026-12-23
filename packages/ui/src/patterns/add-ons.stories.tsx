// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';

import {
  RecommendedPacks,
  SetupEffects,
  type StemModel,
  StemSplittingSetup,
} from './add-ons';

/** Effect packs and stem splitting, as setup and Settings share them. */
const meta: Meta = {
  id: 'screens-add-ons',
  title: 'Focus/Screens/Add effects and stem splitting',
  parameters: { layout: 'fullscreen' },
};
export default meta;

const four: StemModel = {
  mode: 'four',
  bytes: 168_683_501,
  installed: false,
  removable: false,
};
const six: StemModel = {
  mode: 'six',
  bytes: 110_396_356,
  installed: false,
  removable: false,
};
const names = ['Guitarix', 'x42', 'MDA', 'Dragonfly Reverb', 'Invada'];
const install = fn();
const remove = fn();

function Page({
  models,
  installing = false,
  ...splitting
}: Partial<Parameters<typeof StemSplittingSetup>[0]> & {
  models: StemModel[];
  installing?: boolean;
}) {
  return (
    <main className="mx-auto grid max-w-xl gap-6 px-5 py-6">
      <SetupEffects>
        <RecommendedPacks
          names={names}
          ready={95}
          readyAfter={264}
          total={331}
          installing={installing}
          onInstall={fn()}
        />
        <StemSplittingSetup
          programInstalled
          models={models}
          onInstall={install}
          onRemove={remove}
          {...splitting}
        />
      </SetupEffects>
    </main>
  );
}

export const NothingInstalled: StoryObj = {
  render: () => <Page models={[four, six]} />,
  play: async ({ canvasElement }) => {
    install.mockClear();
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Install Four stems' }),
    );
    const dialog = within(
      await within(document.body).findByRole('dialog', {
        name: 'Install Four stems?',
      }),
    );
    const confirm = dialog.getByRole('button', {
      name: 'Download and install',
    });
    await expect(confirm).toBeDisabled();
    await userEvent.click(
      dialog.getByRole('checkbox', { name: 'My use fits these terms' }),
    );
    await userEvent.click(confirm);
    await expect(install).toHaveBeenCalledWith('four');
  },
};

export const Installing: StoryObj = {
  render: () => (
    <Page
      models={[four, six]}
      installing
      download={{ mode: 'four', done: 62_000_000, total: 168_683_501 }}
    />
  ),
};

export const Installed: StoryObj = {
  render: () => (
    <Page models={[{ ...four, installed: true, removable: true }, six]} />
  ),
};

export const Failed: StoryObj = {
  render: () => (
    <Page
      models={[four, six]}
      error="The download was interrupted. Check the internet connection."
    />
  ),
};
