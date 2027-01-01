// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import {
  chordSheet,
  monitoring,
  practiceTiming,
  sendMetronome,
  sendTempo,
  type SheetDocument,
} from '../../api';
import {
  type SessionMedia,
  SessionMediaContext,
} from '../../components/media/sessionMedia';
import { setPerform } from '../../performState';
import { OPEN_TOOL_EVENT } from '../dock/toolNavigation';
import { type PractiseSong, usePractise } from './usePractise';

vi.mock('../../api', async (original) => ({
  ...(await original<typeof import('../../api')>()),
  chordSheet: vi.fn(),
  monitoring: vi.fn(),
  practiceTiming: vi.fn(),
  sendMetronome: vi.fn(async () => ({})),
  sendTempo: vi.fn(async () => ({})),
}));

vi.mock('../../performState', () => ({ setPerform: vi.fn() }));

const calls: string[] = [];
const opened: unknown[] = [];
const onOpened = (event: Event) => opened.push((event as CustomEvent).detail);
beforeEach(() => {
  calls.length = 0;
  opened.length = 0;
  vi.clearAllMocks();
  vi.mocked(practiceTiming).mockResolvedValue(null);
  vi.mocked(chordSheet).mockResolvedValue({
    title: 'Ferry',
    format: 'chordpro',
    source: '{title: Ferry}\n{tempo: 84}\n[G]Home',
  } as SheetDocument);
  window.addEventListener(OPEN_TOOL_EVENT, onOpened);
});
afterEach(() => {
  cleanup();
  window.removeEventListener(OPEN_TOOL_EVENT, onOpened);
});

function Button({ song }: { song: PractiseSong }) {
  const { practise, error, dialog } = usePractise(() => calls.push('rig'));
  return (
    <>
      <button onClick={() => void practise(song)}>Practise</button>
      {error && <p role="alert">{error}</p>}
      {dialog}
    </>
  );
}
function show(song: PractiseSong, media: Partial<SessionMedia> = {}) {
  render(
    <SessionMediaContext.Provider
      value={
        {
          ready: true,
          player: null,
          send: vi.fn(async (command: { kind: string; asset?: string }) => {
            calls.push(`${command.kind} ${command.asset ?? ''}`.trim());
            return true;
          }),
          ...media,
        } as unknown as SessionMedia
      }
    >
      <Button song={song} />
    </SessionMediaContext.Provider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Practise' }));
}
const ferry: PractiseSong = {
  name: 'Ferry',
  load: async () => void calls.push('preset'),
  track: async () => 'ferry-mix',
  sheet: 'ferry-sheet',
};

it('loads the preset, cues the track, sets the tempo and opens the tools', async () => {
  show(ferry);
  await vi.waitFor(() => expect(opened).toEqual([['sheet', 'player']]));
  // Cued and ready: nothing starts by itself.
  expect(calls).toEqual(['preset', 'cue ferry-mix', 'rig']);
  expect(sendTempo).toHaveBeenCalledExactlyOnceWith({ kind: 'set', bpm: 84 });
  expect(sendMetronome).toHaveBeenCalledExactlyOnceWith({ kind: 'stop' });
  // Gig Mode would hide them.
  expect(setPerform).toHaveBeenCalledExactlyOnceWith({ on: false });
});

it('uses the analysed tempo before the one written in the sheet', async () => {
  vi.mocked(practiceTiming).mockResolvedValue({ bpm: 92 } as never);
  vi.mocked(monitoring).mockResolvedValue({
    tempo: { revision: 7, source: 'preset' },
  } as never);
  show(ferry);
  await vi.waitFor(() => expect(calls).toContain('rig'));
  expect(sendTempo).toHaveBeenCalledExactlyOnceWith({
    kind: 'select',
    source: 'song',
    expected_revision: 7,
  });
});

it('leaves the tempo to the device when the song stores its own', async () => {
  show({ ...ferry, ownTempo: true });
  await vi.waitFor(() => expect(calls).toContain('rig'));
  expect(sendTempo).not.toHaveBeenCalled();
});

it('changes nothing else when the preset cannot be loaded', async () => {
  show({
    ...ferry,
    load: async () => {
      throw new Error('This preset needs an effect pack.');
    },
  });
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'This preset needs an effect pack.',
  );
  expect(calls).toEqual([]);
  expect(opened).toEqual([]);
  expect(sendMetronome).not.toHaveBeenCalled();
});

it('asks before it loses unsaved edits, and stays when told to', async () => {
  const load = vi.fn(async (discard: boolean) => {
    if (!discard)
      throw new Error('The playing preset has unsaved changes. Save them.');
  });
  show({ ...ferry, load });
  const question = await screen
    .findByRole('alertdialog')
    .catch(() => screen.findByRole('dialog'));
  expect(question).toHaveTextContent('Practising Ferry will discard them.');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await vi.waitFor(() =>
    expect(screen.queryByText('Discard unsaved changes?')).toBeNull(),
  );
  expect(load).toHaveBeenCalledExactlyOnceWith(false);
  expect(calls).toEqual([]);
});

it('asks before it stops another track, before the preset changes', async () => {
  show(ferry, {
    player: { state: 'playing', track: { id: 'other', title: 'Slow Burn' } },
  } as never);
  await screen.findByText(/“Slow Burn” is playing/);
  expect(calls).toEqual([]);
  fireEvent.click(screen.getByRole('button', { name: 'Stop and practise' }));
  await vi.waitFor(() => expect(calls).toContain('rig'));
  expect(calls[0]).toBe('preset');
});

it('keeps the place in a track that is already cued', async () => {
  show(ferry, {
    player: { state: 'paused', track: { id: 'ferry-mix', title: 'Ferry' } },
  } as never);
  await vi.waitFor(() => expect(calls).toEqual(['preset', 'rig']));
});
