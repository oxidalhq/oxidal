// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, spyOn, userEvent, within } from 'storybook/test';

import type { NativeSnapshot, Preset } from '../../web/src/api';
import { NativeEditor } from '../../web/src/NativeEditor';

const original = { sha256: 'a'.repeat(64), name: 'Amp', size_bytes: 120 };
const edited: Preset = {
  ...original,
  sha256: 'b'.repeat(64),
  name: 'Amp (edited)',
  framing: 'current',
  parameter_count: 0,
  block_count: 1,
  embedded_bytes: 100,
  playback_available: false,
};

function Draft() {
  const [pending, setPending] = useState('');
  return pending ? (
    <p role="status">{pending} is in this draft. Save the rig to keep it.</p>
  ) : (
    <NativeEditor
      connected
      presets={[]}
      open={{
        preset: original,
        source: { kind: 'bundle', revision: 'original', resource: 'amp' },
      }}
      onDraft={(file) => setPending(file.name)}
    />
  );
}

const meta: Meta = {
  id: 'product-offline-tone3000-draft',
  title: 'Classic/App examples/Offline TONE3000 draft',
  parameters: { layout: 'padded' },
};
export default meta;

export const ApplyToDraft: StoryObj = {
  render: () => <Draft />,
  beforeEach: () => {
    let state: NativeSnapshot = {
      session: 'offline-editor',
      revision: 0,
      dirty: false,
      parameters: [],
      block_controls: [],
      owned: [],
      state_captures: 0,
      live_audio: false,
      can_undo: false,
      can_redo: false,
    };
    const fetch = window.fetch.bind(window);
    const mock = spyOn(window, 'fetch').mockImplementation((url, init) => {
      if (url === '/api/v1/health')
        return Promise.resolve(
          Response.json({
            protocol: 1,
            version: '1',
            audio_available: false,
            midi_transport: 'none',
            native_editor: true,
          }),
        );
      if (url === '/api/v1/native') {
        if (init?.method === 'POST') {
          const { action } = JSON.parse(String(init.body));
          state =
            action.kind === 'load_resource'
              ? {
                  ...state,
                  revision: 1,
                  dirty: true,
                  loaded: `bundle:${original.sha256}`,
                }
              : { ...state, revision: 2, staged_preset: edited };
        }
        return Promise.resolve(Response.json(state));
      }
      return fetch(url, init);
    });
    return () => mock.mockRestore();
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText(/Unsaved tone changes/)).toBeVisible();
    await userEvent.click(
      canvas.getByRole('button', { name: 'Apply to draft' }),
    );
    await expect(await canvas.findByRole('status')).toHaveTextContent(
      'Amp (edited) is in this draft. Save the rig to keep it.',
    );
  },
};
