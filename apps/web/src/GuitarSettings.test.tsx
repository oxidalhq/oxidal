// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { boosts, type GuitarProfiles, guitarProfiles, monitoring } from './api';
import { gateFor, trimFor } from './useGuitars';
vi.unmock('./GuitarSettings');
vi.mock('./api', () => ({
  localModels: vi.fn(async () => ({ data: [], next: null })),
  boosts: vi.fn(async () => null),
  guitarProfiles: vi.fn(),
  monitoring: vi.fn(),
}));
const { GuitarLane, GuitarPicker, GuitarSettings } =
  await import('./GuitarSettings');

// jsdom has no modal dialog.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};
class Events extends EventTarget {
  close() {}
}
let saved: GuitarProfiles;
beforeEach(() => {
  vi.stubGlobal('EventSource', Events);
  saved = { guitars: [], reference: null, active: null };
  vi.mocked(guitarProfiles).mockImplementation(async (update) => {
    if (update) saved = update;
    return saved;
  });
  vi.mocked(monitoring).mockResolvedValue({
    sequence: 1,
    audio: null,
  } as never);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('mirrors the daemon: the active guitar trim, and its gate above trimmed noise', () => {
  const profiles: GuitarProfiles = {
    guitars: [
      { id: 'jiva', name: 'Jiva', trim_db: 0, peak_dbfs: -8 },
      {
        id: 'st',
        name: 'Steinberger',
        trim_db: 4,
        peak_dbfs: -14,
        noise_dbfs: -70,
        gate: true,
      },
    ],
    reference: 'jiva',
    active: 'st',
  };
  expect(trimFor(profiles)).toBe(4);
  expect(trimFor({ ...profiles, active: null })).toBe(0);
  expect(gateFor(profiles)).toBe(-60);
  expect(gateFor({ ...profiles, active: 'jiva' })).toBeNull();
  expect(
    gateFor({
      ...profiles,
      guitars: profiles.guitars.map((g) => ({ ...g, gate: false })),
    }),
  ).toBeNull();
});

it('shows measured strum and noise levels on each profile row', async () => {
  saved = {
    guitars: [
      { id: 'jiva', name: 'Jiva', trim_db: 0, peak_dbfs: null },
      {
        id: 'st',
        name: 'Steinberger',
        trim_db: 0,
        peak_dbfs: -21.9,
        noise_dbfs: -35.6,
        gate: false,
      },
    ],
    reference: 'st',
    active: 'st',
  };

  render(<GuitarSettings />);

  expect(
    await screen.findByText(/Levels follows the selected profile/),
  ).toBeVisible();
  expect(
    screen.getByText(
      'Strum not measured. Noise not measured. No input verification saved.',
    ),
  ).toBeVisible();
  expect(
    screen.getByText(
      'Measured strum −21.9 dBFS. Noise −35.6 dBFS · gate off. No input verification saved.',
    ),
  ).toBeVisible();
});

it('sets a trim by hand in 0.5 dB steps and resets it', async () => {
  saved = {
    guitars: [{ id: 'st', name: 'Steinberger', trim_db: 0, peak_dbfs: null }],
    reference: null,
    active: 'st',
  };
  render(
    <>
      <GuitarLane />
      <GuitarSettings />
    </>,
  );
  await act(async () => {});
  fireEvent.click(screen.getByRole('button', { name: 'Trim' }));
  const dialog = within(screen.getByRole('dialog'));
  for (let i = 0; i < 8; i++) {
    fireEvent.click(dialog.getByRole('button', { name: 'Trim up 0.5 dB' }));
    await act(async () => {});
  }
  expect(saved.guitars[0]!.trim_db).toBe(4);
  expect(
    screen.getByRole('button', {
      name: /Steinberger.*\+4.*Choose the guitar/,
      hidden: true,
    }),
  ).toBeInTheDocument();
  expect(dialog.getByText('+4.0 dB')).toBeInTheDocument();
  fireEvent.click(dialog.getByRole('button', { name: 'Reset to 0 dB' }));
  await act(async () => {});
  expect(saved.guitars[0]!.trim_db).toBe(0);
});

it.each(['stale', 'disconnected'] as const)(
  'keeps the saved noise and gate when input becomes %s',
  async (failure) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'performance'] });
    saved = {
      guitars: [
        {
          id: 'live',
          name: 'Live',
          trim_db: 0,
          peak_dbfs: -10,
          noise_dbfs: -68,
          gate: false,
        },
      ],
      reference: 'live',
      active: 'live',
    };
    let sequence = 0;
    let interrupted = false;
    vi.mocked(monitoring).mockImplementation(async () => {
      if (interrupted && failure === 'disconnected')
        throw new Error('Disconnected');
      return {
        sequence: ++sequence,
        audio_age_ms: interrupted ? 3000 : 100,
        audio: { input: [{ peak_dbfs: -75 }] },
      } as never;
    });
    try {
      render(<GuitarSettings />);
      await act(async () => {});
      fireEvent.click(screen.getByRole('button', { name: 'Gate' }));
      fireEvent.click(screen.getByRole('button', { name: 'Measure noise' }));
      await act(async () => vi.advanceTimersByTimeAsync(1000));
      interrupted = true;
      await act(async () => vi.advanceTimersByTimeAsync(8000));
      expect(saved.guitars[0]).toMatchObject({ noise_dbfs: -68, gate: false });
      expect(
        screen.getByRole('button', { name: 'Measure noise' }),
      ).toBeDisabled();
      expect(
        screen.getByText(
          'Input readings stopped. Start audio and measure again.',
        ),
      ).toBeVisible();
    } finally {
      vi.useRealTimers();
    }
  },
);

