// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import {
  type AudioState,
  playbackCommand,
  playbackState,
  presetArtwork,
  publishRig,
  removalPreview,
  removePreset,
  rigAudioState,
  rigLibrary,
  startOxidalWorkingRig,
} from './api';
import { LiveRig } from './LiveRig';
import type { PresetChoice } from './presetChoices';
import { WorkspaceMemory } from './workspaceMemory';
// Mute/Protect have their own tests; the Rig header only places them.
vi.mock('./features/stage/StageControls', () => ({
  StageControls: () => null,
}));
vi.mock('./api', () => ({
  keepReady: vi.fn(async () => ({ revisions: [] })),
  // The edge lanes ask for the controller's name.
  midiDevices: vi.fn(async () => ({ inputs: [], outputs: [] })),
  presetArtwork: vi.fn(),
  playbackCommand: vi.fn(),
  playbackState: vi.fn(),
  removalPreview: vi.fn(),
  removePreset: vi.fn(),
  publishRig: vi.fn(),
  rigAudioState: vi.fn(),
  rigLibrary: vi.fn(),
  startOxidalWorkingRig: vi.fn(),
}));
vi.mock('./RigPresetSelector', () => ({
  RigPresetSelector: ({
    phase,
    disabled,
    onSelect,
  }: {
    phase: string;
    disabled: boolean;
    onSelect: (choice: PresetChoice) => void;
  }) =>
    phase === 'stopped' ? (
      <button
        disabled={disabled}
        onClick={() =>
          onSelect({
            kind: 'tone3000',
            id: 'next-tone',
            owned: true,
            name: 'Next tone',
            origin: 'mine',
          })
        }
      >
        Choose Next tone
      </button>
    ) : null,
}));
vi.mock('./GuitarSettings', () => ({
  GuitarPicker: () => null,
  GuitarLane: () => null,
}));
vi.mock('./SceneMidi', () => ({ MidiControls: () => null }));
vi.mock('./NativeAuthoring', () => ({ NativeAuthoring: () => null }));
vi.mock('./AssetArtwork', () => ({
  ArtworkDeck: () => <span>Artwork preview</span>,
}));
vi.mock('./ModelPicker', () => ({
  ModelPicker: ({
    onAudition,
  }: {
    onAudition: (asset: string) => Promise<void>;
  }) => (
    <button onClick={() => void onAudition('chosen-model')}>
      Choose model
    </button>
  ),
}));
vi.mock('./AdjustmentDialog', () => ({
  AdjustmentDialog: ({
    title,
    children,
  }: {
    title: string;
    children: ReactNode;
  }) => (
    <div role="dialog" aria-label={title}>
      {children}
    </div>
  ),
}));
const opening = {
  phase: 'running',
  session: 's',
  revision: 10,
  modified: true,
  configured: {
    preset_id: 'saved-tone',
    owned: true,
    draft: false,
    working: 'working-edit',
    stream: { buffer: 128 },
    midi: { input: 'choco' },
  },
  preset_name: 'My tone',
  controls: [
    {
      target: 'outputLevel',
      label: 'Output level',
      display: '0 dB',
      value: 0.5,
      toggle: false,
    },
    {
      target: 'block:amp:enabled',
      label: 'Amp · left · enabled',
      display: 'On',
      value: 1,
      toggle: true,
    },
    {
      target: 'block:amp:inputGain',
      label: 'Amp · left · inputGain',
      display: '0 dB',
      value: 0.5,
      toggle: false,
    },
  ],
  authoring: { can_undo: true, can_redo: false },
} as unknown as AudioState;
beforeEach(() => {
  localStorage.clear();
  vi.mocked(presetArtwork).mockResolvedValue([]);
  vi.mocked(playbackState).mockResolvedValue(opening);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});
