// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { useRef, useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import { allFactoryRecipes } from '../../web/src/factoryCatalog';
import { factoryRoles } from '../../web/src/factoryRecipes';
import { isFactoryVoice, primaryCapture } from '../../web/src/factoryVoices';
import { GetTonesDialog } from '../../web/src/features/library/oxidal/GetTonesDialog';
import { soundItems } from '../../web/src/features/library/oxidal/oxidalSounds.model';
import type { OxidalSounds } from '../../web/src/features/library/oxidal/useOxidalSounds';

const meta: Meta = {
  id: 'product-play-a-downloaded-sound',
  title: 'Classic/App examples/Play a downloaded sound',
};
export default meta;

function Preview() {
  const [open, setOpen] = useState(true);
  const retry = useRef(false);
  const recipe = allFactoryRecipes.find(({ name }) => name === 'Blue Hour')!;
  const [item] = soundItems([recipe], [], []);
  const captures = new Set(
    factoryRoles(recipe)
      .filter(isFactoryVoice)
      .map((role) => {
        const capture = primaryCapture(role);
        return `${capture.tone}:${capture.model ?? 0}`;
      }),
  );
  const unit = {
    connected: true,
    sources: [],
    facts: { ready: true, captures, kept: new Set(), bindings: {} },
    build: async () => 'blue-hour',
    play: async () => {
      if (retry.current) return null;
      retry.current = true;
      return 'Could not play Blue Hour. The previous preset is still playing.';
    },
  } as unknown as OxidalSounds;
  return open ? (
    <GetTonesDialog item={item!} unit={unit} onClose={() => setOpen(false)} />
  ) : null;
}

export const RetryAfterStartup: StoryObj = {
  name: 'Play can be retried after startup fails',
  render: () => <Preview />,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const element = await page.findByRole('dialog', {
      name: 'Get tones for Blue Hour',
    });
    const dialog = within(element);
    await userEvent.click(
      dialog.getByRole('button', { name: 'Save the sound' }),
    );
    await userEvent.click(dialog.getByRole('button', { name: 'Play' }));
    await expect(await dialog.findByRole('alert')).toHaveTextContent(
      'The previous preset is still playing.',
    );
    await userEvent.click(dialog.getByRole('button', { name: 'Retry Play' }));
    await expect(
      page.queryByRole('dialog', { name: 'Get tones for Blue Hour' }),
    ).toBeNull();
  },
};