it('matches a measured strum to the first guitar and gates muted-string noise', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'performance'] });
  saved = {
    guitars: [
      { id: 'jiva', name: 'Jiva', trim_db: 0, peak_dbfs: -8 },
      { id: 'st', name: 'Steinberger', trim_db: 0, peak_dbfs: null },
    ],
    reference: 'jiva',
    active: 'st',
  };
  let peak = -12.2;
  let sequence = 0;
  vi.mocked(monitoring).mockImplementation(
    async () =>
      ({
        sequence: ++sequence,
        audio_age_ms: 100,
        audio: { input: [{ peak_dbfs: peak }] },
      }) as never,
  );
  const wait = async () => {
    for (let i = 0; i < 8; i++)
      await act(async () => vi.advanceTimersByTimeAsync(1000));
  };
  try {
    render(<GuitarSettings />);
    await act(async () => {});
    fireEvent.click(screen.getAllByRole('button', { name: 'Trim' })[1]!);
    fireEvent.click(screen.getByRole('button', { name: 'Measure strum' }));
    expect(screen.getByText('Strum hard…')).toBeInTheDocument();
    await wait();
    // A −12.2 dBFS strum is brought to the −18 dBFS input level: −5.8 rounds to −6.0.
    expect(saved.guitars[1]).toMatchObject({ trim_db: -6, peak_dbfs: -12.2 });
    expect(
      screen.getByText(/Set to the Oxidal input level: trim .6\.0 dB/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Gate' })[1]!);
    peak = -71.2;
    fireEvent.click(screen.getByRole('button', { name: 'Measure noise' }));
    await wait();
    expect(saved.guitars[1]).toMatchObject({ noise_dbfs: -71.2, gate: true });
    // −71.2 noise, +4 trim, +6 margin.
    expect(
      within(screen.getByRole('dialog')).getByText(/opens at -71 dBFS/),
    ).toBeInTheDocument();
    peak = -12;
    fireEvent.click(screen.getByRole('button', { name: 'Measure noise' }));
    await wait();
    expect(screen.getByText(/louder than hiss/)).toBeInTheDocument();
    expect(saved.guitars[1]!.noise_dbfs).toBe(-71.2);
    fireEvent.click(screen.getByRole('button', { name: 'Gate on' }));
    await act(async () => {});
    expect(saved.guitars[1]!.gate).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});

it('adds, switches and renames guitars', async () => {
  render(<GuitarSettings />);
  await act(async () => {});
  for (const name of ['Ibanez Jiva', 'Steinberger']) {
    fireEvent.click(screen.getByRole('button', { name: 'Add guitar' }));
    fireEvent.change(screen.getByLabelText('Name'), {
      target: { value: name },
    });
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Add guitar',
      }),
    );
    await act(async () => {});
  }
  expect(saved.guitars.map((g) => [g.name, g.trim_db])).toEqual([
    ['Ibanez Jiva', 0],
    ['Steinberger', 0],
  ]);
  expect(saved.active).toBe(saved.guitars[0]!.id);
  fireEvent.click(screen.getByRole('button', { name: 'Use guitar' }));
  await act(async () => {});
  expect(saved.active).toBe(saved.guitars[1]!.id);
  expect(screen.queryByRole('button', { name: 'Playing' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Manage Steinberger' }));
  fireEvent.click(screen.getByRole('button', { name: 'Rename guitar' }));
  // The rename field starts with the old name selected, so typing replaces it.
  const field = screen.getByLabelText<HTMLInputElement>('Name');
  await waitFor(() => expect(field).toHaveFocus());
  expect([field.selectionStart, field.selectionEnd]).toEqual([
    0,
    'Steinberger'.length,
  ]);
  fireEvent.change(field, {
    target: { value: 'Steinberger Spirit' },
  });
  fireEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', { name: 'Rename' }),
  );
  await act(async () => {});
  expect(saved.guitars[1]!.name).toBe('Steinberger Spirit');
});

