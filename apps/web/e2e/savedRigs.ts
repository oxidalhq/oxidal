// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { APIRequestContext } from '@playwright/test';

import type { RigPage } from '../src/api';

/** Every saved preset, not only the first page: the test service keeps earlier tests' presets. */
export async function savedRigs(request: APIRequestContext) {
  const presets: RigPage['presets'] = [];
  let after: string | null | undefined;
  do {
    const page: RigPage = await (
      await request.get(
        '/api/v1/presets/rigs' +
          (after ? '?after=' + encodeURIComponent(after) : ''),
      )
    ).json();
    presets.push(...page.presets);
    after = page.next;
  } while (after);
  return presets;
}
