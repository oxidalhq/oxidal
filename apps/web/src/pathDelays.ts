// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { RigDocument } from './api';

const KEY = 'urn:oxidal:path-delays:1';

/**
 * A preset that holds a path back declares it, so that a device without path
 * delays refuses the preset instead of playing it wrong. A preset that holds
 * nothing back stays as it was before path delays existed.
 * @see docs/interface.md
 */
export function sealPathDelays(manifest: RigDocument['manifest']) {
  let held = false;
  for (const node of manifest.oxidal?.graph.nodes ?? []) {
    if (!node.inputDelays) continue;
    if (node.inputDelays.some((d) => d > 0)) held = true;
    else delete node.inputDelays;
  }
  const declared = manifest.requiredExtensions.includes(KEY);
  if (held) {
    if (!declared) manifest.requiredExtensions.push(KEY);
    manifest.extensions[KEY] = {};
  } else if (declared) {
    manifest.requiredExtensions = manifest.requiredExtensions.filter(
      (key) => key !== KEY,
    );
    delete manifest.extensions[KEY];
  }
}
