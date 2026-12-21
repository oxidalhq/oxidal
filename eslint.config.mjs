// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import js from '@eslint/js';
import globals from 'globals';

import importOrder from './eslint.imports.mjs';
export default [
  js.configs.recommended,
  importOrder,
  {
    files: ['scripts/**/*.mjs', 'eslint.config.mjs', 'eslint.imports.mjs'],
    languageOptions: { globals: globals.node },
  },
];
