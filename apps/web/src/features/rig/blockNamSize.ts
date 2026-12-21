// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { LiveControl } from '../../generated/contract';

export function blockNamSize(
  settings: readonly LiveControl[] | undefined,
  block: string | undefined,
) {
  if (!block) return undefined;
  return settings?.find(
    (setting) => setting.target === `block:${block}:slimSize`,
  );
}