it('confirms removal and selects a remaining guitar instead of clearing the profile', async () => {
  saved = {
    guitars: [
      { id: 'jiva', name: 'Jiva', trim_db: 0, peak_dbfs: -8 },
      { id: 'st', name: 'Steinberger', trim_db: 4, peak_dbfs: -14 },
    ],
    reference: 'st',
    active: 'st',
  };
  render(<GuitarSettings />);
  await act(async () => {});

  fireEvent.click(screen.getByRole('button', { name: 'Manage Steinberger' }));
  fireEvent.click(screen.getByRole('button', { name: 'Remove profile…' }));
  expect(screen.getByRole('dialog')).toHaveTextContent(
    'The next guitar will become the selected profile.',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Keep guitar' }));
  expect(saved.guitars).toHaveLength(2);

  fireEvent.click(screen.getByRole('button', { name: 'Manage Steinberger' }));
  fireEvent.click(screen.getByRole('button', { name: 'Remove profile…' }));
  fireEvent.click(screen.getByRole('button', { name: 'Remove guitar' }));
  await act(async () => {});
  expect(saved.guitars.map((g) => g.id)).toEqual(['jiva']);
  expect(saved.active).toBe('jiva');
  expect(saved.reference).toBeNull();
});

it('shows the playing guitar beside Level and switches it from a dialog', async () => {
  saved = {
    guitars: [
      { id: 'jiva', name: 'Jiva', trim_db: 0, peak_dbfs: -8 },
      { id: 'st', name: 'Steinberger', trim_db: 4, peak_dbfs: -14 },
    ],
    reference: 'jiva',
    active: 'jiva',
  };
  render(<GuitarPicker />);
  fireEvent.click(await screen.findByRole('button', { name: 'Guitar: Jiva' }));
  fireEvent.click(screen.getByRole('button', { name: /Steinberger/ }));
  await act(async () => {});
  expect(saved.active).toBe('st');
  expect(
    await screen.findByRole('button', { name: 'Guitar: Steinberger' }),
  ).toBeInTheDocument();
});

it('offers no picker with fewer than two guitars', async () => {
  saved = {
    guitars: [{ id: 'jiva', name: 'Jiva', trim_db: 0, peak_dbfs: -8 }],
    reference: 'jiva',
    active: 'jiva',
  };
  render(<GuitarPicker />);
  await act(async () => {});
  expect(screen.queryByRole('button', { name: /Guitar:/ })).toBeNull();
});

it('lets the playing preset remember a guitar, and forget it', async () => {
  saved = {
    guitars: [
      { id: 'jiva', name: 'Jiva', trim_db: 0, peak_dbfs: -8 },
      { id: 'st', name: 'Steinberger', trim_db: 4, peak_dbfs: -14 },
    ],
    reference: 'jiva',
    active: 'st',
    presets: { 'scenes:other': 'jiva' },
  };
  vi.mocked(boosts).mockResolvedValue({
    boosts: {},
    playing: ['scenes:song', 'scenes:song#scene-1'],
    calibrated_db: 0,
    applied_db: 0,
  } as never);
  render(<GuitarPicker />);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Guitar: Steinberger' }),
  );
  fireEvent.click(
    await screen.findByRole('button', {
      name: 'Always use Steinberger for this preset',
    }),
  );
  await act(async () => {});
  expect(saved.presets).toEqual({
    'scenes:other': 'jiva',
    'scenes:song': 'st',
  });
  expect(
    await screen.findByText(
      'This preset switches to Steinberger when it starts.',
    ),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Forget' }));
  await act(async () => {});
  expect(saved.presets).toEqual({ 'scenes:other': 'jiva' });
});
