// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

// A release build has its version here. `main` keeps an older one.
const { version } = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
) as { version: string };

export default defineConfig({
  define: {
    __OXIDAL_VERSION__: JSON.stringify(version),
    // The newest release a build from `main` contains. Empty when unknown.
    __OXIDAL_RELEASE__: JSON.stringify(process.env.OXIDAL_RELEASE ?? ''),
    // Packaged builds name their source commit; development builds have none.
    __OXIDAL_COMMIT__: JSON.stringify(process.env.OXIDAL_BUILD_COMMIT ?? ''),
  },
  plugins: [react(), tailwindcss()],
  server: {
    strictPort: true,
    port: 5173,
    proxy: {
      '/api': {
        target: process.env.OXIDAL_DEV_API_ORIGIN ?? 'http://127.0.0.1:3210',
        changeOrigin: true,
      },
    },
  },
  test: {
    environment: 'jsdom',
    // Bound concurrent DOM suites so busy development hosts retain timely input.
    maxWorkers: 4,
    // Long interaction tests share those workers; allow for a busy host.
    testTimeout: 15000,
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./src/test-setup.ts'],
  },
});
