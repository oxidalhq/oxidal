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

import { localModels, tone3000Models } from '../../api';
import { FocusCapture } from './FocusCapture';
import type { RigViewProps } from './useMixedRigSession';
import { forgetPacks } from './usePackModels';

vi.mock('../../api', async (actual) => ({
  ...(await actual<typeof import('../../api')>()),
  tone3000Models: vi.fn().mockRejectedValue(new Error('offline')),
  localModels: vi.fn().mockRejectedValue(new Error('offline')),
}));

afterEach(() => {
  cleanup();
  forgetPacks();
});

const tone = {
  kind: 'tone3000' as const,
  title: 'Studio amp',
  image: '/api/v1/tone3000/tones/7/image',
  creator: {
    name: 'Jane',
    username: 'jane.capture',
    profile: 'https://www.tone3000.com/jane.capture',
  },
  page: 'https://www.tone3000.com/tones/7',
  format: 'NAM',
  licence: 'TONE3000 license',
};
function props() {
  const target = {
    kind: 'native',
    node: 'native-1',
    parameter: 'block:amp:inputGain',
  };
  const control = {
    session: 'session-1',
    revision: 3,
    authoring: [
      {
        node: 'native-1',
        status: { settings: [{ target: 'block:amp:slimSize', value: 1 }] },
      },
    ],
  };
  const state = { control, configured: { revision: 'preset-1' } };
  const session = {
    rig: { command: vi.fn(), current: { current: state } },
    vm: {
      state,
      selected: { id: 'native-1', kind: 'tone3000' },
      eqBlock: { block_id: 'amp' },
      visibleControls: [{ target }],
      selectedToneId: 7,
      selectedCapture: {
        id: 'amp',
        active_model: 12,
        variants: [{ id: 12, name: 'Bright' }],
      },
    },
  } as unknown as RigViewProps;
  return {
    ...session,
    label: 'Amp',
    source: tone,
    controls: [
      {
        id: JSON.stringify(target),
        label: 'Input gain',
        value: 0.5,
        min: 0,
        max: 1,
        step: 0.001,
        display: '0.0 dB',
      },
    ],
    disabled: false,
    busy: false,
    power: null,
    visual: <span>Block EQ</span>,
    irStereo: null,
    onChange: vi.fn(),
    onAll: vi.fn(),
    onRouting: vi.fn(),
    onReplace: vi.fn(),
  };
}

it('credits the sounding capture, preserving the active model and existing actions', () => {
  const p = props();
  render(<FocusCapture {...p} />);
  expect(screen.getByRole('img', { name: 'TONE3000' })).toBeVisible();
  expect(
    screen
      .getByRole('button', { name: /Show pictures of Studio amp/ })
      .querySelector('img'),
  ).toHaveAttribute('src', tone.image);
  expect(screen.getByRole('link', { name: '@jane.capture' })).toHaveAttribute(
    'href',
    tone.creator.profile,
  );
  expect(screen.getByRole('link', { name: /View capture/ })).toHaveAttribute(
    'href',
    tone.page,
  );
  expect(screen.getByRole('button', { name: /^Model Bright/ })).toBeVisible();
  expect(p.rig.command).not.toHaveBeenCalled();
  for (const [name, action] of [
    ['Change model', p.onReplace],
    ['All controls', p.onAll],
    ['Routing', p.onRouting],
  ] as const) {
    fireEvent.click(screen.getByRole('button', { name }));
    expect(action).toHaveBeenCalledOnce();
  }
  fireEvent.click(screen.getByRole('button', { name: 'Graph' }));
  expect(screen.getByText('Block EQ')).toBeVisible();
  const slider = screen.getByRole('slider', { name: 'Amp Input gain' });
  expect(slider).toHaveAttribute('aria-valuetext', '0 dB');
  fireEvent.keyDown(slider, { key: 'ArrowRight' });
  expect(p.onChange).toHaveBeenCalledWith(
    p.controls[0]!.id,
    expect.closeTo(0.5 + 0.1 / 48, 5),
  );
});

it('binds NAM size to the selected block and rejects a stale revision', () => {
  const p = props();
  render(<FocusCapture {...p} />);
  expect(screen.getByText('Full')).toHaveAttribute('data-state', 'on');
  fireEvent.click(screen.getByText('Lite'));
  expect(p.rig.command).toHaveBeenCalledExactlyOnceWith(
    {
      kind: 'authoring',
      command: {
        session: 'session-1',
        expected_revision: 3,
        node: 'native-1',
        action: {
          kind: 'parameter',
          parameter: 'block:amp:slimSize',
          value: 0,
        },
      },
    },
    true,
    p.vm.state,
  );
  p.rig.current.current = {
    ...p.vm.state,
    control: { ...p.vm.state.control!, revision: 4 },
  };
  fireEvent.click(screen.getByText('Lite'));
  expect(p.rig.command).toHaveBeenCalledTimes(1);
});

