// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { mkdir, readFile } from 'node:fs/promises';

import type { Monitoring } from '../src/api';
import {
  goTo,
  openCapsule,
  selectSettingsSection,
  selectWorkspaceSection,
  setDisplayMode,
  useClassicNavigation,
} from './display';
test('monitor shows measured stereo data, freezes, resets and marks stale readings', async ({
  page,
}, info) => {
  await useClassicNavigation(page);
  test.setTimeout(90000);
  let sequence = 1;
  let stale = false;
  let disconnected = false;
  let mixed = false;
  const channel = { peak_dbfs: -6, rms_dbfs: -12, clips: 2 };
  await page.route('**/api/v1/monitor', async (route) => {
    if (disconnected) return route.abort('failed');
    const state: Monitoring = {
      sequence: sequence++,
      host: {
        cpu_percent: 23.4,
        cpu_cores: [
          { core: 0, percent: 4 },
          { core: 2, percent: 42.8 },
        ],
        memory_used_bytes: 512 * 1048576,
        memory_total_bytes: 4096 * 1048576,
        temperature_c: 48.2,
        temperature_sensor: 'cpu-thermal',
      },
      audio_phase: mixed ? 'failed' : 'running',
      graph_phase: 'stopped',
      rig_phase: mixed ? 'running' : 'stopped',
      source: mixed ? 'Mixed rig' : 'Saved preset',
      audio_age_ms: stale ? 5000 : 150,
      xruns: null,
      error: null,
      stream: {
        input: {
          endpoint: 'hw:CARD=Test,DEV=0',
          direction: 'capture',
          sample_rate: 48000,
          channels: 2,
          format: 's16',
          period_frames: 128,
          periods: 3,
        },
        output: {
          endpoint: 'hw:CARD=Test,DEV=0',
          direction: 'playback',
          sample_rate: 48000,
          channels: 2,
          format: 's16',
          period_frames: 128,
          periods: 3,
        },
        input_map: [0, 1],
        output_map: [0, 1],
      },
      audio: {
        frames: sequence * 48000,
        audio_cpu: 0,
        input: [channel, { ...channel, clips: 0 }],
        output: [
          { ...channel, peak_dbfs: -3 },
          { ...channel, peak_dbfs: -9 },
        ],
        process_us_p50: 300,
        process_us_p95: 450,
        process_us_max: 620,
        deadline_us: 2666.67,
        invalid_samples: 0,
      },
    };
    await route.fulfill({ json: state });
  });
  await page.route('**/api/v1/guitars', (route) =>
    route.fulfill({
      json: {
        active: 'fixture',
        reference: 'fixture',
        guitars: [
          {
            id: 'fixture',
            name: 'Stage guitar',
            trim_db: 0,
            peak_dbfs: -12,
            noise_dbfs: -70,
            gate: true,
            verification: {
              endpoint: 'hw:CARD=Test,DEV=0',
              sample_rate: 48000,
              channels: 2,
              format: 's16',
              period_frames: 128,
              periods: 3,
              input_map: [0, 1],
              verified_at_ms: Date.UTC(2026, 10, 1, 6, 0),
            },
          },
        ],
      },
    }),
  );
  await page.goto('/#rig');
  const strip = page.getByRole('complementary', {
    name: 'DSP and system resources',
  });
  const deviceHealth = strip.getByRole('button', { name: /device health/ });
  if (
    await page
      .locator('[data-slot="display-bar"], [data-slot="capsule-header"]')
      .first()
      .isVisible()
  ) {
    // The floating capsule (and the older display bar) keep the health chip in
    // reach; its popover holds every reading.
    await expect(strip.getByTestId('resource-state')).toHaveText(
      'Audio running',
    );
    // Simple (the default, as C2): the status shows when the capsule opens.
    await openCapsule(page);
    await deviceHealth.click();
    const health = page.getByRole('dialog', { name: 'Device health' });
    await expect(
      health.getByRole('group', { name: /^Processing/ }),
    ).toBeVisible();
    await expect(
      health.getByRole('group', { name: /^Whole device: 23%/ }),
    ).toBeVisible();
    await expect(health.getByText('Clips', { exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(health).toHaveCount(0);
    // Detailed keeps the light and its word in the closed capsule too.
    await goTo(page, 'Settings');
    await selectSettingsSection(page, 'Display');
    const statusMode = page.getByRole('radiogroup', {
      name: 'Status at the top',
      exact: true,
    });
    await expect(
      statusMode.getByRole('radio', { name: 'Simple', exact: true }),
    ).toBeChecked();
    await statusMode
      .getByRole('radio', { name: 'Detailed', exact: true })
      .click();
    await page.mouse.move(5, 500);
    await expect(
      page.locator('[data-slot="floating-capsule"][data-phase="rest"]'),
    ).toBeVisible();
    // Audio is running here, so the capsule may fold into its bubble; the
    // choice itself is what the capsule follows.
    const capsule = page.locator('[data-slot="floating-capsule"]');
    await expect(capsule).toHaveAttribute('data-status', 'always');
    await statusMode
      .getByRole('radio', { name: 'Simple', exact: true })
      .click();
  } else {
    const dsp = strip.getByRole('group', { name: /^DSP: 17%/ });
    await expect(dsp).toBeVisible();
    await expect(deviceHealth).toHaveCount(0);
    await goTo(page, 'Settings');
    await selectSettingsSection(page, 'Display');
    const statusMode = page.getByRole('radiogroup', {
      name: 'Status at the top',
      exact: true,
    });
    await expect(
      statusMode.getByRole('radio', { name: 'Detailed', exact: true }),
    ).toBeChecked();
    await statusMode
      .getByRole('radio', { name: 'Simple', exact: true })
      .click();
    await expect(deviceHealth).toBeVisible();
    await expect(dsp).toHaveCount(0);
    await deviceHealth.click();
    const health = page.getByRole('dialog', { name: 'Device health' });
    await expect(health.getByText('Clips', { exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(health).toHaveCount(0);
    await statusMode
      .getByRole('radio', { name: 'Detailed', exact: true })
      .click();
    await expect(strip.getByTestId('resource-state')).toHaveText(
      'Audio running',
    );
    await expect(strip.getByRole('group', { name: /^DSP: 17%/ })).toBeVisible();
    await expect(
      strip.getByRole('group', { name: 'CPU: 23%', exact: true }),
    ).toBeVisible();
    await expect(
      strip.getByRole('group', { name: 'RAM: 0.5 GiB, of 4', exact: true }),
    ).toBeVisible();
    await expect(
      strip.getByRole('group', { name: 'Dropouts: —', exact: true }),
    ).toBeVisible();
  }
  await goTo(page, 'Library');
  await expect(strip).toBeVisible();
  await goTo(page, 'Levels');
  // The readings are tabs; the guitar's are under Guitar.
  await page.getByRole('tab', { name: /^Guitar/ }).click();
  await expect(page.getByText('Current input verified')).toBeVisible();
  await selectWorkspaceSection(page, 'Levels', 'Diagnostics');
  const panel = page.getByRole('region', {
    name: 'Audio and system monitoring',
  });
  await expect(
    panel.getByRole('status', { name: 'Monitoring state' }),
  ).toHaveText('TONE3000 preset · live');
  await expect(panel.getByText('Last observed on CPU 0')).toBeVisible();
  await expect(panel.getByText('CPU 0 · 4.0% / CPU 2 · 42.8%')).toBeVisible();
  mixed = true;
  await expect(
    panel.getByRole('status', { name: 'Monitoring state' }),
  ).toHaveText('Preset with scenes · live');
  const wrapped = await panel
    .locator('.meter-heading > *')
    .evaluateAll((items) =>
      items.some((item) => {
        const range = document.createRange();
        range.selectNodeContents(item);
        const lines = new Set(
          Array.from(range.getClientRects()).map((r) => Math.round(r.top)),
        );
        return lines.size > 1 || item.scrollWidth > item.clientWidth + 1;
      }),
    );
  expect(wrapped).toBe(false);

  await expect(strip.getByTestId('resource-state')).toHaveText('Audio running');
  await expect(
    panel.getByRole('meter', { name: 'Output L peak' }),
  ).toHaveAttribute('aria-valuenow', '-3');
  await expect(panel.getByText('CLIP · 2')).toHaveCount(3);
  await panel.getByRole('button', { name: 'Freeze readings' }).click();
  // History freezes, but the always-visible strip must keep polling.
  stale = true;
  await expect(strip.getByTestId('resource-state')).toHaveText('Audio stale');
  await expect(strip).not.toContainText('17%');
  await expect(
    panel.getByRole('meter', { name: 'Output L peak' }),
  ).toHaveAttribute('aria-valuenow', '-3');
  stale = false;
  await expect(
    panel.getByRole('status', { name: 'Monitoring state' }),
  ).toHaveText('Frozen readings');
  await panel.getByRole('button', { name: 'Reset view' }).click();
  await expect(panel.getByText('CLIP · 2')).toHaveCount(0);
  await panel.getByRole('button', { name: 'Resume readings' }).click();
  for (const mode of ['stage', 'sunlight', 'epaper'] as const) {
    await setDisplayMode(page, mode);
    await selectWorkspaceSection(page, 'Levels', 'Diagnostics');
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    const audit = await new AxeBuilder({ page })
      .include('[aria-label="Audio and system monitoring"]')
      .include('[aria-label="DSP and system resources"]')
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze();
    expect(audit.violations).toEqual([]);
  }
  if (info.project.name === 'boox-air3c') {
    await setDisplayMode(page, 'epaper');
    await selectWorkspaceSection(page, 'Levels', 'Diagnostics');
    // E-paper must distinguish series without colour, in both plot and legend.
    for (const label of ['Output peak · dBFS', 'Processing budget · %']) {
      const chart = page.getByRole('figure', { name: label });
      await expect(chart.locator('path[stroke-dasharray="6 4"]')).toHaveCount(
        1,
      );
      expect(
        await chart
          .locator('figcaption [aria-hidden]')
          .last()
          .evaluate((element) => getComputedStyle(element).borderTopStyle),
      ).toBe('dashed');
    }
    const portrait = page.viewportSize()!;
    for (const viewport of [
      portrait,
      { width: portrait.height, height: portrait.width },
    ]) {
      await page.setViewportSize(viewport);
      await expect(strip).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      expect(
        await strip.evaluate(
          (element) => getComputedStyle(element).animationName,
        ),
      ).toBe('none');
      await page.screenshot({
        path: info.outputPath(`boox-resources-${viewport.width}.png`),
        fullPage: true,
      });
    }
    await page.setViewportSize(portrait);
  }
  await setDisplayMode(page, 'stage');
  await selectWorkspaceSection(page, 'Levels', 'Diagnostics');
  await mkdir('../../.local/previews/monitor', { recursive: true });
  await page.screenshot({
    path: `../../.local/previews/monitor/${info.project.name}-fixture.png`,
    fullPage: true,
  });
  stale = true;
  await expect(
    panel.getByRole('status', { name: 'Monitoring state' }),
  ).toHaveText('Preset with scenes · waiting for live readings');
  await expect(
    panel.getByRole('img', { name: 'Output L peak: No live reading' }),
  ).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  expect((await strip.boundingBox())!.y).toBeGreaterThanOrEqual(0);
  await expect(panel.getByText('Last observed on CPU 0')).toHaveCount(0);
  disconnected = true;
  await expect(strip.getByTestId('resource-state')).toHaveText('Disconnected');
  await expect(strip).not.toContainText('23%');
  await expect(strip).not.toContainText('0.5 GiB');
  await expect(panel.getByText('CPU 0 · 4.0% / CPU 2 · 42.8%')).toHaveCount(0);
});

test('monitor shows device history after browser reload and exports retained samples', async ({
  page,
  request,
}) => {
  await useClassicNavigation(page);
  await expect
    .poll(
      async () => {
        const response = await request.get('/api/v1/monitor/history');
        expect(response.ok()).toBe(true);
        return (await response.json()).records.length;
      },
      { timeout: 10000 },
    )
    .toBeGreaterThan(0);
  const initial = await (await request.get('/api/v1/monitor/history')).json();
  await page.goto('/#rig');
  await goTo(page, 'Levels');
  await selectWorkspaceSection(page, 'Levels', 'Diagnostics');
  await page.getByRole('tab', { name: 'History', exact: true }).click();
  await page.getByText('Device history', { exact: true }).click();
  await expect(
    page.getByRole('figure', { name: 'Recorded DSP and CPU · %' }),
  ).toBeVisible();
  await page.getByLabel('History range', { exact: true }).click();
  await page
    .getByRole('option', { name: 'Last 5 min · this run', exact: true })
    .click();
  await page.getByLabel('History metric', { exact: true }).click();
  await page.getByRole('option', { name: 'RAM', exact: true }).click();
  await expect(
    page.getByRole('figure', { name: 'Recorded RAM · %' }),
  ).toBeVisible();
  await page.getByLabel('History metric', { exact: true }).click();
  await page.getByRole('option', { name: 'New xruns', exact: true }).click();
  await expect(
    page.getByRole('figure', { name: 'Recorded New xruns per sample · count' }),
  ).toBeVisible();
  const csvPending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export shown CSV' }).click();
  const csvDownload = await csvPending;
  expect(csvDownload.suggestedFilename()).toBe('oxidal-monitor-shown.csv');
  const csv = await readFile((await csvDownload.path())!, 'utf8');
  expect(csv).toContain(
    'recorded_at_utc,recorder_session,audio_session,elapsed_ms',
  );
  expect(csv).toContain('xruns_total');
  expect(csv.split('\r\n').length).toBeGreaterThan(2);
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  const download = await request.get('/api/v1/monitor/history/export');
  expect(download.headers()['content-disposition']).toContain(
    'monitor-history.json',
  );
  const exported = await download.json();
  expect(exported.records).toEqual(
    expect.arrayContaining([initial.records[0]]),
  );
  await page.getByRole('button', { name: 'Reset view', exact: true }).click();
  await page.reload();
  await goTo(page, 'Levels');
  await selectWorkspaceSection(page, 'Levels', 'Diagnostics');
  await page.getByRole('tab', { name: 'History', exact: true }).click();
  await page.getByText('Device history', { exact: true }).click();
  await expect(
    page.getByRole('figure', { name: 'Recorded DSP and CPU · %' }),
  ).toBeVisible();
  const restored = await (await request.get('/api/v1/monitor/history')).json();
  expect(restored.records).toEqual(
    expect.arrayContaining([initial.records[0]]),
  );
  const portrait = page.viewportSize()!;
  for (const size of [
    portrait,
    { width: portrait.height, height: portrait.width },
  ]) {
    await page.setViewportSize(size);
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      )
      .toBe(true);
  }
});

test('monitor shows redacted control audit with filters and reload persistence', async ({
  page,
  request,
}, info) => {
  await useClassicNavigation(page);
  await request.post('/api/v1/device/network?password=PRIVATE_QUERY', {
    data: { password: 'PRIVATE_BODY' },
  });
  await expect
    .poll(async () => {
      const history = await (await request.get('/api/v1/audit')).json();
      return history.records.some(
        (r: { operation: string }) => r.operation === 'network',
      );
    })
    .toBe(true);
  await page.goto('/#rig');
  await goTo(page, 'Levels');
  await selectWorkspaceSection(page, 'Levels', 'Diagnostics');
  await page.getByRole('tab', { name: 'Control changes', exact: true }).click();
  const recent = page.getByRole('list', { name: 'Audit log entries' });
  await page.getByRole('radio', { name: 'Refused' }).click();
  await expect(recent).toContainText('Wi-Fi / device');
  await expect(recent).toContainText('Refused');
  await page.getByRole('radio', { name: 'All', exact: true }).click();
  await page.getByRole('tab', { name: 'Control changes', exact: true }).click();
  await page.getByText('Control audit', { exact: true }).click();
  const panel = page.getByRole('region', { name: 'Control request history' });
  await expect(panel.getByText(/Accepted means/)).toBeVisible();
  await panel.getByLabel('Operation', { exact: true }).click();
  await page
    .getByRole('option', { name: 'Wi-Fi / device', exact: true })
    .click();
  await panel.getByLabel('Outcome', { exact: true }).click();
  await page.getByRole('option', { name: 'Rejected', exact: true }).click();
  await expect(
    panel.getByRole('list', { name: 'Audit entries' }),
  ).toContainText('Wi-Fi / device');
  await panel.getByLabel('From', { exact: true }).fill('2099-01-01T00:00');
  await expect(panel.getByText('No matching requests.')).toBeVisible();
  await panel.getByLabel('From', { exact: true }).fill('');
  await panel.getByLabel('Outcome', { exact: true }).click();
  await page.getByRole('option', { name: 'Accepted', exact: true }).click();
  await expect(panel.getByText('No matching requests.')).toBeVisible();
  await panel.getByLabel('Outcome', { exact: true }).click();
  await page.getByRole('option', { name: 'All outcomes', exact: true }).click();
  const filteredDownload = page.waitForEvent('download');
  await panel
    .getByRole('button', { name: 'Export filtered', exact: true })
    .click();
  const filtered = await filteredDownload;
  expect(filtered.suggestedFilename()).toBe('oxidal-audit-filtered.json');
  const filteredData = JSON.parse(
    await readFile((await filtered.path())!, 'utf8'),
  );
  expect(filteredData.records.length).toBeGreaterThan(0);
  expect(
    filteredData.records.every(
      (r: { operation: string }) => r.operation === 'network',
    ),
  ).toBe(true);
  expect(JSON.stringify(filteredData)).not.toContain('PRIVATE');
  await panel
    .getByRole('button', { name: 'Clear filters', exact: true })
    .click();
  await expect(panel.getByLabel('Operation', { exact: true })).toHaveText(
    'All operations',
  );
  const download = await request.get('/api/v1/audit/export');
  expect(download.headers()['content-disposition']).toContain(
    'control-audit.json',
  );
  expect(await download.text()).not.toContain('PRIVATE');
  const portrait = page.viewportSize()!;
  for (const size of [
    portrait,
    { width: portrait.height, height: portrait.width },
  ]) {
    await page.setViewportSize(size);
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      )
      .toBe(true);
  }
  await page.setViewportSize(portrait);
  await panel.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: info.outputPath('control-audit.png'),
    fullPage: true,
  });
  await page.reload();
  await goTo(page, 'Levels');
  await selectWorkspaceSection(page, 'Levels', 'Diagnostics');
  await page.getByRole('tab', { name: 'Control changes', exact: true }).click();
  await page.getByText('Control audit', { exact: true }).click();
  await expect(page.getByRole('list', { name: 'Audit entries' })).toContainText(
    'Wi-Fi / device',
  );
});
