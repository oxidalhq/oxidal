// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

/**
 * The captures a TONE3000 preset file holds, read from the file itself: each
 * block's model name, gear and picture, as Storybook's preset details draws
 * them ("Captures and IRs"). Oxidal ships no third-party pictures, so after a
 * fresh install a picture may not be on this unit yet: Download fetches the
 * missing ones, one at a time, keeping any already saved. The models travel
 * inside the preset file.
 * @see docs/interface.md
 */
import { PresetSources } from '@oxidal/design-system/patterns/preset-dialogs';
import { PictureOr } from '@oxidal/design-system/widgets/artwork-mosaic';

import { artworkPath } from '../../api';
import { GearIcon } from '../../GearIcon';
import { gearLabel } from '../../lib/gearLabel';
import {
  type PresetFileFacts,
  type useNamedCaptures,
  type usePresetArtwork,
} from './presetFile';

const kb = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;

export function PresetFileSources({
  id,
  owned,
  facts,
  artwork,
  named,
}: {
  id: string;
  owned: boolean;
  facts?: PresetFileFacts;
  artwork: ReturnType<typeof usePresetArtwork>;
  named?: ReturnType<typeof useNamedCaptures>;
}) {
  const { items, busy, error, download } = artwork;
  if (!items) return null;
  // Positions with no capture of their own carry no name or picture.
  const captures = items.filter((item) => item.key);
  const missing = captures.filter((item) => !item.cached).length;
  const namedCount = new Set(
    (named?.captures ?? []).map((c) => `${c.tone_id}:${c.model_id}`),
  ).size;
  const capturesBox =
    named && (namedCount > 0 || named.saved)
      ? {
          missing: named.saved
            ? named.leftOut.length
              ? `Saved a copy in Mine: ${named.saved}. It plays offline without ${named.leftOut.join(', ')}, which TONE3000 no longer has.`
              : `Saved a complete copy in Mine: ${named.saved}. It plays offline.`
            : `${namedCount} ${namedCount === 1 ? 'capture is' : 'captures are'} only named in this file, so this preset cannot play complete here. Get ${namedCount === 1 ? 'it' : 'them'} from TONE3000 with your account; a complete copy is saved in Mine and this one is kept.`,
          label: 'Get captures from TONE3000',
          busy: named.busy || !!named.saved,
          error: named.error || undefined,
          onDownload: () => void named.get(),
        }
      : undefined;
  const picturesBox =
    missing || error
      ? {
          missing: missing
            ? `${missing} ${missing === 1 ? 'picture is' : 'pictures are'} not on this unit yet.`
            : 'Every picture is on this unit.',
          label: missing === 1 ? 'Download the picture' : 'Download pictures',
          busy,
          error,
          onDownload: () => void download(),
        }
      : undefined;
  return (
    <PresetSources
      sources={captures.map((item) => ({
        name: item.title,
        caption: `${gearLabel(item.gear)} · ${item.cached ? 'picture saved' : 'picture not on this unit'}`,
        tone3000: true,
        // Who made it, from the file's own TONE3000 record: the creator and
        // the tone link to their pages, and the picture opens full size.
        source: {
          kind: 'tone3000' as const,
          title: item.title,
          creator: {
            name: item.creator ?? 'Unknown creator',
            profile: item.creator_url ?? undefined,
          },
          page:
            item.page ??
            (item.tone_id != null
              ? `https://www.tone3000.com/tones/${item.tone_id}`
              : ''),
          image: item.cached ? artworkPath(id, owned, item.key!) : undefined,
          gear: gearLabel(item.gear),
          licence:
            item.licence === 't3k'
              ? 'TONE3000 license'
              : (item.licence ?? 'Licence not given'),
        },
        picture: item.cached ? (
          <PictureOr
            src={artworkPath(id, owned, item.key!)}
            alt=""
            loading="lazy"
            decoding="async"
            fallback={<GearIcon gear={item.gear} name={item.title} />}
          />
        ) : (
          <GearIcon gear={item.gear} name={item.title} />
        ),
      }))}
      note={
        facts?.modelBytes && !namedCount
          ? `The models are inside this preset file (${kb(facts.modelBytes)}).`
          : undefined
      }
      download={[capturesBox, picturesBox].filter((box) => box !== undefined)}
    />
  );
}
