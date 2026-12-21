// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useState } from 'react';

/**
 * The rig canvas's display hook, beside RouteTree.
 * @see docs/interface.md
 */
/** Whether the display is E-paper, following the Settings choice live. */
export function useEpaper() {
  const read = () =>
    typeof document !== 'undefined' &&
    document.documentElement.dataset.display === 'epaper';
  const [epaper, setEpaper] = useState(read);
  useEffect(() => {
    const observer = new MutationObserver(() => setEpaper(read()));
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-display'],
    });
    return () => observer.disconnect();
  }, []);
  return epaper;
}
