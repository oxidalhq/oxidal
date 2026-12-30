// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import {
  calibration,
  keepReady,
  publishRig,
  recallReadyRig,
  rigAudioCommand,
  rigAudioState,
  rigDocument,
  rigLibrary,
  rigNativeSources,
  setKeepReady,
  voiceCaptures,
} from '../../api';
import { publishBankLoading } from '../../lib/bankLoadingFeed';
import { BankSection } from './BankSection';

vi.mock('../../api', () => ({
  parseBankLoading: (value: unknown) => value,
  calibration: vi.fn(),
  keepReady: vi.fn(),
  publishRig: vi.fn(),
  rigNativeSources: vi.fn(async () => []),
  voiceCaptures: vi.fn(async () => ({ captures: [] })),
  setKeepReady: vi.fn(),
  rigAudioCommand: vi.fn(),
  recallReadyRig: vi.fn(),
  rigAudioState: vi.fn(async () => ({
    phase: 'running',
    configured: {
      revision: 'a',
      stream: { input: { period_frames: 64, sample_rate: 48000 } },
    },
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

async function selectSource(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
) {
  await user.click(screen.getByRole('combobox', { name: 'Preset source' }));
  await user.click(await screen.findByRole('option', { name }));
}

function chain(
  name: string,
  key: string,
  kind: 'owned' | 'original' = 'original',
  embedded = 64,
) {
  const sha256 = key.repeat(64);
  return {
    source: { kind, preset: sha256 },
    preset: {
      name,
      sha256,
      size_bytes: 100,
      block_count: 1,
      embedded_bytes: embedded,
      playback_available: true,
    },
  };
}

it('adds across sources in click order and reuses the saved copy after a failed bank write', async () => {
  const user = userEvent.setup();
  const mine = '1'.repeat(64),
    factory = '2'.repeat(64),
    converted = '3'.repeat(64);
  const source = chain('Blues chain', '4');
  const saved = [
    { revision: mine, name: 'Home rig', origin: 'mine' },
    { revision: factory, name: 'Stage rig', origin: 'oxidal_example' },
  ];
  vi.mocked(keepReady).mockResolvedValue({ revisions: [] });
  vi.mocked(rigLibrary).mockResolvedValueOnce({
    native_profile: 'test',
    presets: saved,
  } as never);
  vi.mocked(rigNativeSources).mockResolvedValueOnce([source] as never);
  vi.mocked(publishRig).mockResolvedValueOnce({ revision: converted } as never);
  vi.mocked(setKeepReady).mockRejectedValueOnce(new Error('Storage busy.'));
  const open = vi.fn();
  render(<BankSection connected onOpenRig={open} />);
  const add = await screen.findByRole('button', { name: 'Add presets' });
  expect(rigNativeSources).not.toHaveBeenCalled();
  await user.click(add);
  await user.click(await screen.findByRole('checkbox', { name: 'Home rig' }));
  await selectSource(user, 'TONE3000');
  await user.click(
    await screen.findByRole('checkbox', { name: /Blues chain/ }),
  );
  await selectSource(user, 'Oxidal');
  await user.click(await screen.findByRole('checkbox', { name: 'Stage rig' }));
  expect(publishRig).not.toHaveBeenCalled();
  const catalog = {
    presets: [
      ...saved,
      { revision: converted, name: 'Blues chain', origin: 'mine' },
    ],
  };
  vi.mocked(rigLibrary)
    .mockResolvedValueOnce(catalog as never)
    .mockResolvedValueOnce(catalog as never);
  await user.click(
    screen.getByRole('button', { name: 'Create and add 3 to the bank' }),
  );
  const dialog = within(screen.getByRole('dialog'));
  await dialog.findByText(/Storage busy.*Saved 1 rig in Mine/);
  await user.click(dialog.getByRole('button', { name: 'Add 3 to the bank' }));
  await screen.findByRole('button', { name: 'Pin Blues chain' });
  expect(publishRig).toHaveBeenCalledTimes(1);
  expect(publishRig).toHaveBeenCalledWith(
    expect.objectContaining({ resources: { 'preset-0': source.source } }),
  );
  expect(vi.mocked(setKeepReady).mock.calls.at(-1)?.[0]).toEqual([
    mine,
    converted,
    factory,
  ]);
  expect(open).not.toHaveBeenCalled();
  expect(rigAudioCommand).not.toHaveBeenCalled();
});

it('keeps copies in Mine, excludes individual captures and explains missing files before adding', async () => {
  const user = userEvent.setup();
  const capture = chain('Only an amp', '4', 'owned');
  vi.mocked(rigNativeSources).mockResolvedValueOnce([
    capture,
    chain('Owned chain', '5', 'owned'),
    chain('Unresolved', '6', 'original', 0),
  ] as never);
  vi.mocked(voiceCaptures).mockResolvedValueOnce({
    captures: [{ source: capture }],
  } as never);
  render(<BankSection connected onOpenRig={() => {}} />);
  await user.click(await screen.findByRole('button', { name: 'Add presets' }));
  expect(
    await screen.findByRole('checkbox', { name: /Owned chain/ }),
  ).toBeEnabled();
  expect(screen.queryByText('Only an amp')).toBeNull();
  await selectSource(user, 'TONE3000');
  expect(screen.queryByText('Owned chain')).toBeNull();
  expect(
    await screen.findByRole('checkbox', { name: /Unresolved.*Missing models/ }),
  ).toBeDisabled();
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(publishRig).not.toHaveBeenCalled();
  expect(setKeepReady).not.toHaveBeenCalled();
});

it('distinguishes duplicate saved names before selection and keeps the selection across searches', async () => {
  const user = userEvent.setup();
  vi.mocked(rigLibrary).mockResolvedValueOnce({
    presets: ['12345678abc', '87654321def'].map((revision, i) => ({
      revision,
      name: 'Blue',
      origin: 'mine',
      topology: i ? 'scenes' : 'serial',
      native_instances: 1,
      lv2_instances: 3,
      scenes: i ? ['Clean', 'Lead'] : [],
    })),
  } as never);
  render(<BankSection connected onOpenRig={() => {}} />);
  await user.click(await screen.findByRole('button', { name: 'Add presets' }));
  const serial = await screen.findByRole('checkbox', {
    name: /Blue · 12345678.*Serial chain/,
  });
  await user.click(serial);
  const search = screen.getByRole('searchbox', { name: 'Find a preset' });
  await user.type(search, '2 scenes');
  expect(screen.queryByRole('checkbox', { name: /12345678/ })).toBeNull();
  expect(
    screen.getByRole('checkbox', { name: /Blue · 87654321.*2 scenes/ }),
  ).not.toBeChecked();
  await user.clear(search);
  expect(screen.getByRole('checkbox', { name: /12345678/ })).toBeChecked();
});

it('resolves saved scene IDs on load without inspecting every rig', async () => {
  const previous = await keepReady();
  vi.mocked(keepReady).mockResolvedValue({
    ...previous,
    entries: previous.entries?.map((e) =>
      e.revision === 'b' ? { ...e, scene: 'scene-1' } : e,
    ),
  });
  render(<BankSection connected onOpenRig={() => {}} />);
  expect(await screen.findByText('Mine · Lead · 10 ms')).toBeInTheDocument();
  expect(rigDocument).toHaveBeenCalledExactlyOnceWith('b');
  expect(setKeepReady).not.toHaveBeenCalled();
});

it('explains how to recover when the Pi estimate admits no other rig', async () => {
  const user = userEvent.setup();
  vi.mocked(rigAudioState).mockResolvedValueOnce({
    phase: 'running',
    configured: {
      revision: 'a',
      stream: { input: { period_frames: 96, sample_rate: 48000 } },
    },
    control: { prepared: [] },
  } as never);
  vi.mocked(rigLibrary).mockResolvedValueOnce({
    presets: ['a', 'b', 'c', 'd', 'e', 'f'].map((revision) => ({
      revision,
      name: 'Rig ' + revision,
      origin: 'mine',
      native_instances: 4,
      lv2_instances: 0,
    })),
  } as never);
  render(<BankSection connected onOpenRig={() => {}} />);
  await user.click(
    await screen.findByRole('button', { name: 'Plan the next restart' }),
  );
  const guide = screen.getByRole('button', {
    name: 'Use Pi 5 rehearsal estimate',
  });
  await user.click(guide);
  expect(
    screen.getByText(/No other bank rig fits.*Turn off the Pi 5/),
  ).toBeVisible();
  expect(screen.queryByText(/Pin a waiting rig/)).toBeNull();
  expect(
    screen.queryByRole('button', { name: /Prepare & restart/ }),
  ).toBeNull();
  await user.click(guide);
  expect(
    screen.getByRole('button', { name: /Prepare & restart/ }),
  ).toBeEnabled();
  expect(rigAudioCommand).not.toHaveBeenCalled();
});

it('recalls only worker-confirmed ready entries', async () => {
  const open = vi.fn();
  const user = userEvent.setup();
  render(<BankSection connected onOpenRig={open} />);
  await screen.findByText(
    '6 total · 1 playing · 1 ready · 3 not loaded · 1 unavailable',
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
  expect(calibration).not.toHaveBeenCalled();
  expect(rigAudioCommand).not.toHaveBeenCalled();
  expect(setKeepReady).not.toHaveBeenCalled();
});

const levels = (ids = ['a', 'b', 'c', 'd', 'e', 'f']) => ({
  progress: { running: false, total: 0, done: 0, measured: 0 },
  entries: ids.map((revision) => ({
    key: revision,
    name: revision,
    lufs: -26,
    offset_db: 1,
    verified_rig: { revision, opening: true },
  })),
});

async function confirmPreparation(
  user: ReturnType<typeof userEvent.setup>,
  skip = false,
) {
  await user.click(
    await screen.findByRole('button', { name: 'Prepare & restart audio…' }),
  );
  const dialog = within(screen.getByRole('dialog'));
  const option = dialog.getByRole('checkbox', {
    name: 'Even out levels before restarting',
  });
  expect(option).toBeChecked();
  if (skip) await user.click(option);
  await user.click(dialog.getByRole('button', { name: 'Prepare & restart' }));
}

it('checks the current bank member and only the planned alternatives before restarting', async () => {
  const user = userEvent.setup();
  vi.mocked(calibration).mockResolvedValueOnce(levels());
  render(<BankSection connected onOpenRig={() => {}} />);
  await confirmPreparation(user);
  await waitFor(() => expect(rigAudioCommand).toHaveBeenCalledOnce());
  expect(calibration).toHaveBeenCalledExactlyOnceWith(
    { run_bank: ['a', 'b', 'c', 'd', 'e'] },
    expect.any(AbortSignal),
  );
  expect(rigAudioCommand).toHaveBeenCalledWith(expect.anything(), {
    kind: 'prepare_bank',
    revisions: ['b', 'c', 'd', 'e'],
  });
});

it('does not restart after a failed measurement unless the next confirmation explicitly skips it', async () => {
  const user = userEvent.setup();
  vi.mocked(calibration).mockResolvedValueOnce({
    ...levels(),
    progress: { ...levels().progress, failed: ['Rig b missing capture'] },
  });
  render(<BankSection connected onOpenRig={() => {}} />);
  await confirmPreparation(user);
  expect(await screen.findByText(/Rig b missing capture/)).toBeVisible();
  expect(rigAudioCommand).not.toHaveBeenCalled();
  await confirmPreparation(user, true);
  await waitFor(() => expect(rigAudioCommand).toHaveBeenCalledOnce());
  expect(calibration).toHaveBeenCalledOnce();
});

it('names the missing starting scene and refuses an unverified restart', async () => {
  const user = userEvent.setup();
  const previous = await keepReady();
  vi.mocked(keepReady).mockResolvedValue({
    ...previous,
    entries: previous.entries?.map((entry) =>
      entry.revision === 'b' ? { ...entry, scene: 'scene-1' } : entry,
    ),
  });
  vi.mocked(calibration).mockResolvedValueOnce(levels());
  render(<BankSection connected onOpenRig={() => {}} />);
  await confirmPreparation(user);
  expect(
    await screen.findByText(/No current measurement for Rig b/),
  ).toBeVisible();
  expect(rigAudioCommand).not.toHaveBeenCalled();
});

it('checks for bank changes again after measuring', async () => {
  const user = userEvent.setup();
  vi.mocked(calibration).mockImplementationOnce(async () => {
    vi.mocked(keepReady).mockResolvedValue({ revisions: ['a'] });
    return levels();
  });
  render(<BankSection connected onOpenRig={() => {}} />);
  await confirmPreparation(user);
  expect(await screen.findByText(/bank or rig changed/i)).toBeVisible();
  expect(rigAudioCommand).not.toHaveBeenCalled();
});

it.each(['leaving the page', 'a short connection drop'])(
  'still loads the bank after %s during the level check',
  async (interruption) => {
    const user = userEvent.setup();
    let finish: (value: ReturnType<typeof levels>) => void = () => {};
    vi.mocked(calibration).mockImplementationOnce(
      () => new Promise((resolve) => (finish = resolve)) as never,
    );
    const page = (connected: boolean) => (
      <BankSection connected={connected} onOpenRig={() => {}} />
    );
    const view = render(page(true));
    await confirmPreparation(user);
    await waitFor(() => expect(calibration).toHaveBeenCalledOnce());
    if (interruption === 'leaving the page') view.unmount();
    else view.rerender(page(false));
    finish(levels());
    await waitFor(() => expect(rigAudioCommand).toHaveBeenCalledOnce());
    expect(rigAudioCommand).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ kind: 'prepare_bank' }),
    );
  },
);

it('loads after measuring although the playing rig changed its settings', async () => {
  const user = userEvent.setup();
  const before = await rigAudioState();
  vi.mocked(rigAudioState).mockResolvedValue({ ...before, revision: 7 });
  vi.mocked(calibration).mockImplementationOnce(async () => {
    vi.mocked(rigAudioState).mockResolvedValue({ ...before, revision: 9 });
    return levels();
  });
  try {
    render(<BankSection connected onOpenRig={() => {}} />);
    await confirmPreparation(user);
    await waitFor(() => expect(rigAudioCommand).toHaveBeenCalledOnce());
    expect(rigAudioCommand).toHaveBeenCalledWith(
      expect.objectContaining({ revision: 9 }),
      expect.objectContaining({ kind: 'prepare_bank' }),
    );
  } finally {
    vi.mocked(rigAudioState).mockResolvedValue(before);
  }
});

it('shows the count while measuring and can load without waiting', async () => {
  const user = userEvent.setup();
  const progress = { ...levels().progress, total: 119, done: 3 };
  vi.mocked(calibration)
    .mockResolvedValueOnce({
      entries: [],
      progress: { ...progress, running: true, current: 'Rig b' },
    })
    .mockResolvedValueOnce({ entries: [], progress });
  render(<BankSection connected onOpenRig={() => {}} />);
  await confirmPreparation(user);
  expect(
    await screen.findByText(
      'Evening out bank levels · 3 of 119 scenes · Rig b',
    ),
  ).toBeVisible();
  expect(rigAudioCommand).not.toHaveBeenCalled();
  await user.click(
    screen.getByRole('button', { name: 'Load now without evening out' }),
  );
  await waitFor(() => expect(rigAudioCommand).toHaveBeenCalledOnce());
  expect(calibration).toHaveBeenLastCalledWith(
    'cancel',
    expect.any(AbortSignal),
  );
  expect(
    screen.queryByRole('button', { name: 'Load now without evening out' }),
  ).toBeNull();
});

it('says how much of the bank a restart loads', async () => {
  const user = userEvent.setup();
  render(<BankSection connected onOpenRig={() => {}} />);
  const open = async () => {
    await user.click(
      await screen.findByRole('button', { name: 'Prepare & restart audio…' }),
    );
    return screen.getByRole('dialog');
  };
  expect(await open()).toHaveTextContent(
    'Loads 5 of the 6 presets in this bank. To load them all, cancel and turn on Prepare whole bank.',
  );
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  // In sight without opening a section.
  await user.click(screen.getByRole('button', { name: 'Prepare whole bank' }));
  expect(await open()).toHaveTextContent('Loads all 6 presets in this bank.');
  expect(rigAudioCommand).not.toHaveBeenCalled();
});

it('keeps Waiting for presets queued in a load that is running', async () => {
  const state = (
    revision: string,
    state: 'ready' | 'preparing' | 'waiting',
  ) => ({
    revision,
    state,
  });
  publishBankLoading({
    state: 'preparing',
    ready: 1,
    total: 4,
    elapsed_ms: 900,
    presets: [
      state('a', 'ready'),
      state('b', 'preparing'),
      state('c', 'waiting'),
      state('d', 'waiting'),
    ],
  });
  try {
    render(<BankSection connected onOpenRig={() => {}} />);
    expect(
      await screen.findByText(
        '6 total · 0 playing · 1 ready · 2 not loaded · 2 waiting · 1 preparing',
      ),
    ).toBeVisible();
  } finally {
    act(() => publishBankLoading(null));
  }
});

it('explains on return why a load failed while the page was closed', async () => {
  const user = userEvent.setup();
  let fail: (cause: Error) => void = () => {};
  vi.mocked(calibration).mockImplementationOnce(
    () => new Promise((_, reject) => (fail = reject)),
  );
  const view = render(<BankSection connected onOpenRig={() => {}} />);
  await confirmPreparation(user);
  await waitFor(() => expect(calibration).toHaveBeenCalledOnce());
  view.unmount();
  fail(new Error('Rig b missing capture'));
  render(<BankSection connected onOpenRig={() => {}} />);
  expect(await screen.findByText(/Rig b missing capture/)).toBeVisible();
  expect(rigAudioCommand).not.toHaveBeenCalled();
});

it('can even out an already prepared bank without requesting a restart', async () => {
  const user = userEvent.setup();
  vi.mocked(keepReady).mockResolvedValue({ revisions: ['a', 'b'] });
  vi.mocked(calibration).mockResolvedValueOnce(levels());
  render(<BankSection connected onOpenRig={() => {}} />);
  await user.click(
    await screen.findByRole('button', { name: 'Even out bank…' }),
  );
  expect(screen.getByText(/silent render/)).toBeVisible();
  expect(calibration).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Even out bank' }));
  expect(await screen.findByText(/Bank levels checked/)).toBeVisible();
  expect(calibration).toHaveBeenCalledExactlyOnceWith(
    { run_bank: ['a', 'b'] },
    expect.any(AbortSignal),
  );
  expect(rigAudioCommand).not.toHaveBeenCalled();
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

it('adds a Library preset without replacing any of the 32 bank rigs', async () => {
  const user = userEvent.setup();
  const revisions = ['a', ...Array.from({ length: 31 }, (_, i) => 'slot-' + i)];
  const entries = revisions.map((revision) => ({
    revision,
    id: 'key-' + revision,
    pinned: false,
  }));
  vi.mocked(keepReady).mockResolvedValue({ revisions, entries });
  vi.mocked(rigLibrary).mockResolvedValueOnce({
    presets: [...revisions, 'atlas'].map((revision) => ({
      revision,
      name: revision,
      origin: 'mine',
    })),
  } as never);
  render(<BankSection connected onOpenRig={() => {}} />);
  await user.click(
    await screen.findByRole('button', { name: 'Prepare whole bank' }),
  );
  await user.click(
    screen.getByRole('button', { name: 'Plan the next restart' }),
  );
  await user.selectOptions(
    screen.getByLabelText('Extra Library preset'),
    'atlas',
  );
  await confirmPreparation(user, true);
  await waitFor(() => expect(rigAudioCommand).toHaveBeenCalledOnce());
  expect(rigAudioCommand).toHaveBeenCalledWith(expect.anything(), {
    kind: 'prepare_bank',
    active_position: 31,
    library: 'atlas',
    revisions: expect.arrayContaining(revisions.slice(1)),
  });
  expect(setKeepReady).not.toHaveBeenCalled();
}, 15000);