it('shows intermediate NAM sizes honestly and prevents redundant restarts', () => {
  const p = props();
  const { rerender } = render(<FocusCapture {...p} />);
  expect(
    screen.getByRole('radiogroup', { name: 'NAM size · Studio amp' }),
  ).toBeVisible();
  fireEvent.click(screen.getByText('Full'));
  expect(p.rig.command).not.toHaveBeenCalled();
  const setting = p.vm.state.control!.authoring![0]!.status.settings![0]!;
  setting.value = 0.5;
  setting.display = 'Half';
  rerender(<FocusCapture {...p} busy />);
  expect(screen.getByText('NAM size · Half')).toBeVisible();
  for (const label of ['Lite', 'Full']) {
    const segment = screen.getByText(label);
    expect(segment).toHaveAttribute('data-state', 'off');
    expect(segment).toBeDisabled();
    fireEvent.click(segment);
  }
  expect(p.rig.command).not.toHaveBeenCalled();
});

it('keeps unsupported controls and unavailable or unsafe links out of the panel', () => {
  const p = props();
  p.vm.state.control!.authoring = [];
  const { rerender } = render(
    <FocusCapture
      {...p}
      source={{
        ...tone,
        page: 'javascript:alert(1)',
        creator: { ...tone.creator, profile: 'http://invalid.example' },
      }}
    />,
  );
  expect(screen.getByText('@jane.capture')).toBeVisible();
  expect(screen.queryByRole('link')).toBeNull();
  expect(screen.queryByText('Lite')).toBeNull();
  rerender(
    <FocusCapture
      {...p}
      source={undefined}
      vm={{ ...p.vm, selectedToneId: null }}
    />,
  );
  expect(screen.queryByText('@jane.capture')).toBeNull();
  expect(screen.queryByRole('img', { name: 'TONE3000' })).toBeNull();
  expect(screen.getByRole('slider')).toBeEnabled();
});

it.each([false, true])(
  'only changes the selected capture variant in its opening session (stale %s)',
  async (stale) => {
    const p = props();
    const capture = p.vm.selectedCapture!;
    Object.assign(capture, {
      variants: [
        { id: 12, name: 'Bright' },
        { id: 15, name: 'Warm' },
      ],
    });
    render(<FocusCapture {...p} />);
    fireEvent.click(await screen.findByRole('button', { name: /^Model / }));
    if (stale) p.rig.current.current = null;
    fireEvent.click(await screen.findByRole('button', { name: /^Warm/ }));
    if (stale) expect(p.rig.command).not.toHaveBeenCalled();
    else
      expect(vi.mocked(p.rig.command).mock.calls[0]?.[0]).toMatchObject({
        kind: 'authoring',
        command: {
          node: 'native-1',
          action: { kind: 'select_model', block_id: 'amp', model_id: 15 },
        },
      });
  },
);

it('leaves the creator blank until the catalogue names them', () => {
  const p = props();
  render(<FocusCapture {...p} source={undefined} />);
  expect(screen.getByRole('link', { name: /View capture/ })).toBeVisible();
  expect(screen.queryByText(/Unknown creator/)).toBeNull();
});

it('lists every model in the tone and gets one that is not on the device', async () => {
  const p = props();
  p.rig.setPicker = vi.fn();
  vi.mocked(tone3000Models).mockResolvedValueOnce({
    data: [
      {
        id: 7,
        name: 'Drive 3',
        tone_id: 42,
        architecture_version: '2',
        size: 'standard',
      },
      {
        id: 8,
        name: 'Drive 6',
        tone_id: 42,
        architecture_version: '2',
        size: 'standard',
      },
    ],
    page: 1,
    page_size: 10,
    total: 2,
    total_pages: 1,
  } as never);
  vi.mocked(localModels).mockResolvedValueOnce({
    data: [
      {
        id: 'a',
        name: 'Drive 3',
        tone_id: 42,
        format: 'nam',
        sha256: 'x',
        title: 'T',
      },
    ],
  } as never);
  render(<FocusCapture {...p} vm={{ ...p.vm, selectedToneId: 42 }} />);
  fireEvent.click(await screen.findByRole('button', { name: /^Model / }));
  const list = await screen.findByRole('dialog', {
    name: 'Models in this tone',
  });
  await waitFor(() => expect(list).toHaveTextContent('1 on this device'));
  fireEvent.click(screen.getByRole('button', { name: /Drive 6.*Get/ }));
  expect(p.rig.setPicker).toHaveBeenCalledWith(
    expect.objectContaining({
      insert: false,
      start: { tone: 42, model: 8, label: 'Drive 6' },
    }),
  );
});

