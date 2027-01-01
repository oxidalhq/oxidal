// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  type APIRequestContext,
  expect,
  type Page,
  test,
} from '@playwright/test';
import { randomUUID } from 'node:crypto';

import type {
  Lv2Plugin,
  RemovalPreview,
  RigAudioAction,
  RigAudioState,
  RigControl,
} from '../src/api';
import { lv2Effect } from '../src/rigDraft';
import { buildRoute } from '../src/rigRoute';

const time = {
  symbol: 'time',
  name: 'Time',
  minimum: 20,
  maximum: 4000,
  integer: true,
  logarithmic: false,
};
const echo: Lv2Plugin = {
  uri: 'urn:oxidal:plugin:echo#stereo',
  name: 'Oxidal Echo (Stereo)',
  category: 'Delay',
  ports: [
    ...['in_l', 'in_r', 'out_l', 'out_r'].map((symbol, index) => ({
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
    {
      ...time,
      index: 4,
      default: 380,
      unit: 'ms',
      audio: false,
      control: true,
      input: true,
      output: false,
      latency: false,
      toggled: false,
    },
  ],
};
const echoTime = (node: string) => ({
  kind: 'lv2' as const,
  node,
  symbol: time.symbol,
});

test('mixed rig authoring: Focus pins an Echo and edits each parallel path independently', async ({
  page,
  request,
}) => {
  await exerciseParallelRig(page, request, 'controls');
});

test('mixed rig authoring: applying spillover reloads a working copy and preserves the original', async ({
  page,
  request,
}) => {
  await exerciseParallelRig(page, request, 'spillover');
});

test('mixed rig authoring: a buffer target stays with the copy and leaves the active stream alone', async ({
  page,
  request,
}) => {
  await exerciseParallelRig(page, request, 'performance');
});

test('mixed rig authoring: the hover bar switches and deletes a block, and Undo brings it back', async ({
  page,
  request,
}) => {
  await exerciseParallelRig(page, request, 'hover');
});

test('mixed rig authoring: Routing opens inside the block panel and keeps the moving block in view', async ({
  page,
  request,
}) => {
  await exerciseParallelRig(page, request, 'routing');
});

test('global transpose follows the device and leaves the playing preset clean', async ({
  page,
  request,
}) => {
  await exerciseParallelRig(page, request, 'transpose');
});

async function exerciseParallelRig(
  page: Page,
  request: APIRequestContext,
  scenario:
    | 'controls'
    | 'spillover'
    | 'performance'
    | 'hover'
    | 'routing'
    | 'transpose',
) {
  test.setTimeout(150000);
  page.setDefaultTimeout(20000);
  const name =
    scenario === 'controls'
      ? 'Parallel Echoes'
      : scenario === 'performance'
        ? 'Performance Echoes'
        : scenario === 'hover'
          ? 'Hover Echoes'
          : scenario === 'routing'
            ? 'Routed Echoes'
            : scenario === 'transpose'
              ? 'Transposed Echoes'
              : 'Spillover Echoes';
  const echoes = [
    {
      ...lv2Effect(echo),
      id: 'echo-a',
      name: 'Echo A',
      controls: { time: 375 },
    },
    {
      ...lv2Effect(echo),
      id: 'echo-b',
      name: 'Echo B',
      controls: { time: 625 },
    },
  ];
  const gains = [1, 0.65];
  const published = await request.post('/api/v1/presets/rigs', {
    data: buildRoute(
      randomUUID(),
      name,
      [
        {
          kind: 'split',
          split: 'split',
          merge: 'merge',
          gains,
          branches: echoes.map((effect) => [effect]),
        },
      ],
      'prof',
    ),
  });
  expect(published.ok(), await published.text()).toBe(true);
  const { revision } = (await published.json()) as { revision: string };

  let emptyRevision: string | undefined;
  try {
    const baseline: RigAudioState = await (
      await request.get('/api/v1/rig-audio')
    ).json();
    const stream = {
      endpoint: 'default',
      sample_rate: 48000,
      channels: 2,
      format: 's16' as const,
      period_frames: 128,
      periods: 3,
    };
    const controls: RigControl[] = [
      ...echoes.map(({ id, controls }) => ({
        target: echoTime(id),
        label: time.name,
        value: controls.time,
        minimum: time.minimum,
        maximum: time.maximum,
        integer: time.integer,
        logarithmic: time.logarithmic,
        toggle: false,
        display: `${controls.time} ms`,
      })),
      ...(scenario === 'hover'
        ? echoes.map(({ id }) => ({
            target: { kind: 'bypass' as const, node: id },
            label: 'Bypass',
            value: 0,
            minimum: 0,
            maximum: 1,
            integer: true,
            logarithmic: false,
            toggle: true,
            display: 'Off',
          }))
        : []),
      ...gains.flatMap((value, port) =>
        ['left', 'right'].map((side) => ({
          target: { kind: 'merge' as const, node: `merge-${side}`, port },
          label: 'Level',
          value,
          minimum: 0,
          maximum: 4,
          integer: false,
          logarithmic: false,
          toggle: false,
          display: `${Math.round(value * 100)}%`,
        })),
      ),
    ];
    const state: RigAudioState = {
      ...baseline,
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
        controls,
      },
    };
    const writes: RigAudioAction[] = [];
    await page.route('**/api/v1/plugins/lv2?*', (route) =>
      route.fulfill({ json: { sample_rate: 48000, plugins: [echo] } }),
    );
    // Only the live audio worker and LV2 scan are simulated. The browser reads
    // the published routing from the daemon's preset store.
    await page.route('**/api/v1/rig-audio', (route) => {
      if (route.request().method() === 'POST') {
        const { action } = route.request().postDataJSON() as {
          action: RigAudioAction;
        };
        writes.push(action);
        if (action.kind === 'stop') {
          state.device_owned = false;
          state.phase = 'stopped';
        }
        if (action.kind === 'start') {
          emptyRevision = action.settings.revision;
          state.configured!.revision = emptyRevision;
          state.device_owned = true;
          state.phase = 'running';
          state.control = {
            ...state.control!,
            session: randomUUID(),
            source_revision: emptyRevision,
            revision: 1,
            modified: false,
            // Moving a block keeps the path levels.
            controls: scenario === 'routing' ? state.control!.controls : [],
          };
        }
        if (action.kind === 'control') {
          const snapshot = state.control!;
          const { target, value, session, expected_revision } = action.command;
          expect(session).toBe(snapshot.session);
          expect(expected_revision).toBe(snapshot.revision);
          const control = snapshot.controls.find(
            (c) => JSON.stringify(c.target) === JSON.stringify(target),
          );
          expect(control).toBeDefined();
          control!.saved ??= control!.value;
          control!.value = value;
          control!.display = `${value} ms`;
          snapshot.revision += 1;
          snapshot.modified = snapshot.controls.some(
            (c) => c.saved != null && c.value !== c.saved,
          );
        }
      }
      return route.fulfill({ json: state });
    });
    await page.goto('/#rig');
    const focus = page.getByRole('region', { name: 'Focus rig' });
    const button = (name: string) =>
      focus.getByRole('button', { name, exact: true });
    const slider = (name: string) =>
      focus.getByRole('slider', { name, exact: true });
    const cards = focus.locator('[data-block] > button');
    const echoA = cards.filter({ hasText: 'Echo A' });
    const echoB = cards.filter({ hasText: 'Echo B' });
    await expect(page.getByTestId('active-preset')).toHaveText(name, {
      timeout: 45000,
    });
    await expect(echoA).toBeVisible();
    await expect(echoB).toBeVisible();

    if (scenario === 'transpose') {
      const endpoint = '/api/v1/transpose';
      const device = async () =>
        (await (await request.get(endpoint)).json()) as {
          revision: number;
          semitones: number;
          enabled: boolean;
        };
      const before = await device();
      const open = async () => {
        if (await button('Transpose Off').isVisible())
          await button('Transpose Off').click();
        else {
          await button('Tools').click();
          await page
            .getByRole('dialog')
            .getByRole('button', { name: 'Transpose', exact: true })
            .click();
        }
      };
      try {
        await open();
        const panel = page.getByRole('region', { name: 'Global transpose' });
        const click = (name: string) =>
          panel.getByRole('button', { name, exact: true }).click();
        await click('Transpose −1');
        await expect
          .poll(device)
          .toMatchObject({ enabled: true, semitones: -1 });
        await expect(panel.getByLabel('Transpose interval')).toHaveText('−1');
        const down = panel.getByRole('button', { name: 'Down one semitone' });
        await expect(down).toBeEnabled();
        await down.press('Enter');
        await expect
          .poll(device)
          .toMatchObject({ enabled: true, semitones: -2 });
        await click('Guitar transpose On');
        await expect
          .poll(device)
          .toMatchObject({ enabled: false, semitones: -2 });
        await page.reload();
        await expect(page.getByTestId('active-preset')).toHaveText(name, {
          timeout: 45000,
        });
        await expect(echoA).toBeVisible();
        await open();
        await expect(panel.getByLabel('Transpose interval')).toHaveText('−2');
        const other = await request.post(endpoint, {
          data: {
            revision: (await device()).revision,
            semitones: 2,
            enabled: true,
          },
        });
        expect(other.ok()).toBe(true);
        await expect(panel.getByLabel('Transpose interval')).toHaveText('+2');
        await page.route(endpoint, (route) => route.abort());
        await expect(
          page.getByText('Waiting for the device…', { exact: true }),
        ).toBeVisible();
        await page.unroute(endpoint);
        await expect(panel.getByLabel('Transpose interval')).toHaveText('+2');
        await click('Reset transpose');
        await expect
          .poll(device)
          .toMatchObject({ enabled: false, semitones: 0 });
        await page.getByRole('button', { name: 'Close tools' }).click();
        await expect(
          page.getByRole('status', { name: 'Unsaved preset changes' }),
        ).toHaveCount(0);
        expect(writes).toEqual([]);
      } finally {
        const restore = await request.post(endpoint, {
          data: { ...before, revision: (await device()).revision },
        });
        expect(restore.ok()).toBe(true);
      }
      return;
    }
    if (scenario === 'routing') {
      await echoA.click();
      await button('Routing').click();
      const routing = focus.getByRole('group', { name: 'Routing for Echo A' });
      const second = routing.getByRole('group', { name: 'Path 2 mix' });
      // The block stays in view while the open panel moves it.
      const panel = focus.getByRole('region', { name: /editor$/ });
      const hidden = async () => {
        const block = (await echoA.boundingBox())!;
        const at = (await panel.boundingBox())!;
        return block.x + block.width <= at.x
          ? 0
          : Math.max(0, Math.round(block.y + block.height - at.y));
      };
      await expect.poll(hidden).toBe(0);
      // Zoomed in, the lower path would sit behind the panel.
      if ((page.viewportSize()?.width ?? 0) >= 1240)
        for (let i = 0; i < 3; i++) await button('Zoom in').click();
      await page.screenshot({
        path: test.info().outputPath('routing.png'),
        scale: 'css',
      });
      await routing
        .getByRole('button', { name: 'Move Echo A to the path below' })
        .click();
      await expect(
        routing.getByRole('button', { name: 'Move Echo A to the path above' }),
      ).toBeEnabled({ timeout: 20000 });
      await expect(second).toHaveAttribute('aria-current', 'true');
      await expect.poll(hidden).toBe(0);
      await page.screenshot({
        path: test.info().outputPath('routing-moved.png'),
        scale: 'css',
      });
      // A level typed in the row reaches both sides of that path.
      await expect(second.getByText('-3.7 dB')).toBeVisible();
      await second.getByRole('button', { name: '-3.7 dB' }).click();
      await second.getByLabel('Value in dB').fill('-6');
      await page.keyboard.press('Enter');
      await expect(second.getByText('-6.0 dB')).toBeVisible();
      // The second side follows once the first has answered.
      await expect
        .poll(() =>
          writes.flatMap((w) =>
            w.kind === 'control' ? [w.command.target] : [],
          ),
        )
        .toEqual([
          { kind: 'merge', node: 'merge-left', port: 1 },
          { kind: 'merge', node: 'merge-right', port: 1 },
        ]);
      await routing.getByRole('button', { name: 'Done' }).click();
      await expect(routing).toHaveCount(0);
      return;
    }

    if (scenario === 'hover') {
      const bypass = button('Bypass Echo A');
      if ((page.viewportSize()?.width ?? 0) < 768) {
        // Too small for a finger: the block panel has both actions.
        await expect(bypass).toBeHidden();
        return;
      }
      await echoA.hover();
      await bypass.click();
      await expect(button('Turn on Echo A')).toBeVisible();
      expect(writes).toMatchObject([
        {
          kind: 'control',
          command: { target: { kind: 'bypass', node: 'echo-a' }, value: 1 },
        },
      ]);
      await button('Turn on Echo A').click();
      await expect(bypass).toBeVisible();
      await page.screenshot({
        path: test.info().outputPath('hover.png'),
        scale: 'css',
      });
      await echoB.hover();
      await button('Delete Echo B').click();
      await expect(echoB).toHaveCount(0);
      await expect(page.getByText('Removed Echo B')).toBeVisible();
      await page.getByText('Undo', { exact: true }).click();
      await expect(echoB).toBeVisible();
      return;
    }

    if (scenario === 'performance') {
      await button('Tools').click();
      const tools = page.getByRole('dialog', { name: 'Tools', exact: true });
      await tools
        .getByRole('searchbox', { name: 'Find a tool' })
        .fill('buffer');
      await tools.getByRole('button', { name: 'Rig preferences' }).click();
      const open = page
        .getByRole('dialog', { name: 'Rig preferences', exact: true })
        .getByRole('button', { name: 'Rig performance', exact: true });
      await open.click();
      const sheet = page.getByRole('dialog', {
        name: 'Rig performance',
        exact: true,
      });
      await expect(sheet.getByText(/128 frames ×/)).toBeVisible();
      await expect(sheet.getByRole('switch')).toHaveCount(0);
      const target = sheet.getByRole('combobox', { name: 'Target buffer' });
      const checks: unknown[] = [];
      await page.route('**/api/v1/calibration/performance', (route) => {
        const body = route.request().postDataJSON();
        checks.push(body);
        if (body.kind === 'bank')
          return route.fulfill({
            status: 409,
            json: { error: 'Prepare the bank first.' },
          });
        return route.fulfill({
          json: {
            candidate: 0,
            total: 1,
            processing: { enabled: false },
            rows: [
              {
                revision,
                scene: null,
                from: null,
                blocks: 1200,
                p95_us: 540,
                peak_us: 1120,
                late: 0,
                invalid: 0,
                peak_dbfs: -6,
                lufs: -23.5,
              },
            ],
          },
        });
      });
      await sheet
        .getByRole('button', { name: 'Optimise', exact: true })
        .click();
      const testRig = sheet.getByRole('button', { name: 'Test this rig' });
      await testRig.click();
      await expect(
        sheet.getByText(/Current settings passed offline/),
      ).toBeVisible();
      expect(checks[0]).toMatchObject({
        session: state.control!.session,
        revision: 1,
        source_revision: revision,
        target_frames: 128,
        kind: 'rig',
        candidate: 0,
        locks: { buffer: true },
      });
      await sheet.getByRole('button', { name: 'Test bank' }).click();
      await expect(
        sheet.getByText('The test stopped. Nothing changed.'),
      ).toBeVisible();
      expect(checks).toHaveLength(2);
      expect(writes).toHaveLength(0);
      await target.click();
      await page
        .getByRole('option', { name: '64 frames', exact: true })
        .click();
      await expect(testRig).toBeDisabled();
      await sheet.getByRole('button', { name: 'Cancel' }).click();
      await open.click();
      await expect(target).toHaveText('Session');
      await target.click();
      await page
        .getByRole('option', { name: '64 frames', exact: true })
        .click();
      const saved = page.waitForResponse(
        (r) =>
          r.url().endsWith('/api/v1/presets/rigs') &&
          r.request().method() === 'POST',
      );
      await sheet.getByRole('button', { name: 'Apply to rig' }).click();
      const response = await saved;
      expect(response.ok()).toBeTruthy();
      const copy = await response.json();
      expect(copy.manifest.extensions['urn:oxidal:processing:1']).toEqual({
        enabled: false,
        target_frames: 64,
      });
      expect(
        (await (await request.get('/api/v1/presets/rigs/' + revision)).json())
          .manifest.extensions['urn:oxidal:processing:1'],
      ).toBeUndefined();
      await expect.poll(() => emptyRevision).toEqual(copy.revision);
      const start = writes.find((action) => action.kind === 'start');
      expect(start?.settings.stream.input.period_frames).toBe(128);
      return;
    }
    if (scenario === 'spillover') {
      await button('Tools').click();
      const tools = page.getByRole('dialog', { name: 'Tools', exact: true });
      await tools
        .getByRole('searchbox', { name: 'Find a tool' })
        .fill('spillover');
      await tools.getByRole('button', { name: 'Rig preferences' }).click();
      const spill = page
        .getByRole('dialog', { name: 'Rig preferences', exact: true })
        .getByRole('group', { name: 'Rig spillover' });
      await spill.getByRole('button', { name: 'Preserve' }).click();
      await expect(
        spill.getByRole('button', { name: 'Apply and reload' }),
      ).toBeVisible();
      await spill.getByRole('button', { name: 'Cancel' }).click();
      await expect(spill.getByRole('button', { name: 'Cut' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await spill.getByRole('button', { name: 'Preserve' }).click();
      const saved = page.waitForResponse(
        (r) =>
          r.url().endsWith('/api/v1/presets/rigs') &&
          r.request().method() === 'POST',
      );
      await spill.getByRole('button', { name: 'Apply and reload' }).click();
      const response = await saved;
      expect(response.ok(), await response.text()).toBeTruthy();
      const copy = await response.json();
      expect(copy.revision).not.toEqual(revision);
      expect(copy.manifest.oxidal.recall.tails).toBe('preserve');
      expect(
        (await (await request.get('/api/v1/presets/rigs/' + revision)).json())
          .manifest.oxidal.recall.tails,
      ).toBe('cut');
      // The start request arrives before the editor confirms the new rig.
      // Wait for the reload before previewing deletion of the test presets.
      await expect.poll(() => emptyRevision).toEqual(copy.revision);
      const preserve = spill.getByRole('button', { name: 'Preserve' });
      await expect(preserve).toBeEnabled();
      await expect(preserve).toHaveAttribute('aria-pressed', 'true');
      await expect(
        spill.getByRole('button', { name: 'Apply and reload' }),
      ).toHaveCount(0);
      return;
    }
    if ((page.viewportSize()?.width ?? 0) >= 768) {
      const wasTree = await button('Map').isVisible();
      if (wasTree) await button('Map').click();
      await button('Fit rig').click();
      const junction = button('Split junction');
      for (const name of [
        'Split junction',
        'Merge junction',
        'IN · Input levels',
        'OUT · Output levels',
      ]) {
        await expect(button(name)).toHaveCSS('border-top-width', '1px');
      }
      const wires = () =>
        focus
          .locator('path[data-edge-from]')
          .evaluateAll((paths) =>
            paths.map((path) => [
              path.getAttribute('data-edge-from'),
              path.getAttribute('data-edge-to'),
              path.getAttribute('d'),
            ]),
          );
      // Fit rig glides the map into place. Wait until the junction rests.
      let last = '';
      await expect
        .poll(async () => {
          const now = JSON.stringify(await junction.boundingBox());
          const rests = now === last;
          last = now;
          return rests;
        })
        .toBe(true);
      const before = await wires();
      const box = (await junction.boundingBox())!;
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 28, y + 31, { steps: 8 });
      await page.mouse.up();
      await expect
        .poll(async () => Math.round((await junction.boundingBox())!.y - box.y))
        .toBe(31);
      const after = await wires();
      expect(after).not.toEqual(before);
      expect(after.map((wire) => wire.slice(0, 2))).toEqual(
        before.map((wire) => wire.slice(0, 2)),
      );
      expect(writes).toEqual([]);
      const canvas = focus.locator('[data-slot="chain-canvas"]');
      const bounds = (await canvas.boundingBox())!;
      const blank = await canvas.evaluate((surface) => {
        const rect = surface.getBoundingClientRect();
        for (const [x, y] of [
          [0.5, 0.32],
          [0.25, 0.47],
          [0.75, 0.5],
          [0.25, 0.65],
        ] as const) {
          const hit = document.elementFromPoint(
            rect.x + x * rect.width,
            rect.y + y * rect.height,
          );
          if (hit && surface.contains(hit) && !hit.closest('button')) {
            return {
              x: Math.round(x * rect.width),
              y: Math.round(y * rect.height),
            };
          }
        }
        throw new Error('No blank canvas is reachable');
      });
      await canvas.click({ button: 'right', position: blank });
      const shortcuts = page.getByRole('dialog', { name: 'Canvas shortcuts' });
      await expect(
        shortcuts.getByRole('button', { name: 'New empty preset' }),
      ).toBeVisible();
      await expect(
        shortcuts.getByRole('button', { name: 'Tidy layout' }),
      ).toBeVisible();
      const files = await page.evaluateHandle(() => {
        const transfer = new DataTransfer();
        transfer.items.add(new File(['fixture'], 'Drop check.t3kpreset'));
        return transfer;
      });
      await shortcuts.dispatchEvent('dragenter', { dataTransfer: files });
      await expect(shortcuts).toHaveCount(0);
      const beforePan = (await junction.boundingBox())!;
      await page.mouse.move(bounds.x + blank.x, bounds.y + blank.y);
      await page.mouse.down();
      await page.mouse.move(bounds.x + blank.x + 25, bounds.y + blank.y + 25, {
        steps: 8,
      });
      await page.mouse.up();
      await expect(shortcuts).toHaveCount(0);
      await expect
        .poll(async () =>
          Math.round((await junction.boundingBox())!.y - beforePan.y),
        )
        .toBe(25);
      if (wasTree) await button('Tree').click();
    }

    await button('Rig options').click();
    await page
      .getByRole('button', { name: 'Split 1 · 2 paths: path levels' })
      .click();
    const split = page.getByRole('dialog', { name: 'Split · 2 paths' });
    await expect(
      split.getByRole('slider', { name: 'Path 1 level' }),
    ).toHaveAttribute('aria-valuetext', '0.0 dB');
    await expect(
      split.getByRole('slider', { name: 'Path 2 level' }),
    ).toHaveAttribute('aria-valuetext', '-3.7 dB');
    await split.getByRole('button', { name: 'Close dialog' }).click();

    if (
      await page.getByRole('button', { name: 'Use Classic layout' }).isVisible()
    )
      await page.keyboard.press('Escape');
    const menu = page.getByRole('button', { name: 'Menu', exact: true });
    await menu.click();
    const popup = page.getByRole('menu');
    await expect(
      popup.getByRole('menuitem', { name: 'Settings', exact: true }),
    ).toBeVisible();
    await expect(
      popup.getByRole('menuitemcheckbox', { name: 'Player', exact: true }),
    ).toBeVisible();
    const columns = await popup
      .locator('[role^=menuitem] > svg')
      .evaluateAll((icons) =>
        icons.map((icon) => Math.round(icon.getBoundingClientRect().left)),
      );
    expect(new Set(columns).size).toBe(1);
    await page.keyboard.press('Escape');
    const cardWidth = (selector: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((card) => getComputedStyle(card).width);
    const mapWidth = await cardWidth('.focus-rig [data-block] > button');
    await button('Tree').click();
    await expect
      .poll(() => cardWidth('.focus-rig [data-slot="chain-block"]'))
      .toBe(mapWidth);
    await button('Fit rig').click();
    for (const name of ['IN · Input levels', 'OUT · Output levels']) {
      const port = button(name);
      await expect(port).toBeVisible();
      // A fully rendered endpoint can still sit behind a floating toolbar.
      await port.click({ trial: true });
    }
    await button('Map').click();
    await button('Fit rig').click();
    for (const side of ['Input', 'Output']) {
      const port = button(
        side === 'Input' ? 'IN · Input levels' : 'OUT · Output levels',
      );
      await expect(port).toHaveText(side === 'Input' ? 'IN' : 'OUT');
      await expect
        .poll(async () => (await port.boundingBox())?.width ?? 0)
        .toBeGreaterThan(30);
      await port.click();
      const editor = focus.getByRole('region', { name: side + ' editor' });
      await expect(editor.getByText(/Peak · dBFS/)).toBeVisible();
      await expect(editor.getByRole('meter')).toHaveCount(2);
      await button('Close controls').click();
    }
    expect(writes).toEqual([]);
    await button('Tidy').click();
    await echoA.click();
    if ((page.viewportSize()?.width ?? 0) >= 768) {
      await expect(echoA.locator('..').locator('[data-reorder]')).toBeVisible();
    }
    await button('Pin Echo A').click();
    await button('Tools').click();
    const tools = page.getByRole('dialog', { name: 'Tools', exact: true });
    await tools.getByRole('button', { name: 'Rig preferences' }).click();
    const preferences = page.getByRole('dialog', {
      name: 'Rig preferences',
      exact: true,
    });
    await preferences.getByLabel('Side labels').selectOption('XL');
    await preferences
      .getByRole('button', { name: 'Auto-discard', exact: true })
      .click();
    await expect(
      preferences.getByRole('button', { name: 'Auto-discard', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    await preferences.getByRole('button', { name: 'Ask', exact: true }).click();
    await preferences.getByLabel('Side labels').selectOption('Default');
    await preferences
      .getByRole('button', { name: 'Tools', exact: true })
      .click();
    await tools.getByRole('searchbox', { name: 'Find a tool' }).fill('LV2');
    await tools.getByRole('button', { name: 'Installed effects' }).click();
    const effects = page.getByRole('dialog', { name: 'Installed effects' });
    await expect(effects.getByText(/^Echo$/).first()).toBeVisible({
      timeout: 20000,
    });
    await effects.getByRole('button', { name: 'Tools', exact: true }).click();
    await expect(tools.getByRole('searchbox')).toHaveValue('LV2');
    await page.keyboard.press('Escape');
    await expect(button('Unpin Echo A')).toBeVisible();
    await button('Tools').click();
    await tools.getByRole('button', { name: 'Soundcheck' }).click();
    await expect(
      page.getByRole('region', { name: 'Levels', exact: true }),
    ).toBeVisible({ timeout: 20000 });
    await page.getByRole('button', { name: 'Close tools' }).click();
    await expect(page).toHaveURL(/#rig$/);
    await expect(button('Unpin Echo A')).toBeVisible();
    await echoB.click();
    await expect(echoB).toHaveAttribute('aria-pressed', 'true');
    const a = slider('Echo A Time');
    const b = slider('Echo B Time');
    const grouped = (page.viewportSize()?.width ?? 0) < 900;
    if (grouped) {
      await button('Pin Echo B').click();
      await button('Show pinned Echo A').click();
    } else {
      await expect(b).toHaveAttribute('aria-valuenow', '625');
    }
    await expect(a).toHaveAttribute('aria-valuenow', '375');
    if (!grouped) {
      await button('Pin Echo B').click();
      const left = focus.getByRole('region', { name: 'Pinned Echo A' });
      const right = focus.getByRole('region', { name: 'Pinned Echo B' });
      const assertOrder = async () => {
        const first = await left.boundingBox();
        const second = await right.boundingBox();
        expect(first!.x + first!.width).toBeLessThan(second!.x);
      };
      await assertOrder();
      await echoA.click();
      await expect(echoA).toHaveAttribute('aria-pressed', 'true');
      await assertOrder();
      await button('Fold controls').click();
      await expect(a).toBeHidden();
      await button('Show pinned Echo A').click();
      await expect(a).toBeVisible();
      await button('Dock controls right for Echo B').click();
      await assertOrder();
      await button('Dock controls below for Echo B').click();
      await assertOrder();
    }
    expect(writes).toEqual([]);
    await page.screenshot({
      path: test.info().outputPath('parallel.png'),
      scale: 'css',
    });

    const unsavedPreset = page.getByRole('status', {
      name: 'Unsaved preset changes',
    });
    await expect(unsavedPreset).toHaveCount(0);
    await expect(a).toBeEnabled();
    await a.press('ArrowRight');
    await expect
      .poll(() => writes)
      .toMatchObject([
        {
          kind: 'control',
          command: { target: echoTime('echo-a'), value: 376 },
        },
      ]);
    await expect(a).toHaveAttribute('aria-valuenow', '376');
    await expect(unsavedPreset).toBeVisible();
    if (grouped) await button('Show pinned Echo B').click();
    await expect(b).toHaveAttribute('aria-valuenow', '625');
    await expect(b).toBeEnabled();
    await b.press('ArrowLeft');
    await expect
      .poll(() => writes)
      .toMatchObject([
        {
          kind: 'control',
          command: { target: echoTime('echo-a'), value: 376 },
        },
        {
          kind: 'control',
          command: { target: echoTime('echo-b'), value: 624 },
        },
      ]);
    await expect(b).toHaveAttribute('aria-valuenow', '624');
    if (grouped) await button('Show pinned Echo A').click();
    await expect(a).toHaveAttribute('aria-valuenow', '376');
    await button('Unpin Echo A').click();
    await expect(button('Unpin Echo A')).toHaveCount(0);
    expect(writes).toHaveLength(2);

    const fit = button('Fit rig');
    await fit.click();
    const fittedScale = (await fit.getAttribute('title'))!;
    const zoomIn = button('Zoom in');
    if (await zoomIn.isVisible()) await zoomIn.click();
    else await focus.locator('[data-slot="chain-canvas"]').press('+');
    await expect(fit).not.toHaveAttribute('title', fittedScale);
    const chosenScale = (await fit.getAttribute('title'))!;
    await echoA.click();
    await expect(echoA).toHaveAttribute('aria-pressed', 'true');
    await expect(fit).toHaveAttribute('title', chosenScale);
    await echoB.click();
    await expect(echoB).toHaveAttribute('aria-pressed', 'true');
    await expect(fit).toHaveAttribute('title', chosenScale);
    await button('Tidy').click();
    await expect(fit).toHaveAttribute('title', chosenScale);
    await button('Tree').click();
    await expect(button('Map')).toBeVisible();
    await expect(focus.locator('[data-slot="chain-canvas"]')).toHaveCount(0);
    await expect(fit).toHaveAttribute('title', chosenScale);
    await button('Map').click();
    await expect(focus.locator('[data-slot="chain-canvas"]')).toBeVisible();
    await expect(fit).toHaveAttribute('title', chosenScale);
    await fit.click();
    await expect(fit).not.toHaveAttribute('title', chosenScale);

    // In Focus the title opens the Library; a new empty preset comes from
    // the canvas's right-click menu, with the same unsaved-edits question.
    const canvasEl = focus.locator('[data-slot="chain-canvas"]');
    const openCanvasMenu = async () => {
      const point = await canvasEl.evaluate((canvas) => {
        const box = canvas.getBoundingClientRect();
        for (
          let y = Math.max(0, box.top) + 12;
          y < Math.min(innerHeight, box.bottom);
          y += 16
        ) {
          for (
            let x = Math.max(0, box.left) + 12;
            x < Math.min(innerWidth, box.right);
            x += 16
          ) {
            const target = document.elementFromPoint(x, y);
            if (
              target &&
              canvas.contains(target) &&
              !target.closest('button, a, input, select, textarea')
            )
              return { x, y };
          }
        }
        throw new Error('No exposed canvas area for the shortcuts menu');
      });
      await page.mouse.click(point.x, point.y, { button: 'right' });
      return page.getByRole('button', {
        name: 'New empty preset',
        exact: true,
      });
    };
    let newEmpty = await openCanvasMenu();
    await newEmpty.click();
    const confirm = page.getByRole('dialog', {
      name: 'Discard edits and play an empty preset?',
    });
    await expect(confirm).toBeVisible();
    expect(writes).toHaveLength(2);
    await confirm.getByRole('button', { name: 'Back' }).click();
    await page.keyboard.press('Escape');
    newEmpty = await openCanvasMenu();
    await newEmpty.click();
    await confirm.getByRole('button', { name: 'Discard and play' }).click();
    const dropCanvas = focus.locator('[data-slot="chain-canvas"]');
    await expect(page.getByTestId('active-preset')).toHaveText('Empty preset', {
      timeout: 20000,
    });
    await expect(
      focus.getByText('Import .t3kpreset', { exact: true }),
    ).toBeVisible();
    const files = await page.evaluateHandle(() => {
      const transfer = new DataTransfer();
      transfer.items.add(new File(['fixture'], 'Drop check.t3kpreset'));
      return transfer;
    });
    await dropCanvas.dispatchEvent('dragover', { dataTransfer: files });
    await expect(
      focus.getByText('Drop one preset or several in parallel'),
    ).toBeVisible();
    await dropCanvas.dispatchEvent('drop', { dataTransfer: files });
    const importer = page.getByRole('dialog', {
      name: 'Import TONE3000 preset',
    });
    await expect(importer.getByText(/Drop check.t3kpreset/)).toBeVisible();
    await expect(
      page.getByRole('dialog', { name: 'Canvas shortcuts' }),
    ).toHaveCount(0);
    await importer.getByRole('button', { name: 'Cancel' }).click();
    expect(writes.map(({ kind }) => kind)).toEqual([
      'control',
      'control',
      'stop',
      'start',
    ]);
  } finally {
    const path = '/api/v1/presets/removal';
    for (const id of [revision, emptyRevision]) {
      if (!id) continue;
      const review = async () => {
        const response = await request.get(`${path}?kind=rig&id=${id}`);
        expect(response.ok(), await response.text()).toBe(true);
        const preview: RemovalPreview = await response.json();
        expect(preview.entry).toMatchObject({ kind: 'rig', id });
        expect(preview.blocked).toBeFalsy();
        return preview;
      };
      const remove = (token: string) =>
        request.post(path, {
          data: {
            entry_kind: 'rig',
            id,
            expected_preview: token,
            delete_models: false,
          },
        });
      const { token, ...impact } = await review();
      let deleted = await remove(token);
      // A catalog write can invalidate the token even if this fixture is
      // unchanged. Review once and fail if any part of the impact changed.
      if (deleted.status() === 409) {
        expect(await deleted.json()).toMatchObject({
          code: 'conflict',
          error: 'Deletion preview changed; review it again',
        });
        const { token: fresh, ...updated } = await review();
        expect(updated).toEqual(impact);
        deleted = await remove(fresh);
      }
      expect(deleted.ok(), await deleted.text()).toBe(true);
    }
  }
}
