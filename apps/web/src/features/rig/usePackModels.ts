// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useState } from 'react';

import { localModels, tone3000Models } from '../../api';

/** A TONE3000 tone's models and which of them are files on this device. */
export type Pack = {
  models: { id: number; name: string; detail?: string }[];
  /** Names of this tone's files on the device; they match TONE3000's names. */
  local: Set<string>;
};

const MAX_PAGES = 5;

/**
 * Reads every model of the tone a capture block plays, for the block
 * editor's model list. `null` while reading or when there is no tone;
 * 'failed' when TONE3000 cannot be reached, so the list falls back to the
 * models the block already holds.
 * @see docs/interface.md
 */
export function usePackModels(
  tone: number | null | undefined,
  format: 'nam' | 'ir',
): Pack | 'failed' | null {
  const [pack, setPack] = useState<{
    key: string;
    value: Pack | 'failed';
  } | null>(null);
  const key = tone != null ? `${tone}:${format}` : '';
  useEffect(() => {
    if (tone == null) return;
    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      try {
        const models: Pack['models'] = [];
        for (let page = 1; page <= MAX_PAGES; page++) {
          const next = await tone3000Models(tone, page, signal, format);
          models.push(
            ...next.data.map((m) => ({
              id: m.id,
              name: m.name,
              detail:
                [
                  m.architecture_version != null &&
                    'A' + m.architecture_version,
                  m.size && m.size[0]!.toUpperCase() + m.size.slice(1),
                ]
                  .filter(Boolean)
                  .join(' · ') || undefined,
            })),
          );
          if (page >= (next.total_pages ?? 1)) break;
        }
        const files = await localModels(null, signal, true);
        const local = new Set(
          files.data.filter((f) => f.tone_id === tone).map((f) => f.name),
        );
        if (!signal.aborted)
          setPack({ key: `${tone}:${format}`, value: { models, local } });
      } catch {
        if (!signal.aborted)
          setPack({ key: `${tone}:${format}`, value: 'failed' });
      }
    })();
    return () => controller.abort();
  }, [tone, format]);
  return pack && pack.key === key ? pack.value : null;
}
