// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { songView } from '../../api';
import {
  type SessionMedia,
  SessionMediaContext,
} from '../../components/media/sessionMedia';
import { StemsTool } from './StemsTool';

vi.mock('../../api', async (original) => ({
  ...(await original<typeof import('../../api')>()),
  songView: vi.fn(),
}));
vi.mock('../../components/media/StemMixer', () => ({
  LiveStemsPanel: () => <p>Faders</p>,
}));

const send = vi.fn(async () => true);
beforeEach(() => {
  send.mockClear();
  vi.mocked(songView).mockReset();
});
afterEach(cleanup);
const show = (player: unknown) =>
  render(
    <SessionMediaContext.Provider
      value={
        { ready: true, player, split: null, send } as unknown as SessionMedia
      }
    >
      <StemsTool />
    </SessionMediaContext.Provider>,
  );
const love = { track: { id: 'love', title: 'The One I Love' } };

it('offers the stems of a split song that plays as one track', async () => {
  const recipe = { mode: 'six' };
  vi.mocked(songView).mockResolvedValue({
    source: 'love',
    splits: [
      { id: 'four', mode: 'four' },
      { id: 'six', mode: 'six' },
    ],
    mixes: [{ split: 'six', recipe }],
  } as never);
  show(love);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Play its stems' }),
  );
  expect(send).toHaveBeenCalledExactlyOnceWith({
    kind: 'cue_stems',
    source: 'love',
    split: 'six',
    recipe,
  });
});

it('says what to do for a track without stems, and with no track', async () => {
  vi.mocked(songView).mockRejectedValue(new Error('No such song'));
  const view = show(love);
  expect(await screen.findByText(/^This track has no stems/)).toBeVisible();
  expect(screen.queryByRole('button')).toBeNull();
  view.unmount();
  show(null);
  expect(screen.getByText(/^Choose a split song/)).toBeVisible();
});

it('shows the faders while the stems play', () => {
  show({ ...love, stems: { source: 'love', roles: [] } });
  expect(screen.getByText('Faders')).toBeVisible();
  expect(songView).not.toHaveBeenCalled();
});
