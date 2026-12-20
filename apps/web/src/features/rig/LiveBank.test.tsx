import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import type { MidiMap, RigAudioState } from '../../api';
import { LiveBank } from './LiveBank';

const library = [
  { revision: 'a', name: 'Beefy Blues Stack Dual · Wah' },
  { revision: 'b', name: 'AC10 Start' },
  { revision: 'c', name: 'AC10 Stage' },
  { revision: 'd', name: 'AC09 Nested' },
];
const mapped = ['id-a', 'id-b', 'id-c', 'id-d'];
const extra: NonNullable<MidiMap['bank_profiles']> = [];

vi.mock('../../api', () => ({
  midiMap: async () => ({
    bank_profiles: [
      {
        input: 'SINCO',
        chocolate: true,
        channel: 1,
        scenes: 4,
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
  mapped[1] = 'id-b';
  extra.length = 0;
  cleanup();
  localStorage.clear();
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
