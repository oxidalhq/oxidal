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
  expect(screen.getByText(/All model slots are filled/)).toBeVisible();
  expect(
    screen.queryByRole('button', { name: /Amp, pedal or rig capture/ }),
  ).toBeNull();
  fireEvent.click(
    screen.getByRole('button', { name: /Branch a parallel path/ }),
  );
  fireEvent.click(await screen.findByRole('button', { name: /Oxidal Echo/i }));
  expect(screen.getByText(/in a split beside it/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Add and play' }));
  expect(onEffect).toHaveBeenCalledWith(plugin, 'split');
});

it('offers to add and play an effect with the edited native sound', async () => {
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
  expect(
    screen.getByText(/Your current edits go with the sounding chain/),
  ).toBeVisible();
  const action = screen.getByRole('button', { name: 'Add and play' });
  expect(action).toBeEnabled();
  fireEvent.click(action);
  expect(onEffect).toHaveBeenCalledWith(plugin, 'split');
});