function show(focus = false) {
  return render(
    <LiveRig
      focus={focus}
      connected
      onPlaying={() => {}}
      onLibrary={() => {}}
      onAudioSetup={() => {}}
    />,
  );
}
it('keeps a native preset on the Focus canvas through folding and reopening the editor', async () => {
  show(true);
  const canvas = await screen.findByRole('region', { name: 'Focus rig' });
  const amp = within(canvas).getByRole('button', {
    name: 'TONE3000 · Model Amp',
  });
  expect(amp).toHaveTextContent('0 dB');
  expect(amp.getAttribute('aria-description')).toContain('0 dB');
  fireEvent.click(amp);
  expect(screen.getByRole('button', { name: 'Change Amp…' })).toBeVisible();
  fireEvent.click(
    within(canvas).getByRole('button', { name: 'Fold controls' }),
  );
  expect(screen.queryByRole('button', { name: 'Change Amp…' })).toBeNull();
  fireEvent.click(within(canvas).getByRole('button', { name: 'Controls' }));
  expect(screen.getByRole('button', { name: 'Change Amp…' })).toBeVisible();
  fireEvent.keyDown(screen.getByRole('button', { name: 'Close controls' }), {
    key: 'Escape',
  });
  expect(screen.queryByRole('button', { name: 'Change Amp…' })).toBeNull();
  expect(playbackCommand).not.toHaveBeenCalled();
});

it('keeps native edits in place when the mixed worker is unavailable', async () => {
  vi.mocked(playbackState).mockResolvedValue({
    ...opening,
    experimental: true,
  });
  vi.mocked(rigAudioState).mockResolvedValue({ phase: 'unavailable' } as never);
  show();
  await waitFor(() => expect(rigAudioState).toHaveBeenCalled());
  fireEvent.click(screen.getByRole('button', { name: 'Save copy' }));
  expect(await screen.findByLabelText('Name for sounding copy')).toBeVisible();
  expect(playbackCommand).not.toHaveBeenCalled();
  expect(publishRig).not.toHaveBeenCalled();
});

