// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, type Page, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';

import type { Lv2Plugin, RigAudioState } from '../src/api';
import { lv2Effect } from '../src/rigDraft';
import { buildRoute } from '../src/rigRoute';

const echo: Lv2Plugin = {
  uri: 'urn:oxidal:plugin:echo#stereo',
  name: 'Oxidal Echo (Stereo)',
  category: 'Delay',
  ports: ['in_l', 'in_r', 'out_l', 'out_r'].map((symbol, index) => ({
    index,
    symbol,
    audio: true,
    control: false,
    input: index < 2,
    output: index >= 2,
    integer: false,
    logarithmic: false,
    latency: false,
    toggled: false,
  })),
};

/** The playing rig is simulated; its routing and notes come from the daemon. */
async function playing(page: Page, base: RigAudioState, revision: string) {
  const stream = {
    endpoint: 'default',
    sample_rate: 48000,
    channels: 2,
    format: 's16' as const,
    period_frames: 128,
    periods: 3,
  };
  const state: RigAudioState = {
    ...base,
    phase: 'running',
    device_owned: true,
    configured: {
      revision,
      stream: {
        input: { ...stream, direction: 'capture' },
        output: { ...stream, direction: 'playback' },
        input_map: [0, 1],
        output_map: [0, 1],
      },
    },
    control: {
      session: randomUUID(),
      revision: 1,
      source_revision: revision,
      buffer_bytes: 1024,
      latency_frames: 0,
      modified: false,
      controls: [],
    },
  };
  await page.route('**/api/v1/plugins/lv2?*', (route) =>
    route.fulfill({ json: { sample_rate: 48000, plugins: [echo] } }),
  );
  await page.route('**/api/v1/rig-audio', (route) =>
    route.fulfill({ json: state }),
  );
}

test('canvas notes are added from the canvas menu and kept beside the preset', async ({
  page,
  request,
}) => {
  test.setTimeout(90000);
  const id = randomUUID();
  const publish = async (name: string) => {
    const published = await request.post('/api/v1/presets/rigs', {
      data: buildRoute(id, name, [{ ...lv2Effect(echo), id: 'echo' }], 'prof'),
    });
    expect(published.ok(), await published.text()).toBe(true);
    return ((await published.json()) as { revision: string }).revision;
  };
  const first = await publish('Notes Check');
  const notesUrl = (revision: string) =>
    `/api/v1/presets/rigs/${revision}/notes`;
  try {
    const base: RigAudioState = await (
      await request.get('/api/v1/rig-audio')
    ).json();
    await playing(page, base, first);
    await page.goto('/#rig');
    const focus = page.getByRole('region', { name: 'Focus rig' });
    const canvas = focus.locator('[data-slot="chain-canvas"]');
    await expect(canvas).toBeVisible();

    // Right-click empty canvas: the existing menu offers a note there.
    const box = (await canvas.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + 60, {
      button: 'right',
    });
    const menu = page.getByRole('dialog', { name: 'Canvas shortcuts' });
    await expect(menu.getByRole('button', { name: 'Fit rig' })).toBeVisible();
    await menu.getByRole('button', { name: 'Add note here' }).click();
    const field = page.getByRole('textbox', { name: 'Note text' });
    await expect(field).toBeFocused();
    await field.fill('**Bridge:** back the gain off');
    const saved = page.waitForResponse(
      (response) =>
        response.url().endsWith(notesUrl(first)) &&
        response.request().method() === 'PUT',
    );
    await page.keyboard.press('Escape');
    expect((await saved).status()).toBe(200);
    const note = page.getByRole('note', {
      name: 'Note: Bridge: back the gain off',
    });
    await expect(note).toBeVisible();
    await expect(note.locator('strong')).toHaveText('Bridge:');

    // The Tree lists notes to read and sends you to the Map to edit.
    await page.getByRole('button', { name: 'Tree', exact: true }).click();
    // A phone keeps the space for the block while its panel is open.
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Notes · 1' }).click();
    const list = page.getByRole('dialog', { name: 'Canvas notes' });
    await expect(
      list.getByRole('listitem', { name: 'Note: Bridge: back the gain off' }),
    ).toBeVisible();
    await list.getByRole('button', { name: /Show on Map/ }).click();
    await expect(note).toBeVisible();

    // Kept on the device: a reload shows it, and so does a new version.
    await page.reload();
    await expect(note).toBeVisible();
    const second = await publish('Notes Check, louder');
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await playing(page, base, second);
    await page.reload();
    await expect(note).toBeVisible();
    const read = await (await request.get(notesUrl(second))).json();
    expect(read.notes).toHaveLength(1);
    expect(read.notes[0].text).toBe('**Bridge:** back the gain off');

    // The device refuses a set it cannot keep.
    const refused = await request.put(notesUrl(second), {
      data: {
        expected: read.revision,
        notes: [{ ...read.notes[0], text: 'x'.repeat(20001) }],
      },
    });
    expect(refused.status()).toBe(422);
    const stale = await request.put(notesUrl(second), {
      data: { expected: 'old', notes: [] },
    });
    expect(stale.status()).toBe(409);
  } finally {
    const read = await (await request.get(notesUrl(first))).json();
    await request.put(notesUrl(first), {
      data: { expected: read.revision, notes: [] },
    });
  }
});
