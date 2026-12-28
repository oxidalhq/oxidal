// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

import { AiAssistants } from './AiAssistants';
import { assistants, deviceCertificate, deviceNetwork } from './api';
import { assistantAddresses, usedAgo } from './assistantConnection';

vi.mock('./api', () => ({
  assistants: vi.fn(),
  deviceCertificate: vi.fn(),
  deviceNetwork: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it('offers the name, the router address and the hotspot, and marks what the certificate leaves out', () => {
  const page = { origin: 'https://oxidal.local', protocol: 'https:', port: '' };
  const names = ['oxidal.local', '10.42.0.1'];
  const local = ['192.168.1.20', '10.42.0.1'];
  expect(
    assistantAddresses(page, names, local).map((a) => [a.url, a.covered]),
  ).toEqual([
    ['https://oxidal.local/mcp', true],
    ['https://192.168.1.20/mcp', false],
    ['https://10.42.0.1/mcp', true],
  ]);
  expect(
    assistantAddresses(
      { ...page, port: '8443' },
      ['studio.local', '192.168.1.20'],
      ['192.168.1.20'],
    ).map((a) => [a.url, a.covered]),
  ).toEqual([
    ['https://studio.local:8443/mcp', true],
    ['https://192.168.1.20:8443/mcp', true],
  ]);
  // Oxidal on this same computer needs no certificate.
  expect(
    assistantAddresses(
      { origin: 'http://127.0.0.1:3210', protocol: 'http:', port: '3210' },
      [],
      ['192.168.1.20'],
    ).map((a) => a.url),
  ).toEqual(['http://127.0.0.1:3210/mcp']);
});

it('says when a program last connected, even if the clocks differ', () => {
  const minute = 60_000;
  expect(usedAgo(1000, 0)).toBe('just now');
  expect(usedAgo(0, 5 * minute)).toBe('5 minutes ago');
  expect(usedAgo(0, 60 * minute)).toBe('1 hour ago');
  expect(usedAgo(0, 49 * 60 * minute)).toBe('2 days ago');
});

it('makes a key, shows it in the command and removes the program only after a yes', async () => {
  const user = userEvent.setup();
  vi.mocked(deviceCertificate).mockRejectedValue(new Error('none'));
  vi.mocked(deviceNetwork).mockRejectedValue(new Error('none'));
  const studio = {
    id: 'a1',
    name: 'Studio',
    program: 'claude' as const,
    access: 'create' as const,
    last_used_ms: null,
  };
  let held = { enabled: true, assistants: [] as (typeof studio)[] };
  vi.mocked(assistants).mockImplementation((command) => {
    if (command?.action === 'add') held = { ...held, assistants: [studio] };
    if (command?.action === 'remove') held = { ...held, assistants: [] };
    return Promise.resolve(
      command?.action === 'add' ? { ...held, key: 'oxidal_new' } : held,
    );
  });
  render(<AiAssistants onCertificate={() => {}} />);
  await user.click(
    await screen.findByRole('button', { name: 'Add an assistant' }),
  );
  await user.type(screen.getByLabelText('Name (optional)'), 'Studio');
  await user.click(screen.getByRole('button', { name: 'Create key' }));
  expect(assistants).toHaveBeenCalledWith({
    action: 'add',
    name: 'Studio',
    program: 'claude',
    access: 'create',
  });
  expect(await screen.findByText(/Bearer oxidal_new/)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Done' }));
  expect(screen.queryByText(/oxidal_new/)).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Remove Studio' }));
  expect(assistants).not.toHaveBeenCalledWith({ action: 'remove', id: 'a1' });
  await user.click(await screen.findByRole('button', { name: 'Remove' }));
  expect(assistants).toHaveBeenCalledWith({ action: 'remove', id: 'a1' });
});

it('explains each access level and cancels setup without adding an assistant', async () => {
  const user = userEvent.setup();
  vi.mocked(deviceCertificate).mockRejectedValue(new Error('none'));
  vi.mocked(deviceNetwork).mockRejectedValue(new Error('none'));
  vi.mocked(assistants).mockResolvedValue({ enabled: true, assistants: [] });
  render(<AiAssistants onCertificate={() => {}} />);
  await user.click(
    await screen.findByRole('button', { name: 'Add an assistant' }),
  );
  expect(
    screen.getByText(/checkpoint a session and restore saved edits/),
  ).toBeVisible();
  expect(screen.getByText(/Leaves playback alone/)).toBeVisible();
  expect(screen.getByText(/may send text and audio clips/)).toBeVisible();
  await user.click(screen.getByRole('radio', { name: 'Look' }));
  expect(screen.getByText(/Cannot save changes/)).toBeVisible();
  await user.click(screen.getByRole('radio', { name: 'Play' }));
  expect(screen.getByText(/records your guitar/)).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('button', { name: 'Create key' })).toBeNull();
  expect(vi.mocked(assistants).mock.calls.every(([command]) => !command)).toBe(
    true,
  );
});
