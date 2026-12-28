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
import { afterEach, expect, it, vi } from 'vitest';

import { AuditionPanel } from './AuditionPanel';

const path = '/api/v1/audition';
const passage = {
  recording: 'dry',
  start: 1,
  seconds: 3,
  guitar: 'Studio guitar',
  passage: 'Soft and hard picking',
  tuning: 'Standard E',
  pickup: 'Bridge',
  level: '-10 dBFS',
};
const sounds = ['Glass', 'Echo', 'Round'].map((name, i) => ({
  revision: 'rig-' + i,
  name,
  family: 'preset-' + i,
  version: 'main',
  scene: 'lead',
}));
const comparison = {
  id: 'session',
  passage,
  status: 'ready',
  progress: 3,
  revealed: false,
  stale: [],
  takes: ['A', 'B', 'C'].map((label, i) => ({
    ...sounds[i],
    label,
    url: path + '/session/' + label,
    original: i === 1,
    scenes: [
      { name: 'Intro', id: 'clean' },
      { name: 'Lead', id: 'lead' },
    ],
  })),
};
const ready = {
  comparison,
  sounds,
  phrases: [passage],
  recordings: [{ id: 'dry', title: 'DI one', seconds: 8 }],
  gear: [],
  preferences: [],
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const panel = () => render(<AuditionPanel onClose={vi.fn()} locked={false} />);
const button = (name: string) => screen.getByRole('button', { name });

it('opens blind, votes without saving a preference and keeps only the checked scene after reveal', async () => {
  const choices: unknown[] = [];
  const request = vi.fn(async (_: string, options: RequestInit) => {
    let next: Record<string, unknown> = { ...comparison };
    if (options.body) {
      const action = JSON.parse(String(options.body));
      choices.push(action);
      next = {
        ...next,
        vote: 'A',
        revealed: action.action !== 'vote',
        kept:
          action.action === 'keep'
            ? { revision: 'copy', name: 'My copy' }
            : null,
      };
    }
    return Response.json({ ...ready, comparison: next });
  });
  vi.stubGlobal('fetch', request);
  panel();
  await screen.findByRole('button', { name: 'Play A' });
  expect(screen.queryByText(/Glass|Echo|Round|Original/)).toBeNull();
  expect(request).toHaveBeenCalledTimes(1);
  fireEvent.click(button('Choose A'));
  await waitFor(() =>
    expect(button('Choose A')).toHaveAttribute('aria-pressed', 'true'),
  );
  fireEvent.click(button('Reveal sounds'));
  await screen.findByText('B · Echo · Original');
  fireEvent.change(screen.getByLabelText('New preset name'), {
    target: { value: 'My copy' },
  });
  fireEvent.click(screen.getByLabelText('Lead'));
  fireEvent.click(button('Keep in Mine'));
  await screen.findByText(/Saved My copy in Mine/);
  expect(screen.queryByRole('button', { name: 'Play A' })).toBeNull();
  expect(choices).toEqual([
    { action: 'vote', id: 'session', label: 'A' },
    { action: 'reveal', id: 'session' },
    {
      action: 'keep',
      id: 'session',
      label: 'A',
      name: 'My copy',
      scenes: ['lead'],
    },
  ]);
});

it('sends the labelled passage and preserves it after the device rejects the DI', async () => {
  const request = vi.fn(async (_: string, options: RequestInit) =>
    options.body
      ? Response.json(
          { error: 'The selected passage is silent' },
          { status: 422 },
        )
      : Response.json({
          ...ready,
          comparison: null,
          recordings: [
            ...ready.recordings,
            { id: 'next', title: 'Another phrase', seconds: 4 },
          ],
        }),
  );
  vi.stubGlobal('fetch', request);
  panel();
  fireEvent.change(await screen.findByLabelText('Saved passage'), {
    target: { value: '0' },
  });
  fireEvent.click(button('Prepare blind audition'));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'The selected passage is silent',
  );
  expect(screen.getByLabelText('Pickup')).toHaveValue('Bridge');
  fireEvent.change(screen.getByLabelText('Guitar'), {
    target: { value: 'Keep this guitar' },
  });
  fireEvent.change(screen.getByLabelText('DI recording'), {
    target: { value: 'next' },
  });
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByLabelText('Pickup')).toHaveValue('Bridge');
  expect(screen.getByLabelText('Guitar')).toHaveValue('Keep this guitar');
  expect(screen.getByLabelText('Length (2–20 seconds)')).toHaveValue(4);
  expect(JSON.parse(String(request.mock.calls[1]?.[1].body))).toEqual({
    action: 'start',
    passage,
    sounds: sounds.map(({ revision, family, version, scene }) => ({
      revision,
      family,
      version,
      scene,
    })),
  });
});

it('updates a resumed render and refuses stale takes', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        ...ready,
        comparison: { ...comparison, status: 'rendering', progress: 2 },
      }),
    )
    .mockResolvedValueOnce(
      Response.json({ ...ready, comparison: { ...comparison, stale: ['B'] } }),
    );
  vi.stubGlobal('fetch', request);
  panel();
  await screen.findByText(/Preparing takes/);
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'inputs for B changed',
  );
  expect(screen.queryByRole('button', { name: 'Play A' })).toBeNull();
  expect(
    request.mock.calls.every((call) => call[0] === path && !call[1].body),
  ).toBe(true);
});

it('uses one clock, changes gain without restarting, and closes audio on exit', async () => {
  const start = vi.fn();
  const close = vi.fn();
  const fade = vi.fn();
  const request = vi.fn(async (url: string) =>
    url === path ? Response.json(ready) : new Response(new Uint8Array([0])),
  );
  vi.stubGlobal('fetch', request);
  vi.stubGlobal(
    'AudioContext',
    class {
      currentTime = 10;
      resume = vi.fn();
      close = close;
      decodeAudioData = async () => ({ length: 144000, duration: 3 });
      createBufferSource = () => ({ connect: (node: GainNode) => node, start });
      createGain = () => ({
        gain: { value: 0, setTargetAtTime: fade },
        connect: vi.fn(),
      });
    },
  );
  const view = panel();
  fireEvent.click(await screen.findByRole('button', { name: 'Play C' }));
  await screen.findByText(/Looping C/);
  expect(start.mock.calls).toEqual([[10.04], [10.04], [10.04]]);
  fireEvent.click(button('Play B'));
  expect(start).toHaveBeenCalledTimes(3);
  expect(fade.mock.calls).toEqual([
    [0, 10, 0.008],
    [1, 10, 0.008],
    [0, 10, 0.008],
  ]);
  expect(request.mock.calls.map(([url]) => url)).toEqual([
    path,
    ...comparison.takes.map((t) => t.url),
  ]);
  view.unmount();
  expect(close).toHaveBeenCalledTimes(1);
});
