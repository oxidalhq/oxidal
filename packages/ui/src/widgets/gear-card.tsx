// SPDX-FileCopyrightText: 2027 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useState, useSyncExternalStore } from 'react';

import type { GlyphKey } from '../lib/block-glyphs';
import type { BlockReading } from '../lib/block-readings';
import { blockGear, type Maker, MAKER_LOOK } from '../lib/gear';
import type { OxidalEffectId } from '../lib/oxidal-art';
import { usePhotoAttempt } from '../lib/photo-retry';
import { toneLogoSeen } from '../lib/tone-logo';
import { GearShape } from './gear-shape';

const watchDisplay = (changed: () => void) => {
  const watch = new MutationObserver(changed);
  watch.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-display'],
  });
  return () => watch.disconnect();
};
const onEpaper = () => document.documentElement.dataset.display === 'epaper';

/** Pictures already loaded, so a preset change never draws one twice. */
const loaded = new Set<string>();

/** The picture once it can be painted. Until then the gear shows its maker. */
function useLoaded(src?: string) {
  const attempt = usePhotoAttempt();
  const [ready, setReady] = useState<string>();
  useEffect(() => {
    if (!src || loaded.has(src)) return;
    let wanted = true;
    const image = new Image();
    image.onload = () => {
      loaded.add(src);
      if (wanted) setReady(src);
    };
    image.src = src;
    return () => {
      wanted = false;
    };
  }, [src, attempt]);
  return src && (ready === src || loaded.has(src)) ? src : undefined;
}

/**
 * A block drawn as the gear it is, with its name below. Each knob stands where
 * the control does. The block's panel has the values in words.
 * @see docs/interface.md
 */
export function GearCard({
  name,
  category,
  enabled,
  brand,
  glyph,
  effect,
  photo,
  knobs = [],
}: {
  name: string;
  category?: string;
  enabled: boolean;
  brand?: Maker;
  glyph?: GlyphKey;
  effect?: OxidalEffectId;
  photo?: string;
  knobs?: readonly BlockReading[];
}) {
  const epaper = useSyncExternalStore(watchDisplay, onEpaper, () => false);
  const art = useLoaded(photo);
  const [fullLogo] = useState(() => brand === 'tone3000' && !toneLogoSeen());
  const gear = blockGear({ brand, glyph, effect, category });
  const turned = knobs.filter((knob) => knob.at !== undefined);
  const drive = turned.find((knob) => /drive|gain|fuzz/i.test(knob.symbol));
  return (
    <span data-slot="gear" className="relative block">
      <GearShape
        look={epaper ? 'ink' : MAKER_LOOK[brand ?? 'tone3000']}
        fullLogo={fullLogo}
        gear={{
          ...gear,
          name,
          art,
          on: enabled,
          knobs: turned.map((knob) => knob.at!),
          drive: drive?.at,
        }}
      />
      <span className="gear-label">
        <strong title={name}>
          {brand === 'oxidal' && name.startsWith('Oxidal ') ? (
            <>
              <span className="sr-only">Oxidal </span>
              {name.slice('Oxidal '.length)}
            </>
          ) : (
            name
          )}
        </strong>{' '}
        {enabled ? (
          category && <span className="sr-only">{category}</span>
        ) : (
          <small>Bypass</small>
        )}
      </span>
    </span>
  );
}
