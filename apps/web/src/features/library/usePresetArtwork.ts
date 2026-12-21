// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useState } from 'react';

import { artworkPath, type AssetArtwork } from '../../api';
import { gearLabel } from '../../lib/gearLabel';
import { queueArtwork, readArtwork } from './artworkQueue';

export type ArtworkPreset = { id: string; owned: boolean };

export const artworkPresetKey = ({ id, owned }: ArtworkPreset) =>
  `${owned ? 'owned' : 'original'}:${id}`;

/** Preset files provide gear and source names without asking TONE3000. */
export function usePresetArtwork(presets: ArtworkPreset[], enabled: boolean) {
  const [artwork, setArtwork] = useState<Record<string, AssetArtwork[]>>({});
  useEffect(() => {
    if (!enabled || !presets.length) return;
    const controller = new AbortController();
    const { signal } = controller;
    const put = (preset: ArtworkPreset, items: AssetArtwork[]) => {
      if (!signal.aborted)
        setArtwork((old) => ({ ...old, [artworkPresetKey(preset)]: items }));
    };
    // Read the source details for all rows before fetching any missing images.
    // The shared queue bounds concurrent file reads and serializes downloads.
    void Promise.allSettled(
      presets.map(async (preset) => {
        const items = await readArtwork(preset.id, preset.owned, signal);
        put(preset, items);
        return { preset, items };
      }),
    ).then(async (results) => {
      for (const result of results) {
        if (signal.aborted) return;
        if (result.status !== 'fulfilled') continue;
        const { preset, items } = result.value;
        const missing = new Set(
          items.flatMap(({ cached, key }) => (!cached && key ? [key] : [])),
        );
        let downloaded = false;
        for (const key of missing) {
          if (signal.aborted) return;
          try {
            await queueArtwork(preset.id, preset.owned, key, signal);
            downloaded = true;
          } catch {
            // The preset and any cached pictures remain usable offline.
          }
        }
        if (downloaded && !signal.aborted) {
          const updated = await readArtwork(
            preset.id,
            preset.owned,
            signal,
          ).catch(() => null);
          if (updated) put(preset, updated);
        }
      }
    });
    return () => controller.abort();
  }, [presets, enabled]);
  return artwork;
}

export function presetGearOptions(sources: AssetArtwork[][]) {
  return [
    ...new Set(
      sources.flatMap((items) => items.map(({ gear }) => gear).filter(Boolean)),
    ),
  ]
    .map((value) => ({ value, label: gearLabel(value) }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

export function matchesArtworkSource(sources: AssetArtwork[], query: string) {
  const term = query.trim().toLocaleLowerCase();
  return sources.some(({ title, creator, gear }) =>
    [title, creator, gearLabel(gear)].some((value) =>
      value?.toLocaleLowerCase().includes(term),
    ),
  );
}

export function cachedPresetPictures(
  preset: ArtworkPreset,
  items: AssetArtwork[],
) {
  return items.flatMap((item) =>
    item.cached && item.key
      ? [
          {
            src: artworkPath(preset.id, preset.owned, item.key),
            title: `${item.title} · ${item.gear}`,
          },
        ]
      : [],
  );
}
