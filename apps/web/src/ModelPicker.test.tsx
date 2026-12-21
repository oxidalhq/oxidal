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
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import {
  localModels,
  modelRemovalPreview,
  removeModel,
  stageTone3000,
  tone3000Account,
  tone3000Models,
  tone3000Tone,
  tone3000Tones,
  uploadLocalModel,
} from './api';
import { ModelPicker } from './ModelPicker';

vi.mock('./api', () => ({
  tone3000Profile: vi.fn(async () => 'sample-player'),
  tone3000Tones: vi.fn(),
  tone3000Models: vi.fn(),
  stageTone3000: vi.fn(),
  localModels: vi.fn(),
  tone3000Account: vi.fn(),
  tone3000Tone: vi.fn(),
  modelRemovalPreview: vi.fn(),
  removeModel: vi.fn(),
  uploadLocalModel: vi.fn(),
  stageLocalCollection: vi.fn(),
  toneImage: (id: number) => `/tone-${id}.png`,
}));

const tone = (id: number, title: string) => ({
  id,
  title,
  format: 'nam',
  gear: 'amp',
  user: { username: 'author', display_name: 'Author', profile_url: null },
  license: 'test',
  url: '',
  images: null,
  models_count: 2,
  a1_models_count: 0,
  a2_models_count: 2,
  custom_models_count: 0,
});
const page = <T,>(data: T[], total_pages = 1) => ({ data, total_pages });

