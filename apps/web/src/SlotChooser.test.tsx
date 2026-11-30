import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { installedLv2, type Lv2Plugin } from './api';
import catalog from './fixtures/factory-lv2.json';
import { SlotChooser } from './SlotChooser';

vi.mock('./api', () => ({
  installedLv2: vi.fn(),
  effectPacks: vi.fn().mockResolvedValue({ packs: [] }),
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('offers a parallel path when a TONE3000 chain has no free positions', async () => {
  const plugin = (catalog as Lv2Plugin[]).find(
    (item) => item.uri === 'urn:oxidal:plugin:echo#stereo',
  )!;
  vi.mocked(installedLv2).mockResolvedValue([plugin]);
  const onEffect = vi.fn();
  render(
    <SlotChooser
      sampleRate={48000}
      presetName="My tone"
      modified={false}
      allowEffects
      modelsAllowed={false}
      newPreset
      onModel={vi.fn()}
      onEffect={onEffect}
      onCancel={vi.fn()}
    />,
  );
  fireEvent.click(
    screen.getByRole('button', { name: /Branch a parallel path/ }),
  );
  fireEvent.click(await screen.findByRole('button', { name: /Oxidal Echo/i }));
  expect(screen.getByText(/in a split beside it/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Make and play it' }));
  expect(onEffect).toHaveBeenCalledWith(plugin, 'split');
});

it('prevents adding an effect when the native chain has unsaved edits', async () => {
  const plugin = (catalog as Lv2Plugin[]).find(
    (item) => item.uri === 'urn:oxidal:plugin:echo#stereo',
  )!;
  vi.mocked(installedLv2).mockResolvedValue([plugin]);
  const onEffect = vi.fn();
  render(
    <SlotChooser
      sampleRate={48000}
      presetName="My tone"
      modified
      allowEffects
      modelsAllowed={false}
      newPreset
      onModel={vi.fn()}
      onEffect={onEffect}
      onCancel={vi.fn()}
    />,
  );
  fireEvent.click(
    screen.getByRole('button', { name: /Branch a parallel path/ }),
  );
  fireEvent.click(await screen.findByRole('button', { name: /Oxidal Echo/i }));
  expect(screen.getByText(/cannot yet be carried over/)).toBeVisible();
  const action = screen.getByRole('button', { name: 'Make and play it' });
  expect(action).toBeDisabled();
  fireEvent.click(action);
  expect(onEffect).not.toHaveBeenCalled();
});
