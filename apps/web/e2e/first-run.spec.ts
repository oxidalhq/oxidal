// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, test } from '@playwright/test';

test('first run stays on one screen from start to Rig', async ({
  page,
}, info) => {
  await page.goto('/');
  await expect(page).toHaveURL(/#settings\/essentials\/setup$/);
  await expect(
    page.getByRole('heading', { name: 'Set up your rig.' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Mute', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main menu' })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole('button', { name: 'Go to Rig' }),
  ).toBeInViewport();
  await expect(page.locator('[data-slot=focus-navigation]')).toBeVisible();
  await page.screenshot({
    path: info.outputPath('first-run.png'),
    fullPage: true,
  });
  await page.getByRole('button', { name: 'Start setup' }).click();
  // Leaving every step reaches the end without leaving setup.
  const skip = page.getByRole('button', {
    name: /^(Skip|Next|Finish)$/,
  });
  const end = page.getByRole('heading', { name: 'Almost ready' });
  for (let step = 0; step < 6 && !(await end.isVisible()); step += 1) {
    await expect(page).toHaveURL(/#settings\/essentials\/setup$/);
    const heading = await page.getByRole('heading', { level: 1 }).innerText();
    await skip.click();
    await expect(
      page.getByRole('heading', { level: 1, name: heading, exact: true }),
    ).toHaveCount(0);
  }
  await expect(end).toBeVisible();
  await page.goto('/#settings/essentials/setup');
  await page.getByRole('button', { name: 'Go to Rig', exact: true }).click();
  await expect(page).toHaveURL(/#rig$/);
});

test('first run preserves an explicit library link on a new browser', async ({
  page,
}) => {
  await page.goto('/#library/oxidal');
  await expect(page).toHaveURL(/#library\/oxidal$/);
  await expect(
    page.getByRole('heading', { name: 'Set up your rig.' }),
  ).toHaveCount(0);
});

test('returning player sees current checks and can reopen the setup guide', async ({
  page,
}) => {
  await page.goto('/#settings/essentials');
  const checks = page.getByRole('list', { name: 'Before you play' });
  await expect(
    checks.getByText('Choose and start an audio interface'),
  ).toBeVisible();
  await checks.getByRole('button', { name: 'Audio setup' }).click();
  await expect(page).toHaveURL(/#settings\/audio$/);
  await page.goto('/#settings/essentials');
  await page.getByRole('button', { name: 'Open setup guide' }).click();
  await expect(
    page.getByRole('heading', { name: 'Set up your rig.' }),
  ).toBeVisible();
});

test('setup proves the interface, then checks the guitar level', async ({
  page,
}, info) => {
  const probe = {
    endpoint: 'hw:CARD=Jogg,DEV=0',
    sample_rate: 48000,
    channels: 2,
    format: 's32',
    period_frames: 128,
    periods: 3,
  };
  await page.route('**/api/v1/audio/devices', (route) =>
    route.fulfill({
      json: {
        backend_available: true,
        streaming_available: true,
        warnings: [],
        endpoints: ['capture', 'playback'].map((direction) => ({
          id: probe.endpoint,
          name: 'Hotone Jogg',
          direction,
        })),
      },
    }),
  );
  await page.route('**/api/v1/audio/test-sound', (route) =>
    route.fulfill({
      json: {
        input: { ...probe, direction: 'capture' },
        output: { ...probe, direction: 'playback' },
      },
    }),
  );
  let listening: unknown;
  await page.route('**/api/v1/tuner', async (route) => {
    if (route.request().method() === 'POST') {
      const update = route.request().postDataJSON() as { enabled: boolean };
      if (update.enabled) listening = update;
    }
    await route.fulfill({
      json: {
        available: true,
        standalone: true,
        enabled: true,
        output_muted: true,
      },
    });
  });
  await page.route('**/api/v1/setup', async (route) => {
    if (route.request().method() === 'PUT')
      return route.fulfill({ json: route.request().postDataJSON() });
    return route.fulfill({
      json: { step: 'audio', done: [], skipped: [], finished: false },
    });
  });
  await page.route(/\/api\/v1\/monitor$/, async (route) => {
    const response = await route.fetch();
    const channel = { peak_dbfs: -9.4, rms_dbfs: -20, clips: 0 };
    await route.fulfill({
      json: {
        ...(await response.json()),
        audio: {
          deadline_us: 2666,
          frames: 128,
          input: [channel, channel],
          output: [channel, channel],
          invalid_samples: 0,
          process_us_p50: 100,
          process_us_p95: 150,
          process_us_max: 200,
        },
      },
    });
  });
  // The device remembers the step, so a new browser continues at audio.
  await page.goto('/');
  await page.getByRole('button', { name: 'Play test sound' }).click();
  await page.screenshot({ path: info.outputPath('audio.png') });
  await page.getByRole('button', { name: 'Yes', exact: true }).click();
  await expect(page.getByText('Sound works.')).toBeVisible();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Play your loudest chord' }),
  ).toBeVisible();
  await expect
    .poll(() => listening)
    .toMatchObject({
      output_muted: true,
      stream: { input_map: [0, 0], output_map: [0, 1] },
    });
  await page.screenshot({ path: info.outputPath('level.png') });
  await expect(page.getByText('Good level.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Choose a first tone' }),
  ).toBeVisible();
  await page.screenshot({ path: info.outputPath('tone.png') });
  await page.getByRole('button', { name: 'Open the Library' }).click();
  await expect(page).toHaveURL(/#library\/oxidal/);
});

test('setup asks for the country, then lists the networks', async ({
  page,
}, info) => {
  const sent: unknown[] = [];
  const radio = { country: 'NZ', channels: [1, 6, 11] };
  // Keep this step out of the shared test device, which other tests start from.
  await page.route('**/api/v1/setup', (route) =>
    route.fulfill({
      json:
        route.request().method() === 'PUT'
          ? route.request().postDataJSON()
          : { done: [], skipped: [], finished: false },
    }),
  );
  await page.route('**/api/v1/device/network', async (route) => {
    if (route.request().method() === 'POST') {
      const command = route.request().postDataJSON() as {
        type: string;
        country?: string;
      };
      if (command.type === 'country') {
        sent.push(command);
        radio.country = command.country!;
      }
    }
    await route.fulfill({
      json: {
        available: true,
        wireless_enabled: true,
        message: '',
        pending: null,
        policy: null,
        radio,
        capabilities: {
          schema_version: 1,
          saved_connect: true,
          open_join: true,
          hotspot_radio: true,
          country: true,
        },
        interfaces: [
          {
            name: 'wlan0',
            kind: 'wifi',
            state: 'connected',
            connection: 'oxidal-hotspot',
          },
        ],
        networks: [
          { ssid: 'Home 5G', security: 'WPA2', signal: 80, active: false },
        ],
        saved: [],
      },
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Start setup' }).click();
  await expect(
    page.getByRole('heading', { name: 'Which country are you in?' }),
  ).toBeVisible();
  await page.screenshot({ path: info.outputPath('country.png') });
  const country = page.getByRole('combobox', { name: 'Country' });
  await country.fill('austral');
  await page.getByRole('option', { name: 'Australia' }).click();
  await page.getByRole('button', { name: 'Use this country' }).click();
  await expect(
    page.getByRole('heading', { name: 'Choose your Wi-Fi' }),
  ).toBeVisible();
  expect(sent).toEqual([{ type: 'country', country: 'AU' }]);
  // Back returns to the question without leaving the step.
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(country).toBeVisible();
});

test('returning player can review optional stem models without downloading them', async ({
  page,
}) => {
  const requests: string[] = [];
  await page.route('**/api/v1/setup', (route) =>
    route.fulfill({
      json: { step: 'effects', done: [], skipped: [], finished: false },
    }),
  );
  await page.route('**/api/v1/media/splitter**', (route) => {
    requests.push(route.request().method());
    return route.fulfill({
      json: {
        programInstalled: true,
        download: null,
        error: null,
        models: ['four', 'six'].map((mode) => ({
          mode,
          bytes: 85000000,
          installed: false,
          removable: false,
        })),
      },
    });
  });
  await page.goto('/#settings/essentials');
  await page.getByRole('button', { name: 'Open setup guide' }).click();
  const revision = '9128f6ee0f1b8e333b5b8d12613aefb3bebc249a';
  for (const location of ['setup', 'settings']) {
    if (location === 'settings') await page.goto('/#settings/plugins');
    await expect(
      page.getByRole('link', { name: 'Demucs on GitHub' }),
    ).toHaveAttribute('href', 'https://github.com/facebookresearch/demucs');
    for (const mode of ['Four', 'Six']) {
      const file = mode === 'Four' ? 'htdemucs.onnx' : 'htdemucs_6s.onnx';
      const source = page.getByRole('link', {
        name: `${file} on Hugging Face`,
      });
      await expect(source).toBeVisible();
      await expect(source).toHaveAttribute(
        'href',
        `https://huggingface.co/HRSadeghi/demucs-onnx/blob/${revision}/${file}`,
      );
      await expect(source).toHaveAttribute('target', '_blank');
      await page.getByRole('button', { name: `Install ${mode} stems` }).click();
      const dialog = page.getByRole('dialog', {
        name: `Install ${mode} stems?`,
      });
      await expect(dialog.getByRole('checkbox')).not.toBeChecked();
      await expect(
        dialog.getByRole('button', { name: 'Download and install' }),
      ).toBeDisabled();
      await dialog.getByRole('button', { name: 'Not now' }).click();
      await expect(dialog).toHaveCount(0);
    }
  }
  expect(requests.length).toBeGreaterThan(0);
  expect(requests.every((method) => method === 'GET')).toBe(true);
});