beforeEach(() => {
  vi.mocked(localModels).mockResolvedValue({ data: [], next: null } as never);
  vi.mocked(tone3000Account).mockResolvedValue({
    client_id: 't3k_pub_test',
  } as never);
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

/** What TONE3000's return page sends back to this tab. */
const pickFrom = (address: string, tone: number) =>
  window.dispatchEvent(
    new MessageEvent('message', {
      origin: window.location.origin,
      data: {
        kind: 'oxidal-tone3000-pick',
        state: new URL(address).searchParams.get('state'),
        tone,
        canceled: false,
        error: null,
      },
    }),
  );

it('tries a capture picked on TONE3000, and deletes it again unless kept', async () => {
  vi.mocked(tone3000Tones).mockResolvedValue(page([]) as never);
  vi.mocked(tone3000Tone).mockResolvedValue(tone(9, 'Picked amp') as never);
  vi.mocked(tone3000Models).mockResolvedValue(
    page([{ id: 4, name: 'Picked model' }]) as never,
  );
  vi.mocked(stageTone3000).mockResolvedValue({ id: 'picked-file' } as never);
  vi.mocked(modelRemovalPreview).mockResolvedValue({
    token: 'preview',
    blocked: null,
  } as never);
  vi.mocked(removeModel).mockResolvedValue({} as never);
  const opened = vi.spyOn(window, 'open').mockReturnValue({
    closed: false,
    focus: vi.fn(),
    close: vi.fn(),
  } as never);
  const onClose = vi.fn();
  const onAudition = vi.fn().mockResolvedValue(undefined);
  render(
    <ModelPicker
      name="Current amp"
      allowedFormat="nam"
      onClose={onClose}
      onAudition={onAudition}
      comparison={{ pending: false, appliedAsset: 'earlier-file' }}
    />,
  );
  await waitFor(() => expect(tone3000Account).toHaveBeenCalled());
  await userEvent.click(
    await screen.findByRole('button', { name: 'Open TONE3000' }),
  );
  const address = String(opened.mock.calls[0]![0]);
  const query = new URL(address).searchParams;
  expect(query.get('prompt')).toBe('select_tone');
  expect(query.get('client_id')).toBe('t3k_pub_test');
  expect(query.get('format')).toBe('nam');
  expect(query.get('redirect_uri')).toBe(
    `${window.location.origin}/tone3000-picked.html`,
  );
  expect(screen.getByText('Pick a capture on TONE3000')).toBeInTheDocument();

  pickFrom(address, 9);
  await waitFor(() => expect(onAudition).toHaveBeenCalledWith('picked-file'));
  expect(stageTone3000).toHaveBeenCalledWith(9, 4, expect.any(AbortSignal));
  expect(
    screen.getByText(/Picked on TONE3000/, { exact: false }),
  ).toBeInTheDocument();

  // Closed while another file plays: the picked one is deleted again.
  await userEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(onClose).toHaveBeenCalled();
  await waitFor(() =>
    expect(removeModel).toHaveBeenCalledWith('picked-file', 'preview'),
  );
});

it('ignores a pick that this tab did not ask for', async () => {
  vi.mocked(tone3000Tones).mockResolvedValue(page([]) as never);
  vi.spyOn(window, 'open').mockReturnValue({
    closed: false,
    focus: vi.fn(),
    close: vi.fn(),
  } as never);
  render(
    <ModelPicker
      name="Current amp"
      onClose={vi.fn()}
      onAudition={vi.fn()}
      comparison={{ pending: false }}
    />,
  );
  await waitFor(() => expect(tone3000Account).toHaveBeenCalled());
  await userEvent.click(
    await screen.findByRole('button', { name: 'Open TONE3000' }),
  );
  pickFrom('https://www.tone3000.com/?state=someone-else', 9);
  await new Promise((done) => setTimeout(done, 20));
  expect(tone3000Tone).not.toHaveBeenCalled();
});

it('offers a tab when the browser blocks the TONE3000 window', async () => {
  vi.mocked(tone3000Tones).mockResolvedValue(page([]) as never);
  const opened = vi.spyOn(window, 'open').mockReturnValue(null);
  render(
    <ModelPicker name="Current amp" onClose={vi.fn()} onAudition={vi.fn()} />,
  );
  await waitFor(() => expect(tone3000Account).toHaveBeenCalled());
  await userEvent.click(
    await screen.findByRole('button', { name: 'Open TONE3000' }),
  );
  expect(
    screen.getByText('The TONE3000 window was blocked'),
  ).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Open in a tab' }));
  expect(opened).toHaveBeenLastCalledWith(
    expect.stringContaining('prompt=select_tone'),
    '_blank',
  );
});

it('keeps comparison open and marks a model sounding only after confirmed application', async () => {
  vi.mocked(tone3000Tones).mockResolvedValue(
    page([tone(1, 'Test amp')]) as never,
  );
  vi.mocked(tone3000Models).mockResolvedValue(
    page([
      { id: 1, name: 'Clean' },
      { id: 2, name: 'Drive' },
    ]) as never,
  );
  vi.mocked(stageTone3000).mockResolvedValue({ id: 'asset' } as never);
  const onClose = vi.fn();
  const onAudition = vi.fn().mockResolvedValue(undefined);
  const props = { name: 'Current amp', onClose, onAudition };
  const view = render(
    <ModelPicker {...props} comparison={{ pending: false }} />,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Try Test amp' }));
  await waitFor(() => expect(onAudition).toHaveBeenCalledWith('asset'));
  // Its first model is the one tried.
  expect(stageTone3000).toHaveBeenCalledWith(1, 1, expect.any(AbortSignal));
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.queryByText(/Auditioning Clean/)).not.toBeInTheDocument();
  view.rerender(<ModelPicker {...props} comparison={{ pending: true }} />);
  expect(screen.getByRole('button', { name: 'Try Test amp' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Close' })).toBeEnabled();
  view.rerender(
    <ModelPicker
      {...props}
      comparison={{ pending: false, appliedAsset: 'asset' }}
    />,
  );
  expect(screen.getByText('Auditioning Clean')).toBeInTheDocument();
  expect(screen.getAllByText('Playing').length).toBeGreaterThan(0);
  view.rerender(
    <ModelPicker
      {...props}
      comparison={{ pending: false, blocked: true, error: 'Rig changed' }}
    />,
  );
  expect(screen.getByRole('alert')).toHaveTextContent(
    'The playing preset changed',
  );
});

it('searches a paged TONE3000 list on TONE3000 and filters Trending here', async () => {
  const user = userEvent.setup();
  vi.mocked(tone3000Tones).mockResolvedValue(
    page([tone(1, 'Test amp'), tone(2, 'Plexi amp')]) as never,
  );
  render(<ModelPicker name="Amp" onClose={vi.fn()} onAudition={vi.fn()} />);
  await screen.findByRole('button', { name: 'Try Test amp' });
  // Trending is one loaded page: the words filter it without asking again.
  const search = screen.getByRole('searchbox');
  fireEvent.change(search, { target: { value: 'plexi' } });
  await waitFor(() =>
    expect(
      screen.queryByRole('button', { name: 'Try Test amp' }),
    ).not.toBeInTheDocument(),
  );
  expect(screen.getByRole('button', { name: 'Try Plexi amp' })).toBeVisible();
  expect(tone3000Tones).not.toHaveBeenCalledWith(
    expect.objectContaining({ query: 'plexi' }),
    expect.anything(),
  );
  // A list of your own is searched on TONE3000.
  await user.click(screen.getByRole('tab', { name: 'Downloaded' }));
  await waitFor(() =>
    expect(tone3000Tones).toHaveBeenCalledWith(
      expect.objectContaining({ query: 'plexi', collection: 'downloaded' }),
      expect.anything(),
    ),
  );
});

it('downloads to the independent library without presenting a live audition', async () => {
  vi.mocked(tone3000Tones).mockResolvedValue(
    page([tone(42, 'Library amp')]) as never,
  );
  vi.mocked(tone3000Models).mockResolvedValue(
    page([{ id: 7, name: 'Library model' }]) as never,
  );
  vi.mocked(stageTone3000).mockResolvedValue({
    id: 'downloaded-asset',
  } as never);
  const stored = vi.fn().mockResolvedValue(undefined);
  const close = vi.fn();
  render(
    <ModelPicker
      name="NAM models"
      intent="download"
      allowedFormat="nam"
      onClose={close}
      onAudition={stored}
    />,
  );
  expect(
    screen.getByText(/Downloading does not change the playing sound/),
  ).toBeVisible();
  // Only TONE3000: the unit's own models are not offered for a download.
  expect(screen.queryByText('On device')).toBeNull();
  fireEvent.click(
    await screen.findByRole('button', { name: 'Get Library amp' }),
  );
  await waitFor(() => expect(stored).toHaveBeenCalledWith('downloaded-asset'));
  expect(stageTone3000).toHaveBeenCalledWith(42, 7, expect.any(AbortSignal));
  expect(close).toHaveBeenCalledTimes(1);
});

it('offers sign-in when the account expired', async () => {
  vi.mocked(tone3000Tones).mockRejectedValue(
    Object.assign(new Error('Sign in to TONE3000 again'), {
      code: 'account',
      status: 401,
    }),
  );
  const signIn = vi.fn();
  render(
    <ModelPicker
      inline
      name="Sounds"
      intent="download"
      onClose={() => {}}
      onAudition={async () => {}}
      onSignIn={signIn}
    />,
  );
  await waitFor(() =>
    expect(
      screen.queryByText(/Sign in to search TONE3000|TONE3000 needs/),
    ).toBeInTheDocument(),
  );
});

it('says only the internet is missing when TONE3000 cannot be reached', async () => {
  vi.mocked(tone3000Tones).mockRejectedValue(
    new Error('Cannot reach TONE3000; local presets remain available'),
  );
  render(
    <ModelPicker
      inline
      name="Sounds"
      intent="download"
      onClose={() => {}}
      onAudition={async () => {}}
      onSignIn={() => {}}
    />,
  );
  expect(await screen.findByText(/TONE3000 needs the internet/)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
});

it('keeps earlier tones when Show more returns overlapping rows', async () => {
  vi.mocked(tone3000Tones).mockImplementation(
    async ({ page: n }) =>
      page(
        (n === 2 ? [2, 3] : [1, 2]).map((id) => tone(id, `Amp ${id}`)),
        2,
      ) as never,
  );
  const user = userEvent.setup();
  render(<ModelPicker name="Slot" onClose={vi.fn()} onAudition={vi.fn()} />);
  await screen.findByRole('button', { name: 'Try Amp 1' });
  // Trending is a single page; a list of your own pages on.
  expect(
    screen.queryByRole('button', { name: /Show more/ }),
  ).not.toBeInTheDocument();
  await user.click(screen.getByRole('tab', { name: 'Downloaded' }));
  fireEvent.click(await screen.findByRole('button', { name: /Show more/ }));
  await screen.findByRole('button', { name: 'Try Amp 3' });
  expect(
    vi
      .mocked(tone3000Tones)
      .mock.calls.map(([request]) => [request.collection, request.page]),
  ).toEqual([
    ['trending', 1],
    ['downloaded', 1],
    ['downloaded', 2],
  ]);
  for (const id of [1, 2, 3])
    expect(
      screen.getAllByRole('button', { name: `Try Amp ${id}` }),
    ).toHaveLength(1);
});

it.each(['cab.wav', 'model.nam'])(
  'uses Library upload for dropped %s only after confirmation',
  async (name) => {
    const file = new File(['sound'], name);
    const onAudition = vi.fn().mockResolvedValue(undefined);
    vi.mocked(uploadLocalModel).mockResolvedValue({
      id: 'local-file',
    } as never);
    render(
      <ModelPicker
        name="Second"
        droppedFile={file}
        allowedFormat={name.endsWith('wav') ? 'ir' : 'nam'}
        onClose={vi.fn()}
        onAudition={onAudition}
      />,
    );
    expect(screen.getByText(name)).toBeVisible();
    expect(screen.getByText('Replace Second')).toBeVisible();
    expect(tone3000Tones).not.toHaveBeenCalled();
    expect(uploadLocalModel).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole('button', { name: 'Import and audition file' }),
    );
    await waitFor(() => expect(onAudition).toHaveBeenCalledWith('local-file'));
    expect(uploadLocalModel).toHaveBeenCalledWith(
      file,
      expect.any(AbortSignal),
    );
  },
);

it('opened for one model of a tone, gets and plays that model only', async () => {
  vi.mocked(tone3000Tones).mockResolvedValue(page([]) as never);
  vi.mocked(tone3000Models).mockResolvedValue(
    page([
      { id: 4, name: 'Drive 3' },
      { id: 5, name: 'Drive 6' },
    ]) as never,
  );
  vi.mocked(stageTone3000).mockResolvedValue({ id: 'drive-6' } as never);
  const onAudition = vi.fn().mockResolvedValue(undefined);
  render(
    <ModelPicker
      name="Selected model"
      onClose={vi.fn()}
      onAudition={onAudition}
      comparison={{ pending: false }}
      start={{ tone: 9, model: 5, label: 'Drive 6' }}
    />,
  );
  await waitFor(() => expect(onAudition).toHaveBeenCalledWith('drive-6'));
  expect(stageTone3000).toHaveBeenCalledWith(9, 5, expect.any(AbortSignal));
  expect(stageTone3000).toHaveBeenCalledTimes(1);
  expect(screen.getByText('Drive 6')).toBeInTheDocument();
  expect(
    screen.queryByRole('searchbox', { name: /Search/ }),
  ).not.toBeInTheDocument();
  await userEvent.click(
    screen.getByRole('button', { name: 'Choose a different model' }),
  );
  expect(await screen.findAllByRole('searchbox')).not.toHaveLength(0);
});
