import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { SET_LIST_CHANGED } from '../../api';
import { loadPresetChoices, type PresetChoice } from '../../presetChoices';
import { RigPresetPanel } from './RigPresetPanel';

vi.mock('../../presetChoices', async (actual) => ({
  ...(await actual<typeof import('../../presetChoices')>()),
  loadPresetChoices: vi.fn(),
}));

afterEach(cleanup);

const choice = (name: string) =>
  ({
    kind: 'scenes',
    revision: name,
    name,
    inSetList: true,
  }) as unknown as PresetChoice;

it('reloads the set list after an edit made elsewhere', async () => {
  const load = vi.mocked(loadPresetChoices);
  load.mockResolvedValueOnce({
    items: [choice('Warm Hour'), choice('Empty preset')],
    error: '',
  });
  render(<RigPresetPanel playingKey="" disabled={false} onSelect={() => {}} />);
  expect(await screen.findAllByText('Empty preset')).not.toHaveLength(0);

  load.mockResolvedValueOnce({ items: [choice('Warm Hour')], error: '' });
  await act(async () => {
    window.dispatchEvent(new Event(SET_LIST_CHANGED));
  });
  expect(load).toHaveBeenCalledTimes(2);
  expect(screen.queryByText('Empty preset')).toBeNull();
});
