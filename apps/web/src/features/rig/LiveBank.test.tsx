// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import {
  type MidiMap,
  rigAudioCommand,
  type RigAudioState,
  updateMidiMap,
} from '../../api';
import { rememberBank } from './lastBank';
import { LiveBank } from './LiveBank';

const library = [
  { revision: 'a', name: 'Beefy Blues Stack Dual · Wah' },
  { revision: 'b', name: 'AC10 Start' },
  { revision: 'c', name: 'AC10 Stage' },
  { revision: 'd', name: 'AC09 Nested' },
];
const mapped = ['id-a', 'id-b', 'id-c', 'id-d'];
const extra: NonNullable<MidiMap['bank_profiles']> = [];
let automatic = false;

vi.mock('../../api', () => ({
  rigAudioCommand: vi.fn(),
  midiAction: async () => ({
    auto_scenes: [
      {
        input: 'SINCO',
        map_revision: 'auto',
        rig_session: 'blue',
        page_start: 0,
        selected: 0,
      },
    ],
  }),
  updateMidiMap: vi.fn(async (update) => {
    automatic = update.bank_profiles[0].auto_scene;
    return { ...update, revision: automatic ? 'auto' : 'manual' };
  }),
  midiMap: async () => ({
    revision: automatic ? 'auto' : 'manual',
    bank_profiles: [
      {
        input: 'SINCO',
        chocolate: true,
        channel: 1,
        scenes: automatic ? 0 : 4,
        auto_scene: automatic,
        entries: mapped,
      },
      ...extra,
    ],
  }),
}));
vi.mock('../../presetChoices', () => ({
  readBank: async () =>
    library.map(({ revision }) => ({ id: `id-${revision}`, revision })),
  allRigs: async () => ({ presets: library }),
}));

afterEach(() => {
  automatic = false;
  vi.clearAllMocks();
  mapped[1] = 'id-b';
  extra.length = 0;
  cleanup();
  rememberBank(undefined);
  localStorage.clear();
});

it('saves Auto Scene from Perform and restores the confirmed role after reopening', async () => {
  const state = playback('d');
  state.control!.session = 'blue';
  state.control!.scenes = {
    scenes: [{ name: 'Thick' }, { name: 'Blues' }],
  } as unknown as NonNullable<RigAudioState['control']>['scenes'];
  const bank = () => (
    <LiveBank perform state={state} disabled={false} onRefresh={vi.fn()} />
  );
  const view = render(bank());
  fireEvent.click(await screen.findByRole('radio', { name: 'Auto Scene' }));
  expect(updateMidiMap).toHaveBeenCalledWith(
    expect.objectContaining({
      expected_revision: 'manual',
      bank_profiles: [
        expect.objectContaining({
          auto_scene: true,
          scenes: 0,
          entries: mapped,
        }),
      ],
    }),
  );
  expect(await screen.findByText('A · Thick')).toBeVisible();
  view.unmount();
  render(bank());
  expect(await screen.findByText('Press A again for rigs.')).toBeVisible();
  fireEvent(window, new CustomEvent('oxidal-bank-roles', { detail: [] }));
  expect(screen.queryByText('A · Thick')).toBeNull();
  expect(
    screen.getByRole('button', {
      name: 'A Beefy Blues Stack Dual · Wah Ready',
    }),
  ).toBeEnabled();
});

it('shows each input on the same pad and flags only the removed custom program', async () => {
  extra.push({
    input: 'Captain',
    channel: 1,
    scenes: 4,
    entries: ['id-c', 'id-a', null, 'removed', 'id-b', 'id-d'],
  });
  const state = playback('c');
  const midi = state.control!.midi!;
  midi.input_ports = ['SINCO', 'Captain'];
  midi.sources = [{ connected: true }];
  render(
    <LiveBank perform state={state} disabled={false} onRefresh={vi.fn()} />,
  );
  expect(
    await screen.findByRole('button', { name: '1·C 2·P5 AC10 Stage Playing' }),
  ).toBeDisabled();
  expect(screen.getByText(/Input 2 · Captain · Ch 1/)).toBeVisible();
  expect(screen.getByText(/Removed from bank · 2·P8/)).toBeVisible();
  expect(screen.getByText(/This rig has no scenes. Rigs P5–P10/)).toBeVisible();
});

