// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import {
  capabilities,
  nativeCommand,
  nativeState,
  type Preset,
  publishRig,
  releaseNativeDraft,
  rigLibrary,
} from './api';
import { NativeEditor } from './NativeEditor';

vi.mock('./api', () => ({
  capabilities: vi.fn(),
  nativeState: vi.fn(),
  nativeCommand: vi.fn(),
  publishRig: vi.fn(),
  releaseNativeDraft: vi.fn().mockResolvedValue(undefined),
  rigLibrary: vi.fn(),
}));
vi.mock('./AssetArtwork', () => ({ ArtworkDeck: () => null }));
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(capabilities).mockResolvedValue({ native_editor: true } as never);
});
afterEach(cleanup);

const snapshot = (over: object = {}) =>
  ({
    session: 's',
    revision: 1,
    block_controls: [],
    parameters: [],
    owned: [],
    can_undo: false,
    can_redo: false,
    dirty: false,
    live_audio: false,
    state_captures: 0,
    loaded: null,
    ...over,
  }) as never;

const staged = { sha256: 'b'.repeat(64), size_bytes: 12, name: 'Amp (edited)' };

it('opens a bundled file and stages edited bytes for the containing rig', async () => {
  vi.mocked(nativeState).mockResolvedValue(snapshot());
  vi.mocked(nativeCommand).mockImplementation(async (_state, action) =>
    action.kind === 'load_resource'
      ? snapshot({ revision: 2, loaded: 'bundle:a', dirty: true })
      : snapshot({
          revision: 3,
          loaded: 'bundle:a',
          staged_preset: staged,
        }),
  );
  const applied = vi.fn();
  render(
    <NativeEditor
      presets={[]}
      connected
      open={{
        preset: { sha256: 'a', name: 'Amp', size_bytes: 10 },
        source: { kind: 'bundle', revision: 'rev', resource: 'tone' },
      }}
      onDraft={applied}
    />,
  );
  await waitFor(() =>
    expect(nativeCommand).toHaveBeenCalledWith(expect.anything(), {
      kind: 'load_resource',
      revision: 'rev',
      resource: 'tone',
    }),
  );
  const save = screen.getByRole('button', { name: 'Apply to draft' });
  await waitFor(() => expect(save).toBeEnabled());
  fireEvent.click(save);
  await waitFor(() => expect(applied).toHaveBeenCalledWith(staged));
  // Opening happens once, not on every state refresh.
  expect(
    vi
      .mocked(nativeCommand)
      .mock.calls.filter(([, a]) => a.kind === 'load_resource'),
  ).toHaveLength(1);
  expect(publishRig).not.toHaveBeenCalled();
});

it('retries the same standalone save and releases the file after success', async () => {
  const original = 'a'.repeat(64);
  vi.mocked(nativeState).mockResolvedValue(
    snapshot({ loaded: original, dirty: true }),
  );
  vi.mocked(nativeCommand).mockResolvedValue(
    snapshot({
      revision: 2,
      loaded: original,
      staged_preset: staged,
    }),
  );
  vi.mocked(rigLibrary).mockResolvedValue({
    presets: [],
    native_profile: 'profile',
  });
  vi.mocked(publishRig)
    .mockRejectedValueOnce(new Error('Save response lost'))
    .mockImplementation(async (request) => ({
      revision: 'saved',
      manifest: JSON.parse(request.manifest_json),
    }));
  const saved = vi.fn();
  render(
    <NativeEditor
      presets={[{ sha256: original, name: 'Amp' } as never]}
      connected
      onSaved={saved}
    />,
  );
  const save = await screen.findByRole('button', {
    name: 'Save as Oxidal preset',
  });
  await waitFor(() => expect(save).toBeEnabled());
  fireEvent.click(save);
  await screen.findByRole('alert');
  expect(releaseNativeDraft).not.toHaveBeenCalled();
  await waitFor(() => expect(save).toBeEnabled());
  fireEvent.click(save);
  await waitFor(() => expect(saved).toHaveBeenCalled());
  expect(publishRig).toHaveBeenCalledWith(
    expect.objectContaining({
      source: { kind: 'original', id: original },
      resources: {
        'preset-0': { kind: 'offline_native', preset: staged.sha256 },
      },
    }),
  );
  expect(nativeCommand).toHaveBeenCalledOnce();
  expect(vi.mocked(publishRig).mock.calls[0]).toEqual(
    vi.mocked(publishRig).mock.calls[1],
  );
  expect(releaseNativeDraft).toHaveBeenCalledWith(staged.sha256);
});

it('requires a Library source after an embedded draft closes', async () => {
  vi.mocked(nativeState).mockResolvedValue(
    snapshot({ loaded: `bundle:${staged.sha256}`, dirty: true }),
  );
  render(<NativeEditor presets={[staged as Preset]} connected />);
  await waitFor(() => expect(nativeState).toHaveBeenCalled());
  expect(
    screen.getByRole('button', { name: 'Save as Oxidal preset' }),
  ).toBeDisabled();
});
