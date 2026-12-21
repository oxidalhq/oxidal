// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import { Dialog, DialogContent, DialogHeader } from '../components/ui/dialog';
import { FocusCanvasMenu } from '../patterns/focus-canvas-menu';
import {
  NewEmptyPresetButton,
  PresetNameButton,
} from '../widgets/preset-steps';

const meta: Meta = {
  id: 'focus-experience-canvas-shortcuts',
  title: 'Focus/Experience/Canvas shortcuts',
  parameters: { layout: 'fullscreen' },
};
export default meta;

function CanvasShortcutExample() {
  const [empty, setEmpty] = useState(false);
  const [open, setOpen] = useState(false);
  function startEmpty() {
    setEmpty(true);
    setOpen(false);
  }
  return (
    <section aria-label="Focus rig" className="h-dvh bg-background">
      <FocusCanvasMenu
        onEmptyPreset={startEmpty}
        onFit={() => {}}
        onTidy={() => {}}
      >
        <div
          data-slot="chain-canvas"
          className="relative grid h-full place-items-center bg-[radial-gradient(var(--border)_1px,transparent_1px)] bg-[size:20px_20px]"
        >
          <PresetNameButton
            className="absolute top-4 left-4 flex items-center gap-2 rounded-lg px-3 py-2 text-xl font-semibold hover:bg-accent"
            name={empty ? 'Empty preset' : 'Midnight Run'}
            onOpen={() => setOpen(true)}
          />
          <p>{empty ? 'Import .t3kpreset' : 'Signal path'}</p>
        </div>
      </FocusCanvasMenu>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader title="Choose a preset" />
          <NewEmptyPresetButton onClick={startEmpty} />
        </DialogContent>
      </Dialog>
    </section>
  );
}

export const CanvasShortcuts: StoryObj = {
  name: 'Canvas shortcuts',
  render: () => <CanvasShortcutExample />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const surface = canvas.getByText('Signal path', { exact: true });
    await userEvent.pointer({ target: surface, keys: '[MouseLeft]' });
    await expect(
      body.queryByRole('dialog', { name: 'Canvas shortcuts' }),
    ).toBeNull();
    await userEvent.pointer({ target: surface, keys: '[MouseRight]' });
    const menu = await body.findByRole('dialog', { name: 'Canvas shortcuts' });
    await expect(
      within(menu).getByRole('button', { name: 'Fit rig' }),
    ).toBeVisible();
    await expect(
      within(menu).getByRole('button', { name: 'Tidy layout' }),
    ).toBeVisible();
    await userEvent.click(
      within(menu).getByRole('button', { name: 'New empty preset' }),
    );
    await expect(canvas.getByText('Import .t3kpreset')).toBeVisible();
  },
};

export const PresetMenu: StoryObj = {
  name: 'New empty preset from the preset menu',
  render: () => <CanvasShortcutExample />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      canvas.getByRole('button', { name: /Playing preset: Midnight Run/ }),
    );
    const picker = await body.findByRole('dialog', { name: 'Choose a preset' });
    await userEvent.click(
      within(picker).getByRole('button', { name: 'New empty preset' }),
    );
    await expect(canvas.getByText('Import .t3kpreset')).toBeVisible();
  },
};
