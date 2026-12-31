// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

import { DryGuitarPicker } from './DryGuitarPicker';
import {
  type SessionMedia,
  SessionMediaContext,
  useSessionMedia,
} from './sessionMedia';

afterEach(cleanup);

const asset = (id: string, kind: string, title: string) => ({
  id,
  kind,
  title,
  renders: [{ rate: 48_000, frames: 480_000, channels: 1 }],
});

function show(over: Partial<SessionMedia>) {
  function Provider() {
    const inert = useSessionMedia();
    return (
      <SessionMediaContext.Provider
        value={
          {
            ...inert,
            library: {
              assets: [
                asset('song', 'backing', 'A song'),
                asset('riff', 'di', 'A riff'),
                asset('take', 'reamp', 'A reamp'),
              ],
            },
            ...over,
          } as SessionMedia
        }
      >
        <DryGuitarPicker onOpenAll={vi.fn()} />
      </SessionMediaContext.Provider>
    );
  }
  render(<Provider />);
}

it('plays a DI without touching the backing track, and lists nothing else', async () => {
  const send = vi.fn(async () => true);
  show({ send });
  await userEvent.click(screen.getByRole('button', { name: 'Dry guitar' }));
  expect(screen.queryByText('A song')).toBeNull();
  expect(screen.queryByText('A reamp')).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: /^Play A riff/ }));
  expect(send.mock.calls).toEqual([
    [{ kind: 'play_dry_guitar', asset: 'riff' }],
  ]);
});

it('stops it and says why one did not play', async () => {
  const send = vi.fn(async () => true);
  show({
    send,
    refusal: 'Start the audio to play a dry guitar',
    player: {
      dryGuitar: { asset: 'riff', playing: true, repeat: true },
    } as SessionMedia['player'],
  });
  await userEvent.click(screen.getByRole('button', { name: 'Dry guitar On' }));
  expect(screen.getByRole('status')).toHaveTextContent('Start the audio');
  await userEvent.click(screen.getByRole('button', { name: /^Stop A riff/ }));
  await userEvent.click(screen.getByRole('switch', { name: 'Repeat' }));
  expect(send.mock.calls).toEqual([
    [{ kind: 'stop_dry_guitar' }],
    [{ kind: 'set_dry_guitar_repeat', repeat: false }],
  ]);
});
