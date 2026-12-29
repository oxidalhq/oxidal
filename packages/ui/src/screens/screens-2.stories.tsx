// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';

import { Guitars } from './guitars';
import { Levels } from './levels';
import { Perform } from './perform';
import { Settings } from './settings';
import { Screen } from './shell';

const meta: Meta = {
  id: 'screens-guitars-levels-settings-sheets',
  title: 'Classic/Screens/Guitars, Levels, Settings, sheets',
  parameters: { layout: 'fullscreen' },
};
export default meta;

export const GuitarsScreen: StoryObj = {
  name: 'Guitars',
  render: () => (
    <Screen destination="guitars">
      <Guitars />
    </Screen>
  ),
};

export const LevelsScreen: StoryObj = {
  name: 'Levels',
  render: () => (
    <Screen destination="levels">
      <Levels />
    </Screen>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    const levels = canvas.queryByRole('navigation', {
      name: 'Levels sections',
    });
    if (levels) {
      await userEvent.click(
        within(levels).getByRole('button', { name: 'Loudness' }),
      );
      await expect(
        within(levels).getByRole('button', { name: 'Loudness' }),
      ).toHaveAttribute('aria-current', 'page');
    } else {
      const picker = canvas.getByRole('combobox', { name: 'Levels section' });
      await userEvent.click(picker);
      await userEvent.click(
        await page.findByRole('option', { name: 'Loudness' }),
      );
      await expect(picker).toHaveTextContent('Loudness');
    }
    await expect(
      canvas.getByRole('heading', { name: 'Capture references' }),
    ).toBeVisible();
  },
};

export const DeviceDetails: StoryObj = {
  name: 'Levels · device details',
  render: () => (
    <Screen destination="levels">
      <Levels view="device" />
    </Screen>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Install plugin pack')).toBeVisible();
    await userEvent.click(canvas.getByRole('radio', { name: 'Refused' }));
    await expect(canvas.queryByText('Save preset')).toBeNull();
  },
};

const settings = (section: string, name: string): StoryObj => ({
  name: `Settings · ${name}`,
  render: () => (
    <Screen destination="settings">
      <Settings section={section} />
    </Screen>
  ),
});

export const SettingsEssentials = settings('essentials', 'Before you play');
export const SettingsAudio = settings('audio', 'Audio');
export const SettingsNetwork = settings('connections', 'Network');
export const SettingsAccounts = settings('accounts', 'Accounts');
SettingsAccounts.play = async ({ canvasElement }) => {
  const canvas = within(canvasElement);
  await expect(
    canvas.getByRole('link', { name: 'Profile & Tones' }),
  ).toHaveAttribute('href', 'https://www.tone3000.com/jane.capture');
  await userEvent.click(canvas.getByRole('button', { name: 'Sign out' }));
  await expect(
    (canvas.getByLabelText('Publishable API key') as HTMLInputElement).value,
  ).toMatch(/^t3k_pub_/);
  await expect(
    canvas.getByRole('button', { name: 'Sign in to TONE3000' }),
  ).toBeEnabled();
};
export const SettingsMidi = settings('midi', 'MIDI');
export const SettingsNam = settings('nam', 'NAM engine');
export const SettingsEffects = settings('effects', 'Effects');
export const SettingsPlugins = settings('plugins', 'LV2 & stems');

/** LV2: install a pack, then remove the one presets use: it names them and asks first. */
SettingsPlugins.play = async ({ canvasElement }) => {
  const canvas = within(canvasElement);
  const page = within(canvasElement.ownerDocument.body);
  await userEvent.click(
    canvas.getByRole('button', { name: 'Install Dragonfly Reverb' }),
  );
  await expect(
    await canvas.findByRole(
      'button',
      { name: 'Remove Dragonfly Reverb…' },
      { timeout: 3000 },
    ),
  ).toBeVisible();
  await userEvent.click(
    canvas.getByRole('button', { name: 'Remove Guitarix…' }),
  );
  const dialog = within(
    await page.findByRole('dialog', { name: 'Remove Guitarix?' }),
  );
  await expect(dialog.getByText('Brown Crunch')).toBeVisible();
  const remove = dialog.getByRole('button', { name: 'Remove pack' });
  await expect(remove).toBeDisabled();
  await userEvent.click(dialog.getByRole('checkbox'));
  await userEvent.click(remove);
  await expect(
    canvas.getByRole('button', { name: 'Install Guitarix' }),
  ).toBeVisible();
};
export const SettingsDisplay = settings('display', 'Display');
export const SettingsDevice = settings('device', 'Device');
export const SettingsMaintenance = settings('maintenance', 'Maintenance');
export const SettingsAbout = settings('about', 'About');

export const PlayerOverStage: StoryObj = {
  name: 'Player sheet over the stage',
  render: () => (
    <Screen destination="rig">
      <Perform player />
    </Screen>
  ),
};
