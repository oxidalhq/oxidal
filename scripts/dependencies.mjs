// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { delimiter, join } from 'node:path';

import { root, run, rustEnv } from './process.mjs';

const env = rustEnv();
env.PATH = `${join(root, '.tools/bin')}${delimiter}${env.PATH}`;
run('cargo-deny', ['--manifest-path', 'Cargo.toml', 'check'], { env });
run('cargo-machete', ['.'], { env });
run('pnpm', ['audit', '--audit-level', 'high']);
