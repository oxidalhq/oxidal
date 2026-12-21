// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

import type { AccountState } from '../src/api';
import {
  goTo,
  selectSettingsSection,
  setDisplayMode,
  useClassicNavigation,
} from './display';

test('TONE3000 account rejects secret keys before any sign-in request', async ({
  page,
}) => {
  await useClassicNavigation(page);
  await page.goto('/#rig');
  await goTo(page, 'Settings');
  await selectSettingsSection(page, 'Accounts');
  const panel = page.getByRole('region', { name: 'TONE3000 account' });
  await expect(panel.getByRole('status')).toHaveText('Not connected');
  await panel
    .getByLabel('Publishable API key')
    .fill('t3k_cs_not-a-real-secret');
  await expect(
    panel.getByRole('button', { name: 'Sign in to TONE3000' }),
  ).toBeDisabled();
  await expect(panel.getByRole('alert')).toContainText(
    'Use the publishable key',
  );
});

// UI contract fixture. The actual device grant, persistence and refresh are tested
// against a local HTTP provider in Rust; these screenshots are not real sign-in evidence.
test('TONE3000 account offers code sign-in and preserves it through rotation', async ({
  page,
}, info) => {
  await useClassicNavigation(page);
  let state: AccountState = {
    session: 'ui-fixture',
    revision: 0,
    phase: 'disconnected',
    client_id: null,
    user_code: null,
    verification_uri: null,
    expires_at: null,
    error: null,
  };
  let authorized = false;
  await page.route('**/api/v1/tone3000/profile', (route) =>
    route.fulfill({ json: { username: 'fixture.player' } }),
  );
  await page.route('**/api/v1/account/tone3000', async (route) => {
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON() as {
        action: { kind: string; client_id?: string };
      };
      if (body.action.kind === 'connect') {
        state = {
          ...state,
          revision: state.revision + 1,
          phase: 'waiting',
          client_id: body.action.client_id ?? null,
          user_code: 'ABCD-EFGH',
          verification_uri: 'https://www.tone3000.com/activate',
          expires_at: Math.floor(Date.now() / 1000) + 600,
        };
      } else {
        state = {
          ...state,
          revision: state.revision + 1,
          phase: 'disconnected',
          user_code: null,
          verification_uri: null,
          expires_at: null,
        };
        authorized = false;
      }
    } else if (authorized && state.phase === 'waiting') {
      state = {
        ...state,
        revision: state.revision + 1,
        phase: 'connected',
        user_code: null,
        verification_uri: null,
        expires_at: null,
      };
    }
    await route.fulfill({ json: state });
  });
  await page.goto('/#rig');
  if (info.project.name === 'boox-air3c') await setDisplayMode(page, 'epaper');
  await goTo(page, 'Settings');
  await selectSettingsSection(page, 'Accounts');
  const panel = page.getByRole('region', { name: 'TONE3000 account' });
  await panel.getByLabel('Publishable API key').fill('fixture-publishable');
  await panel.getByRole('button', { name: 'Sign in to TONE3000' }).click();
  await expect(panel.getByLabel('Sign-in code')).toHaveText('ABCD-EFGH');
  await expect(
    panel.getByRole('link', { name: 'Open TONE3000 sign-in' }),
  ).toHaveAttribute('href', 'https://www.tone3000.com/activate');
  const original = page.viewportSize()!;
  for (const [orientation, viewport] of [
    ['portrait', original],
    ['landscape', { width: original.height, height: original.width }],
  ] as const) {
    await page.setViewportSize(viewport);
    await panel.scrollIntoViewIfNeeded();
    await expect(panel.getByLabel('Sign-in code')).toBeVisible();
    for (const button of await panel.locator('button,a').all()) {
      const box = await button.boundingBox();
      if (box) {
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1);
        expect(box.height).toBeGreaterThanOrEqual(40);
      }
    }
    const accessibility = await new AxeBuilder({ page })
      .include('section[aria-labelledby="tone3000-account-heading"]')
      .withRules(['color-contrast'])
      .analyze();
    expect(accessibility.violations).toEqual([]);
    await panel.screenshot({
      path: info.outputPath(`account-${orientation}.png`),
    });
  }
  await panel.getByRole('button', { name: 'Cancel sign-in' }).click();
  await expect(panel.getByRole('status')).toHaveText('Not connected');
  await panel.getByRole('button', { name: 'Sign in to TONE3000' }).click();
  await expect(panel.getByLabel('Sign-in code')).toBeVisible();
  authorized = true;
  await expect(panel.getByRole('status')).toHaveText('Account connected');
  await expect(panel.getByLabel('Sign-in code')).toHaveCount(0);
  await expect(
    panel.getByRole('link', { name: 'Profile & Tones' }),
  ).toHaveAttribute('href', 'https://www.tone3000.com/fixture.player');
  await panel.getByRole('button', { name: 'Sign out' }).click();
  await expect(panel.getByRole('status')).toHaveText('Not connected');
});
