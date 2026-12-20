import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import {
  keepReady,
  recallReadyRig,
  rigAudioCommand,
  setKeepReady,
} from '../../api';
import { BankSection } from './BankSection';

vi.mock('../../api', () => ({
  keepReady: vi.fn(),
  setKeepReady: vi.fn(),
  rigAudioCommand: vi.fn(),
  recallReadyRig: vi.fn(),
  rigAudioState: vi.fn(async () => ({
    phase: 'running',
    configured: { revision: 'a' },
    control: {
      prepared: [{ revision: 'b' }, { revision: 'c', error: 'No memory' }],
    },
  })),
  rigLibrary: vi.fn(async () => ({
    presets: ['a', 'b', 'c', 'd', 'e', 'f'].map((revision) => ({
      revision,
      name: 'Rig ' + revision,
      origin: 'mine',
    })),
  })),
  rigDocument: vi.fn(async () => ({
    manifest: {
      extensions: {
        'urn:oxidal:scenes:1': { scenes: [{ id: 'scene-1', name: 'Lead' }] },
      },
    },
  })),
}));
beforeEach(() => {
  const revisions = ['a', 'b', 'c', 'd', 'e', 'f'];
  const device = {
    revisions,
    entries: revisions.map((revision) => ({
      id: 'key-' + revision,
      revision,
      pinned: false,
    })),
  };
  vi.mocked(keepReady).mockResolvedValue(device);
  vi.mocked(setKeepReady).mockImplementation(async (revisions, entries) => {
    const updated = { revisions, entries };
    vi.mocked(keepReady).mockResolvedValue(updated);
    return updated;
  });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('recalls only worker-confirmed ready entries', async () => {
  const open = vi.fn();
  const user = userEvent.setup();
  render(<BankSection connected onOpenRig={open} />);
  await screen.findByText(
    '6 total · 1 playing · 1 ready · 3 waiting · 1 unavailable',
  );
  expect(screen.getAllByText(/In the next restart plan/)).toHaveLength(2);
  expect(screen.getByText(/Outside the default startup group/)).toBeVisible();
  for (const k of ['a', 'c', 'd', 'e', 'f'])
    expect(
      screen.getByRole('button', { name: 'Switch to Rig ' + k }),
    ).toBeDisabled();
  await user.click(screen.getByRole('button', { name: 'Switch to Rig b' }));
  await waitFor(() => expect(open).toHaveBeenCalledOnce());
  expect(recallReadyRig).toHaveBeenCalledWith({
    id: 'key-b',
    revision: 'b',
    playing: 'a',
  });
  expect(rigAudioCommand).not.toHaveBeenCalled();
});

it('leaves audio running if another client reorders the bank during confirmation', async () => {
  const user = userEvent.setup();
  render(<BankSection connected onOpenRig={() => {}} />);
  await user.click(
    await screen.findByRole('button', { name: 'Prepare & restart audio…' }),
  );
  const previous = await keepReady();
  vi.mocked(keepReady).mockResolvedValue({
    revisions: [...previous.revisions].reverse(),
    entries: previous.entries?.slice().reverse(),
  });
  await user.click(
    within(screen.getByRole('dialog')).getByRole('button', {
      name: 'Prepare & restart',
    }),
  );
  expect(await screen.findByText(/bank or rig changed/i)).toBeVisible();
  expect(rigAudioCommand).not.toHaveBeenCalled();
  expect(setKeepReady).not.toHaveBeenCalled();
});

it('keeps the slot identity, scene and fade when moving a pinned rig', async () => {
  const user = userEvent.setup();
  render(<BankSection connected onOpenRig={() => {}} />);
  await user.click(await screen.findByRole('button', { name: 'Pin Rig f' }));
  await screen.findByRole('button', { name: 'Unpin Rig f' });
  await user.click(
    screen.getByLabelText('Edit scene, fade and order for Rig f'),
  );
  const lead = await screen.findByRole('option', { name: 'Lead' });
  await user.selectOptions(lead.closest('select')!, lead);
  const fade = within(lead.closest('li')!).getByRole('spinbutton');
  await user.clear(fade);
  await user.type(fade, '33{Enter}');
  await user.click(screen.getByRole('button', { name: 'Move Rig f up' }));
  await waitFor(() => expect(setKeepReady).toHaveBeenCalledTimes(4));
  const [order, entries] = vi.mocked(setKeepReady).mock.calls[3]!;
  expect(order).toEqual(['a', 'b', 'c', 'd', 'f', 'e']);
  expect(entries?.[4]).toEqual({
    id: 'key-f',
    revision: 'f',
    scene: 'scene-1',
    fade_ms: 33,
    pinned: true,
  });
  await user.click(
    screen.getByRole('button', { name: 'Prepare & restart audio…' }),
  );
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByText('Rig f')).toBeVisible();
  expect(within(dialog).queryByText('Rig e')).toBeNull();
  await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(rigAudioCommand).not.toHaveBeenCalled();
});