it('reports a removed switch without assigning the replacement rig to it', async () => {
  mapped[1] = 'deleted';
  render(
    <LiveBank
      perform
      state={playback('a')}
      disabled={false}
      onRefresh={vi.fn()}
    />,
  );
  expect(await screen.findByText(/Removed from bank · B/)).toBeVisible();
  expect(screen.getByRole('link', { name: 'MIDI settings' })).toHaveAttribute(
    'href',
    '#settings/midi',
  );
  expect(
    screen.getByRole('button', { name: 'AC10 Start Ready' }),
  ).toBeEnabled();
});

function playback(active: string) {
  return {
    session: 'same-stream',
    phase: 'running',
    configured: { revision: active },
    control: {
      midi: { connected: true, input_ports: ['SINCO'] },
      prepared: library
        .filter((rig) => rig.revision !== active)
        .map(({ revision }) => ({
          revision,
          name: revision === 'd' ? 'Parallel rig' : 'AC10 Start',
        })),
    },
  } as unknown as RigAudioState;
}

it.each([true, false])(
  'keeps saved titles on every pad across recalls (perform=%s)',
  async (perform) => {
    const bank = (active: string) => (
      <LiveBank
        perform={perform}
        state={playback(active)}
        disabled={false}
        onRefresh={vi.fn()}
      />
    );
    const { rerender } = render(bank('a'));
    const toggle = await screen.findByRole('button', { name: /Gapless Bank/ });
    if (!perform) fireEvent.click(toggle);
    for (const active of ['a', 'c', 'd', 'b']) {
      rerender(bank(active));
      for (const [index, rig] of library.entries()) {
        const playing = active === rig.revision;
        const button = screen.getByRole('button', {
          name: `${String.fromCharCode(65 + index)} ${rig.name} ${playing ? 'Playing' : 'Ready'}`,
        });
        expect(button).toHaveAttribute('aria-pressed', String(playing));
      }
    }
  },
);

it('switches directly to Atlas without rebuilding a prepared bank', async () => {
  const state = playback('a');
  state.configured!.stream = { input: { sample_rate: 48000 } } as never;
  state.control!.session = 'current';
  state.control!.revision = 7;
  state.control!.prepared!.push({
    name: 'All-Night Atlas',
    revision: 'atlas',
    modified: false,
    error: null,
  });
  const refresh = vi.fn();
  const next = playback('atlas');
  vi.mocked(rigAudioCommand).mockResolvedValue(next);
  render(
    <LiveBank perform state={state} disabled={false} onRefresh={refresh} />,
  );
  await screen.findByText('AC10 Start');
  fireEvent.click(
    screen.getByRole('button', { name: /Library · Choose preset/ }),
  );
  fireEvent.change(await screen.findByRole('searchbox'), {
    target: { value: 'Atlas' },
  });
  fireEvent.click(screen.getByRole('button', { name: /All-Night Atlas/ }));
  expect(rigAudioCommand).toHaveBeenCalledExactlyOnceWith(state, {
    kind: 'switch',
    command: {
      session: 'current',
      expected_revision: 7,
      revision: 'atlas',
      fade_frames: 480,
    },
  });
  await vi.waitFor(() => expect(refresh).toHaveBeenCalledWith(next));
});

it('shows the last bank at once, so opening Perform moves nothing', async () => {
  const bank = (
    <LiveBank
      perform
      state={playback('d')}
      disabled={false}
      onRefresh={vi.fn()}
    />
  );
  const view = render(bank);
  await screen.findByRole('region', { name: 'Gapless Bank' });
  await screen.findByText('AC09 Nested');
  view.unmount();
  render(bank);
  // Before any answer from the device.
  expect(screen.getByRole('region', { name: 'Gapless Bank' })).toBeVisible();
  expect(screen.getByText('AC09 Nested')).toBeVisible();
});
