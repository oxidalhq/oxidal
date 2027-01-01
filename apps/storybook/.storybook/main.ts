// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { StorybookConfig } from '@storybook/react-vite';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import remarkGfm from 'remark-gfm';

// Your own photos can replace the drawn sample pictures while you work. Git
// ignores the folder, and a built Storybook or a test never reads it.
const pictures = fileURLToPath(new URL('../private-pictures', import.meta.url));
const ownPictures = process.argv.includes('dev') && existsSync(pictures);

const config: StorybookConfig = {
  stories: [
    '../guide/*.mdx',
    '../baseline/*.stories.@(ts|tsx)',
    '../../../packages/ui/src/**/*.stories.@(ts|tsx)',
  ],
  addons: [
    {
      // Tables in the guide pages need GitHub-flavoured Markdown.
      name: '@storybook/addon-docs',
      options: {
        mdxPluginOptions: { mdxCompileOptions: { remarkPlugins: [remarkGfm] } },
      },
    },
    '@storybook/addon-a11y',
    '@storybook/addon-vitest',
  ],
  framework: { name: '@storybook/react-vite', options: {} },
  staticDirs: [
    ...(ownPictures ? [pictures] : []),
    '../../../packages/ui/public',
    { from: '../../../apps/web/public/brand/effects', to: '/brand/effects' },
  ],
  core: { disableTelemetry: true },
};

export default config;
