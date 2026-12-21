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

import { blockSettings, installedLv2, type Lv2Plugin } from '../../api';
import catalog from '../../fixtures/factory-lv2.json';
import { LiveLv2Panel } from './LiveLv2Panel';
import type { RigViewProps } from './useMixedRigSession';

const rangeProps: Pick<
  React.ComponentProps<typeof LiveLv2Panel>,
  'shown' | 'onRange'
> = { shown: (control) => control.value, onRange: vi.fn() };

vi.mock('../../api', () => ({
  installedLv2: vi.fn(),
  blockSettings: vi.fn(),
  effectPacks: vi.fn().mockResolvedValue({ packs: [] }),
}));
afterEach(cleanup);

it('shows one directly editable control set and refreshes it after scene recall', async () => {
  const plugin = (catalog as Lv2Plugin[]).find(
    (item) => item.uri === 'http://drobilla.net/plugins/fomp/cs_chorus2',
  )!;
  vi.mocked(installedLv2).mockResolvedValue([plugin]);
  const ports = plugin.ports.filter((port) => port.input && port.control);
  const makeProps = (scene: string, delay: number) =>
    ({
      vm: {
        state: {
          phase: 'running',
          control: { session: 'scene-session', revision: 4, scene },
        },
        selected: { id: 'chorus' },
        selectedPluginUri: plugin.uri,
        selectedView: { label: 'CS Chorus 2', bypass: { value: 0 } },
        visibleControls: ports.map((port) => ({
          target: { kind: 'lv2', node: 'chorus', symbol: port.symbol },
          label: port.name ?? port.symbol,
          value: port.symbol === 'delay' ? delay : port.default,
          minimum: port.minimum,
          maximum: port.maximum,
          integer: port.integer,
          toggle: port.toggled,
          display: String(port.symbol === 'delay' ? delay : port.default),
        })),
      },
      rig: {
        connected: true,
        command: vi.fn(),
        setControlsTogether: vi.fn(),
      },
    }) as unknown as RigViewProps;

  const view = render(
    <LiveLv2Panel {...rangeProps} {...makeProps('plain', 12)} />,
  );
  const delay = await screen.findByRole('slider', { name: /delay/i });
  expect(delay).toHaveAttribute('aria-valuenow', '12');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(
    screen.getAllByRole('region', { name: /CS Chorus 2 controls/i }),
  ).toHaveLength(1);

  view.rerender(<LiveLv2Panel {...rangeProps} {...makeProps('velvet', 18)} />);
  expect(await screen.findByRole('slider', { name: /delay/i })).toHaveAttribute(
    'aria-valuenow',
    '18',
  );
});

it('sends one checked batch to the running node and reports a refused recall without changing the controls', async () => {
  const plugin = (catalog as Lv2Plugin[]).find(
    (p) => p.uri === 'urn:oxidal:plugin:moment#stereo',
  )!;
  vi.mocked(installedLv2).mockResolvedValue([plugin]);
  const ports = plugin.ports.filter((p) => p.input && p.control);
  const controls = Object.fromEntries(ports.map((p) => [p.symbol, p.default!]));
  const saved = { ...controls, length: 7, mix: 0 };
  vi.mocked(blockSettings).mockResolvedValue({
    revision: 1,
    entries: [
      {
        plugin: plugin.uri,
        id: 'a'.repeat(32),
        name: 'Dry break',
        controls: saved,
      },
    ],
  });
  const command = vi
    .fn()
    .mockResolvedValueOnce(false)
    .mockResolvedValueOnce(true);
  const state = {
    phase: 'running',
    control: { session: 'test-session', revision: 18 },
  };
  const props = {
    vm: {
      state,
      selected: { id: 'fx' },
      selectedPluginUri: plugin.uri,
      selectedView: { label: 'Moment' },
      visibleControls: ports.map((p) => ({
        target: { kind: 'lv2', node: 'fx', symbol: p.symbol },
        label: p.name ?? p.symbol,
        value: p.default,
        minimum: p.minimum,
        maximum: p.maximum,
        integer: p.integer,
        toggle: p.toggled,
        display: String(p.default),
      })),
    },
    rig: { connected: true, command },
  } as unknown as RigViewProps;
  const view = render(<LiveLv2Panel {...rangeProps} {...props} />);
  fireEvent.click(
    await screen.findByText('Named settings', { selector: 'summary' }),
  );
  for (let i = 0; i < 12; i++) {
    view.rerender(<LiveLv2Panel {...rangeProps} {...props} />);
    expect(
      screen.getAllByRole('region', { name: `${plugin.name} controls` }),
    ).toHaveLength(1);
  }
  const select = screen.getByLabelText('Saved settings for Moment');
  await waitFor(() => expect(select).toHaveTextContent('Dry break'));
  fireEvent.change(select, { target: { value: 'a'.repeat(32) } });
  const apply = screen.getByRole('button', { name: 'Apply to playing block' });
  fireEvent.click(apply);
  await screen.findByText(/device did not confirm/i);
  expect(command).toHaveBeenCalledExactlyOnceWith(
    {
      kind: 'apply_block_settings',
      command: { session: 'test-session', expected_revision: 18, node: 'fx' },
      plugin: plugin.uri,
      controls: saved,
    },
    true,
    state,
  );
  expect(screen.queryByRole('button', { name: 'Undo recall' })).toBeNull();
  fireEvent.click(apply);
  await screen.findByText('Settings applied to the playing block.');
  expect(command).toHaveBeenCalledTimes(2);
});
