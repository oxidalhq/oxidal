// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { storybookTest } from '@storybook/addon-vitest/vitest-plugin';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { playwright } from '@vitest/browser-playwright';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

import webPackage from '../web/package.json' with { type: 'json' };

const storybook = fileURLToPath(new URL('./.storybook', import.meta.url));

/**
 * Every story in `packages/ui` rendered in real Chromium; its play function
 * (if any) runs as an interaction test and axe checks it (a11y: 'error').
 */
export default defineConfig({
  define: {
    __OXIDAL_VERSION__: JSON.stringify(webPackage.version),
    __OXIDAL_RELEASE__: JSON.stringify(''),
    __OXIDAL_COMMIT__: JSON.stringify(''),
  },
  plugins: [react(), tailwindcss()],
  optimizeDeps: {
    // Found late, these reload the page under the first tests of a clean checkout.
    include: ['merge-props', 'slider', 'toggle', 'use-render'].map(
      (part) => '@oxidal/design-system > @base-ui/react/' + part,
    ),
  },
  test: {
    projects: [
      {
        extends: true,
        plugins: [storybookTest({ configDir: storybook })],
        test: {
          name: 'storybook',
          // Long flows (save a version, learn MIDI) need room when the machine is busy.
          testTimeout: 30000,
          browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            // Every story twice: a laptop, and the narrowest screen the owner
            // plays from (Galaxy Z Fold 4 cover screen, 344 × 882 CSS px).
            instances: [
              {
                browser: 'chromium',
                name: 'laptop',
                viewport: { width: 1280, height: 800 },
              },
              {
                browser: 'chromium',
                name: 'fold-cover',
                viewport: { width: 344, height: 882 },
              },
            ],
          },
          setupFiles: ['./.storybook/vitest.setup.ts'],
        },
      },
    ],
  },
});