it('opens a confirmed native edit as an unsaved Oxidal rig using its prepared payload', async () => {
  vi.mocked(rigAudioState).mockResolvedValue({ phase: 'stopped' } as never);
  const source = 'a'.repeat(64);
  const snapshot = 'b'.repeat(64);
  const revision = 'c'.repeat(64);
  const edited = {
    ...opening,
    experimental: true,
    configured: { ...opening.configured!, owned: false, preset_id: source },
  };
  const prepared = {
    ...edited,
    rig_snapshot: { sha256: snapshot, size_bytes: 512 },
  };
  vi.mocked(playbackState).mockResolvedValue(edited);
  vi.mocked(playbackCommand).mockResolvedValue(prepared);
  vi.mocked(rigLibrary).mockResolvedValue({
    native_profile: 'profile',
    presets: [],
  });
  vi.mocked(publishRig).mockResolvedValue({ revision } as never);
  vi.mocked(startOxidalWorkingRig).mockResolvedValue({
    phase: 'running',
  } as never);
  show();
  await waitFor(() =>
    expect(startOxidalWorkingRig).toHaveBeenCalledWith(prepared, revision),
  );
  expect(playbackCommand).toHaveBeenCalledExactlyOnceWith(edited, {
    kind: 'snapshot_for_rig',
    name: 'Working rig',
  });
  expect(publishRig).toHaveBeenCalledWith(
    expect.objectContaining({
      working: true,
      source: { kind: 'original', id: source },
      resources: { 'preset-0': { kind: 'working_native', preset: snapshot } },
    }),
  );
});
it('keeps bypass in the block detail, opens a single model inspector and retains display preference', async () => {
  show();
  // Save a copy is on the chain bar, as on a mixed preset.
  await screen.findByRole('button', { name: /^Save/ });
  expect(
    screen.queryByRole('button', { name: 'Compact' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Change Amp…' }),
  ).not.toBeInTheDocument();
  fireEvent.click(
    screen.getByRole('button', { name: /^Amp TONE3000 · Model 0 dB$/i }),
  );
  expect(screen.getAllByRole('button', { name: 'Change Amp…' })).toHaveLength(
    1,
  );
  expect(
    screen.queryByRole('button', { name: 'Enable Amp' }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole('switch', { name: 'Block on' })).toBeChecked();
  fireEvent.click(screen.getByRole('button', { name: 'Preset actions' }));
  fireEvent.click(screen.getByRole('button', { name: 'Model artwork' }));
  expect(localStorage.getItem('oxidal-chain-view')).toBe('artwork');
  expect(playbackCommand).not.toHaveBeenCalled();
});

it('shows one EQ graph when all native block controls are open on a wide screen', async () => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(min-width: 64rem)',
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  localStorage.setItem('oxidal.rig.all-controls-open', 'true');
  vi.mocked(playbackState).mockResolvedValue({
    ...opening,
    eq: [
      {
        block_id: 'amp',
        eq: {
          enabled: true,
          pre: true,
          bands: [80, 250, 650, 1400, 3200, 7000].map((freqHz) => ({
            type: 'bell',
            freqHz,
            gainDb: 0,
            q: 1,
          })),
        },
      },
    ],
  } as unknown as AudioState);
  try {
    show();
    fireEvent.click(
      await screen.findByRole('button', {
        name: /^Amp TONE3000 · Model 0 dB$/i,
      }),
    );
    const eq = await screen.findByRole('region', { name: 'Block EQ' });
    expect(within(eq).getByRole('button', { name: 'Reset EQ' })).toBeVisible();
    expect(
      document.querySelectorAll('[data-slot="native-eq-graph"]'),
    ).toHaveLength(1);
    expect(
      document.querySelector(
        '[data-slot="block-panel-all"] [data-slot="visual-control"]',
      ),
    ).toBeNull();
  } finally {
    vi.unstubAllGlobals();
  }
});
it('shows one insertion control per gap and does not edit when the chooser is opened or cancelled', async () => {
  vi.mocked(playbackState).mockResolvedValue({
    ...opening,
    configured: {
      ...opening.configured!,
      stream: { ...opening.configured!.stream, input: { sample_rate: 48000 } },
    },
    slots: [{ target: 'free', position: { lane: 0, index: 1 } }],
    authoring: {
      can_undo: true,
      can_redo: false,
      layout: {
        stereo: false,
        left: [
          { id: 'amp', insert: false },
          { id: 'free', insert: true },
        ],
        right: [],
      },
    },
  } as unknown as AudioState);
  show();
  const chain = await screen.findByRole('group', {
    name: 'Sounding tone blocks',
  });
  expect(
    within(chain).getAllByRole('button', { name: /^Add or split at/ }),
  ).toHaveLength(2);
  fireEvent.click(
    within(chain).getByRole('button', { name: 'Add or split at position 1' }),
  );
  expect(
    await screen.findByRole('button', {
      name: /Add NAM|Amp, pedal or rig capture/,
    }),
  ).toBeVisible();
  expect(playbackCommand).not.toHaveBeenCalled();
  fireEvent.keyDown(document, { key: 'Escape' });
  await waitFor(() =>
    expect(
      screen.queryByRole('button', {
        name: /Add NAM|Amp, pedal or rig capture/,
      }),
    ).toBeNull(),
  );
  expect(playbackCommand).not.toHaveBeenCalled();
});
it('offers one slot control when a native lane has no blocks', async () => {
  vi.mocked(playbackState).mockResolvedValue({
    ...opening,
    configured: {
      ...opening.configured!,
      stream: { ...opening.configured!.stream, input: { sample_rate: 48000 } },
    },
    controls: opening.controls.filter(
      (control) => !control.target.startsWith('block:'),
    ),
    slots: [{ target: 'free', position: { lane: 0, index: 0 } }],
    authoring: {
      can_undo: false,
      can_redo: false,
      layout: {
        stereo: false,
        left: [{ id: 'free', insert: true }],
        right: [],
      },
    },
  } as unknown as AudioState);
  show();
  const chain = await screen.findByRole('group', {
    name: 'Sounding tone blocks',
  });
  expect(
    within(chain).getAllByRole('button', { name: 'Add a block here' }),
  ).toHaveLength(1);
  expect(
    within(chain).queryByRole('button', { name: /^Add or split/ }),
  ).toBeNull();
  fireEvent.click(
    within(chain).getByRole('button', { name: 'Add a block here' }),
  );
  expect(
    await screen.findByRole('button', {
      name: /Add NAM|Amp, pedal or rig capture/,
    }),
  ).toBeVisible();
  expect(playbackCommand).not.toHaveBeenCalled();
});
it('places the available slot at the selected gap when a model is chosen', async () => {
  const starting = {
    ...opening,
    configured: {
      ...opening.configured!,
      stream: { ...opening.configured!.stream, input: { sample_rate: 48000 } },
    },
    slots: [{ target: 'free', position: { lane: 0, index: 1 } }],
    authoring: {
      can_undo: true,
      can_redo: false,
      layout: {
        stereo: false,
        left: [
          { id: 'amp', insert: false },
          { id: 'free', insert: true },
        ],
        right: [],
      },
    },
  } as unknown as AudioState;
  const reordered = { ...starting, revision: 11 };
  vi.mocked(playbackState).mockResolvedValue(starting);
  vi.mocked(playbackCommand)
    .mockResolvedValueOnce(reordered)
    .mockResolvedValueOnce({ ...reordered, revision: 12 });
  show();
  fireEvent.click(
    await screen.findByRole('button', { name: 'Add or split at position 1' }),
  );
  fireEvent.click(
    await screen.findByRole('button', {
      name: /Add NAM|Amp, pedal or rig capture/,
    }),
  );
  expect(playbackCommand).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Choose model' }));
  await waitFor(() => expect(playbackCommand).toHaveBeenCalledTimes(2));
  expect(playbackCommand).toHaveBeenNthCalledWith(1, starting, {
    kind: 'authoring',
    action: {
      kind: 'edit',
      edit: { kind: 'reorder', lane: 'left', block_ids: ['free', 'amp'] },
    },
  });
  expect(playbackCommand).toHaveBeenNthCalledWith(2, reordered, {
    kind: 'replace_model',
    assignment: { target: 'free', asset: 'chosen-model' },
  });
});
it('requires explicit discard and starts saved bytes using the stop reply cursor, preserving devices and MIDI', async () => {
  const stopped = { ...opening, phase: 'stopped', revision: 11 } as AudioState;
  vi.mocked(playbackCommand)
    .mockResolvedValueOnce(stopped)
    .mockResolvedValueOnce({ ...opening, modified: false, revision: 12 });
  show();
  const bar = await screen.findByRole('toolbar', { name: 'Chain tools' });
  fireEvent.click(within(bar).getByRole('button', { name: 'Changes' }));
  fireEvent.click(screen.getByRole('button', { name: 'Discard all changes…' }));
  expect(playbackCommand).not.toHaveBeenCalled();
  fireEvent.click(
    screen.getByRole('button', { name: 'Discard edits and reload' }),
  );
  await waitFor(() => expect(playbackCommand).toHaveBeenCalledTimes(2));
  expect(playbackCommand).toHaveBeenNthCalledWith(1, opening, { kind: 'stop' });
  expect(playbackCommand).toHaveBeenNthCalledWith(2, stopped, {
    kind: 'start',
    settings: { ...opening.configured, working: null },
  });
});
it('never starts or retries after a failed stop', async () => {
  vi.mocked(playbackCommand).mockRejectedValue(new Error('Session changed'));
  show();
  const bar = await screen.findByRole('toolbar', { name: 'Chain tools' });
  fireEvent.click(within(bar).getByRole('button', { name: 'Changes' }));
  fireEvent.click(screen.getByRole('button', { name: 'Discard all changes…' }));
  fireEvent.click(
    screen.getByRole('button', { name: 'Discard edits and reload' }),
  );
  await screen.findByText('Could not update the rig. Session changed.');
  expect(playbackCommand).toHaveBeenCalledTimes(1);
});

it('restores valid block context across navigation but never carries it into a different sounding session', async () => {
  const memory = new Map<string, unknown>();
  const props = {
    connected: true,
    onPlaying: vi.fn(),
    onLibrary: vi.fn(),
    onAudioSetup: vi.fn(),
  };
  const view = render(
    <WorkspaceMemory.Provider value={memory}>
      <LiveRig {...props} />
    </WorkspaceMemory.Provider>,
  );
  fireEvent.click(
    await screen.findByRole('button', {
      name: /^Amp TONE3000 · Model 0 dB$/i,
    }),
  );
  expect(screen.getByRole('button', { name: 'Change Amp…' })).toBeVisible();
  view.rerender(
    <WorkspaceMemory.Provider value={memory}>
      <p>Settings</p>
    </WorkspaceMemory.Provider>,
  );
  view.rerender(
    <WorkspaceMemory.Provider value={memory}>
      <LiveRig {...props} />
    </WorkspaceMemory.Provider>,
  );
  await screen.findByRole('button', { name: 'Change Amp…' });
  view.rerender(
    <WorkspaceMemory.Provider value={memory}>
      <p>Settings</p>
    </WorkspaceMemory.Provider>,
  );
  vi.mocked(playbackState).mockResolvedValue({
    ...opening,
    session: 'another-sound',
  });
  view.rerender(
    <WorkspaceMemory.Provider value={memory}>
      <LiveRig {...props} />
    </WorkspaceMemory.Provider>,
  );
  await screen.findByRole('button', { name: /^Amp TONE3000 · Model 0 dB$/i });
  expect(
    screen.queryByRole('button', { name: 'Change Amp…' }),
  ).not.toBeInTheDocument();
  expect(playbackCommand).not.toHaveBeenCalled();
});
it('offers Resume after audio stops so unsaved edits come back without a library trip', async () => {
  const stopped = { ...opening, phase: 'stopped' } as AudioState;
  vi.mocked(playbackState).mockResolvedValue(stopped);
  vi.mocked(playbackCommand).mockResolvedValue(opening);
  show();
  const resume = await screen.findByRole('button', {
    name: `Resume ${opening.preset_name}`,
  });
  expect(screen.getByText(/including\s+unsaved edits/)).toBeInTheDocument();
  fireEvent.click(resume);
  await waitFor(() =>
    expect(playbackCommand).toHaveBeenCalledWith(stopped, { kind: 'resume' }),
  );
});
it('says it is waiting for the interface instead of asking for a Resume', async () => {
  vi.mocked(playbackState).mockResolvedValue({
    ...opening,
    phase: 'stopped',
    configured: null,
    waiting_for_device: true,
  } as AudioState);
  show();
  expect(
    await screen.findByRole('heading', {
      name: 'Waiting for your audio interface',
    }),
  ).toBeVisible();
  expect(screen.getByText(/Audio starts by itself/)).toBeVisible();
});
it('keeps an adjustment usable when beginning it advances the session revision', async () => {
  // The real engine moves the revision forward on gesture begin; the dialog
  // must follow it instead of reporting a changed session (regression).
  vi.mocked(playbackCommand).mockImplementation(async (state) => ({
    ...(state as AudioState),
    revision: (state as AudioState).revision + 1,
  }));
  show();
  fireEvent.click(
    await screen.findByRole('button', {
      name: /^Adjust sounding Output level /,
    }),
  );
  const dialog = await screen.findByRole('dialog', { name: 'Output level' });
  await waitFor(() =>
    expect(playbackCommand).toHaveBeenCalledWith(
      expect.objectContaining({ revision: 10 }),
      expect.objectContaining({ kind: 'authoring' }),
    ),
  );
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Done' })).toBeEnabled(),
  );
  expect(dialog).not.toHaveTextContent('Sounding session changed');
});

it('keeps an automatic Mine copy without touching the immutable source', async () => {
  const copied = {
    ...opening,
    configured: { ...opening.configured, preset_id: 'copy-id' },
    copy_on_edit: {
      copy_id: 'copy-id',
      source_id: 'source-id',
      source_name: 'Provider tone',
    },
  } as AudioState;
  vi.mocked(playbackState).mockResolvedValue(copied);
  vi.mocked(playbackCommand).mockResolvedValue({
    ...copied,
    copy_on_edit: null,
  });
  show();
  expect(
    await screen.findByText('Editing a copy of Provider tone'),
  ).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Keep copy' }));
  await waitFor(() =>
    expect(playbackCommand).toHaveBeenCalledWith(copied, {
      kind: 'resolve_copy',
      keep: true,
    }),
  );
  expect(removalPreview).not.toHaveBeenCalled();
  expect(removePreset).not.toHaveBeenCalled();
});

it('returns to the source before permanently discarding an automatic copy', async () => {
  const copied = {
    ...opening,
    configured: { ...opening.configured, preset_id: 'copy-id' },
    copy_on_edit: {
      copy_id: 'copy-id',
      source_id: 'source-id',
      source_name: 'Provider tone',
    },
  } as AudioState;
  const source = {
    ...opening,
    revision: 11,
    modified: false,
    configured: {
      ...opening.configured,
      preset_id: 'source-id',
      owned: false,
    },
    copy_on_edit: null,
  } as AudioState;
  vi.mocked(playbackState).mockResolvedValue(copied);
  vi.mocked(playbackCommand).mockResolvedValue(source);
  vi.mocked(removalPreview).mockResolvedValue({
    blocked: null,
    token: 'sealed-preview',
  } as Awaited<ReturnType<typeof removalPreview>>);
  vi.mocked(removePreset).mockResolvedValue(
    {} as Awaited<ReturnType<typeof removePreset>>,
  );
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Discard copy' }));
  await waitFor(() =>
    expect(playbackCommand).toHaveBeenCalledWith(copied, {
      kind: 'resolve_copy',
      keep: false,
    }),
  );
  expect(removalPreview).toHaveBeenCalledWith({
    entry_kind: 'owned',
    id: 'copy-id',
  });
  expect(removePreset).toHaveBeenCalledWith({
    entry_kind: 'owned',
    id: 'copy-id',
    expected_preview: 'sealed-preview',
    delete_models: false,
  });
});

it('chooses a saved native tone from the stopped editor without resuming the previous sound', async () => {
  const stopped = { ...opening, phase: 'stopped' } as AudioState;
  vi.mocked(playbackState).mockResolvedValue(stopped);
  vi.mocked(playbackCommand).mockResolvedValue({
    ...opening,
    preset_name: 'Next tone',
  });
  show();
  const choose = await screen.findByRole('button', {
    name: 'Choose Next tone',
  });
  expect(playbackCommand).not.toHaveBeenCalled();
  fireEvent.click(choose);
  await waitFor(() =>
    expect(playbackCommand).toHaveBeenCalledWith(stopped, {
      kind: 'load_preset',
      preset_id: 'next-tone',
      owned: true,
    }),
  );
  expect(playbackCommand).toHaveBeenCalledTimes(1);
});

it('resumes the stopped native working copy when its own row is chosen', async () => {
  const stopped = {
    ...opening,
    phase: 'stopped',
    configured: { ...opening.configured, preset_id: 'next-tone' },
  } as AudioState;
  vi.mocked(playbackState).mockResolvedValue(stopped);
  vi.mocked(playbackCommand).mockResolvedValue(opening);
  show();
  fireEvent.click(
    await screen.findByRole('button', { name: 'Choose Next tone' }),
  );
  await waitFor(() =>
    expect(playbackCommand).toHaveBeenCalledWith(stopped, { kind: 'resume' }),
  );
  expect(playbackCommand).toHaveBeenCalledTimes(1);
});

it('edits a desktop block using the shared field and the native gesture cursor', async () => {
  const begun = { ...opening, revision: opening.revision + 1 };
  const confirmed = {
    ...begun,
    revision: begun.revision + 1,
    modified: true,
    controls: opening.controls.map((control) =>
      control.target === 'block:amp:inputGain'
        ? { ...control, value: 0.5 + 0.5 / 48, display: '+0.5 dB' }
        : control,
    ),
  };
  vi.mocked(playbackCommand)
    .mockResolvedValueOnce(begun)
    .mockResolvedValueOnce(confirmed);
  const { container } = show();
  fireEvent.click(
    await screen.findByRole('button', {
      name: /^Amp TONE3000 · Model 0 dB$/i,
    }),
  );
  expect(
    container.querySelector('[data-slot="block-panel-identity"]'),
  ).toBeVisible();
  expect(screen.getByText('Main line · 1 of 1')).toBeVisible();
  const field = screen.getByRole('slider', { name: 'Amp Input gain' });
  fireEvent.keyDown(field, { key: 'ArrowUp' });
  await waitFor(() =>
    expect(field).toHaveAttribute('aria-valuetext', '0.5 dB'),
  );
  expect(playbackCommand).toHaveBeenNthCalledWith(1, opening, {
    kind: 'authoring',
    action: {
      kind: 'gesture',
      edit: {
        phase: 'begin',
        token: expect.any(String),
        owner: 'live',
        target: 'block:amp:inputGain',
      },
    },
  });
  expect(playbackCommand).toHaveBeenNthCalledWith(2, begun, {
    kind: 'authoring',
    action: {
      kind: 'gesture',
      edit: expect.objectContaining({
        phase: 'commit',
        value: expect.closeTo(0.5 + 0.5 / 48, 6),
      }),
    },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Minimise controls' }));
  expect(field).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Show controls' }));
  fireEvent.click(screen.getByRole('button', { name: /All controls/ }));
  expect(screen.getByRole('dialog', { name: 'Amp' })).toHaveAttribute(
    'data-slot',
    'sheet-content',
  );
  expect(
    within(screen.getByRole('group', { name: 'Block parameters' })).getByRole(
      'slider',
      {
        name: 'Input gain',
      },
    ),
  ).toBeVisible();
});

it('opens the shared phone block sheet with a scrim and commits its slider through native readback', async () => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((media: string) => ({
      matches: media === '(max-width: 47.99rem)',
      media,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
  const begun = { ...opening, revision: opening.revision + 1 };
  const confirmed = {
    ...begun,
    revision: begun.revision + 1,
    controls: opening.controls.map((control) =>
      control.target === 'block:amp:inputGain'
        ? { ...control, value: 0.5 + 0.5 / 48, display: '+0.5 dB' }
        : control,
    ),
  };
  vi.mocked(playbackCommand)
    .mockResolvedValueOnce(begun)
    .mockResolvedValueOnce(confirmed);
  try {
    const { container } = show();
    fireEvent.click(
      await screen.findByRole('button', {
        name: /^Amp TONE3000 · Model 0 dB$/i,
      }),
    );
    const sheet = await screen.findByRole('dialog', { name: 'Amp' });
    expect(sheet).toHaveAttribute('data-side', 'bottom');
    expect(document.querySelector('[data-slot="sheet-overlay"]')).toBeVisible();
    expect(container.querySelector('.rig-sheet')).toBeNull();
    const field = within(
      within(sheet).getByRole('group', { name: 'Quick block parameters' }),
    ).getByRole('slider', { name: 'Input gain' });
    fireEvent.keyDown(field, { key: 'ArrowRight' });
    await waitFor(() => expect(field).toHaveAttribute('aria-valuenow', '0.5'));
    expect(playbackCommand).toHaveBeenCalledTimes(2);
    expect(playbackCommand).toHaveBeenLastCalledWith(begun, {
      kind: 'authoring',
      action: {
        kind: 'gesture',
        edit: expect.objectContaining({
          phase: 'commit',
          value: expect.closeTo(0.5 + 0.5 / 48, 6),
        }),
      },
    });
    const manualEditBegun = { ...confirmed, revision: confirmed.revision + 1 };
    vi.mocked(playbackCommand)
      .mockResolvedValueOnce(manualEditBegun)
      .mockResolvedValueOnce({
        ...manualEditBegun,
        revision: manualEditBegun.revision + 1,
      });
    const exact = screen.getByRole('button', {
      name: /^Edit exact Input gain.*0\.5 dB$/,
    });
    await waitFor(() => expect(exact).toBeEnabled());
    expect(exact).toHaveTextContent('0.5 dB');
    fireEvent.click(exact);
    expect(playbackCommand).toHaveBeenNthCalledWith(3, confirmed, {
      kind: 'authoring',
      action: {
        kind: 'gesture',
        edit: expect.objectContaining({ phase: 'begin' }),
      },
    });
    const editor = await screen.findByRole('dialog', { name: /inputGain/i });
    fireEvent.click(within(editor).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(editor).not.toBeInTheDocument());
    expect(playbackCommand).toHaveBeenLastCalledWith(manualEditBegun, {
      kind: 'authoring',
      action: {
        kind: 'gesture',
        edit: expect.objectContaining({ phase: 'cancel' }),
      },
    });
  } finally {
    vi.unstubAllGlobals();
  }
});