it('marks the model a block plays even when its file came with the preset', async () => {
  const p = props();
  Object.assign(p.vm.selectedCapture!, { model_id: 8, variants: [] });
  vi.mocked(tone3000Models).mockResolvedValueOnce({
    data: [
      { id: 7, name: 'Drive 3', tone_id: 42 },
      { id: 8, name: 'Drive 6', tone_id: 42 },
    ],
    page: 1,
    page_size: 10,
    total: 2,
    total_pages: 1,
  } as never);
  vi.mocked(localModels).mockResolvedValueOnce({ data: [] } as never);
  render(<FocusCapture {...p} vm={{ ...p.vm, selectedToneId: 42 }} />);
  fireEvent.click(await screen.findByRole('button', { name: /^Model / }));
  const list = await screen.findByRole('dialog', {
    name: 'Models in this tone',
  });
  await waitFor(() => expect(list).toHaveTextContent('1 on this device'));
  expect(
    screen.getByRole('button', { name: /Drive 6.*Playing/ }),
  ).toHaveAttribute('aria-current', 'true');
});

it('holds a place for each model while TONE3000 answers, and remembers it', async () => {
  const p = props();
  Object.assign(p.vm.selectedCapture!, { variants: [] });
  let answer: (value: unknown) => void = () => {};
  vi.mocked(tone3000Models).mockReturnValueOnce(
    new Promise((resolve) => (answer = resolve)) as never,
  );
  vi.mocked(localModels).mockResolvedValue({ data: [] } as never);
  const panel = (
    <FocusCapture
      {...p}
      source={{ ...tone, models: 8 }}
      vm={{ ...p.vm, selectedToneId: 42 }}
    />
  );
  const { unmount } = render(panel);
  fireEvent.click(screen.getByRole('button', { name: /^Model .*8 models/ }));
  const list = screen.getByRole('dialog', { name: 'Models in this tone' });
  expect(list).toHaveAttribute('aria-busy', 'true');
  expect(list).toHaveTextContent('Loading from TONE3000');
  expect(list.querySelectorAll('li')).toHaveLength(8);
  // The device's own files are asked for at the same time.
  expect(localModels).toHaveBeenCalled();
  answer({
    data: Array.from({ length: 8 }, (_, i) => ({ id: i, name: `Drive ${i}` })),
    total_pages: 1,
  });
  await waitFor(() => expect(list).not.toHaveAttribute('aria-busy'));
  expect(list.querySelectorAll('li')).toHaveLength(8);
  unmount();
  // Coming back to the block shows the list at once.
  vi.mocked(tone3000Models).mockReturnValueOnce(new Promise(() => {}) as never);
  render(panel);
  fireEvent.click(screen.getByRole('button', { name: /^Model / }));
  expect(screen.getByRole('button', { name: /Drive 3/ })).toBeVisible();
});

it('shows a drawing and offers the photo again when it did not load', () => {
  const { container } = render(<FocusCapture {...props()} glyph="pedal" />);
  expect(screen.queryByRole('button', { name: 'Get photo' })).toBeNull();
  fireEvent.error(
    container.querySelector('[data-slot=source-picture] img[src*=tone3000]')!,
  );
  expect(container.querySelector('[data-art=capture-pedal]')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Get photo' })).toBeTruthy();
});

it('describes a file from outside TONE3000 without a photo or credit', () => {
  const own = props();
  own.vm = { ...own.vm, selectedToneId: null };
  const { container } = render(
    <FocusCapture
      {...own}
      source={undefined}
      label="My amp file"
      glyph="amp"
    />,
  );
  expect(container.querySelector('[data-art=capture-amp]')).toBeTruthy();
  expect(screen.getByText('My amp file', { selector: 'strong' })).toBeTruthy();
  expect(screen.getByText('NAM · File on this device')).toBeTruthy();
  // On its own it has no other model to choose.
  expect(screen.queryByRole('button', { name: /^Model / })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Get photo' })).toBeNull();
  expect(screen.queryByAltText('TONE3000')).toBeNull();
});
