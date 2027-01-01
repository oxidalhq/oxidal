// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { sendMetronome } from '../../api';
import { PracticeControls } from './PracticeControls';
import { type SessionMedia, SessionMediaContext } from './sessionMedia';
import { useMetronome } from './useMetronome';

const sent: string[] = [];
vi.mock('../../api', async (original) => ({
  ...(await original<typeof import('../../api')>()),
  practiceTiming: vi.fn(async () => null),
  sendMetronome: vi.fn(async ({ kind }: { kind: string }) => {
    sent.push(`metronome ${kind}`);
    return { revision: 1, on: kind === 'start', settings: {} };
  }),
}));
beforeEach(() => {
  sent.length = 0;
  vi.mocked(sendMetronome).mockClear();
});
afterEach(cleanup);

const media = (click: unknown, accepted = true) =>
  ({
    ready: true,
    tracks: [],
    player: {
      state: 'ready',
      click,
      track: { id: 'ferry', title: 'Ferry', rate: 48000, frames: 480000 },
    },
    send: async (command: { kind: string; click?: unknown }) => {
      sent.push(`${command.kind} ${command.click ? 'on' : 'off'}`);
      return accepted;
    },
  }) as unknown as SessionMedia;

function Start() {
  const { send } = useMetronome();
  return (
    <button onClick={() => void send({ kind: 'start', count_in: false })}>
      Start
    </button>
  );
}

it("turns the track's click off before the metronome starts", async () => {
  render(
    <SessionMediaContext.Provider value={media({ kind: 'manual' })}>
      <Start />
    </SessionMediaContext.Provider>,
  );
  fireEvent.click(screen.getByText('Start'));
  await vi.waitFor(() =>
    expect(sent).toEqual(['set_click off', 'metronome start']),
  );
});

it("turns the metronome off once the track's click is on", async () => {
  render(
    <SessionMediaContext.Provider value={media(null)}>
      <PracticeControls />
    </SessionMediaContext.Provider>,
  );
  fireEvent.click(screen.getByRole('switch', { name: 'Click' }));
  await vi.waitFor(() =>
    expect(sent).toEqual(['set_click on', 'metronome stop']),
  );
});

it('leaves the metronome on when the track refuses its click', async () => {
  render(
    <SessionMediaContext.Provider value={media(null, false)}>
      <PracticeControls />
    </SessionMediaContext.Provider>,
  );
  fireEvent.click(screen.getByRole('switch', { name: 'Click' }));
  await vi.waitFor(() => expect(sent).toEqual(['set_click on']));
  await new Promise((done) => setTimeout(done, 20));
  expect(sendMetronome).not.toHaveBeenCalled();
});
