// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useState } from 'react';

import { nativeDefaults } from '../../api';

/**
 * The interface level from Settings, from 0 to 1 as the engine keeps it.
 * Undefined until read, when the player never entered one, or on a failure:
 * the panel then says that the level is assumed.
 */
export function useInterfaceLevel(): number | undefined {
  const [level, setLevel] = useState<number>();
  useEffect(() => {
    let live = true;
    nativeDefaults()
      .then((read) => {
        if (live) setLevel(read.settings.parameters.inputCalibrationLevel);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return level;
}
