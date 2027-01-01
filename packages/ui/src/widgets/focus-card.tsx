// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { PushPin } from '@phosphor-icons/react';
import type { ReactNode } from 'react';

import type { GlyphKey } from '../lib/block-glyphs';
import type { BlockReading } from '../lib/block-readings';
import { useBlockStyle } from '../lib/block-style';
import type { OxidalEffectId } from '../lib/oxidal-art';
import { BlockReadings } from './block-readings';
import { CaptureCover, DrawingCover, ToneLogo } from './capture-cover';
import { GearCard } from './gear-card';
import { OriginalDrive } from './match-drive';
import { OxidalMark } from './oxidal-mark';
import { UnsavedBlock } from './unsaved-block';

/** Who made the block: a known brand's logo, or the format of a plug-in. */
export type BlockBrand = 'tone3000' | 'oxidal' | 'lv2';

function BrandMark({ brand }: { brand: BlockBrand }) {
  if (brand === 'tone3000')
    return <ToneLogo compact className="max-h-3 max-w-16" />;
  if (brand === 'oxidal') return <OxidalMark className="size-4" />;
  return (
    <span className="rounded border border-current px-1 font-mono text-2xs leading-4 opacity-70">
      LV2
    </span>
  );
}

/**
 * Shared contents for Focus signal-path cards. Captures and effects keep the
 * same places: icon, maker's mark and type, then the name, a detail and the
 * main settings.
 * @see docs/interface.md
 */
export function FocusCard({
  name,
  category,
  enabled,
  icon,
  brand,
  detail,
  photo,
  drawing,
  art,
  summary,
  readings,
  knobs,
  pin,
  unsaved,
  matched,
  linked,
  preview,
}: {
  name: string;
  /** What the block is, such as Full rig, Cab or Reverb. */
  category?: string;
  enabled: boolean;
  icon: ReactNode;
  brand?: BlockBrand;
  /** One line under the name: a capture's NAM size, or an effect's maker. */
  detail?: string;
  /** A capture's photo, shown when the player has turned pictures on. */
  photo?: string;
  /** The block's symbol, shown large while there is no photo. */
  drawing?: GlyphKey;
  /** One of Oxidal's own effects, which shows its artwork instead. */
  art?: OxidalEffectId;
  summary?: ReactNode;
  readings?: BlockReading[];
  /** Every main control, for the gear's knobs. Without it, the readings. */
  knobs?: BlockReading[];
  pin: number;
  unsaved?: boolean;
  /** A capture that plays at the level it was recorded at. */
  matched?: boolean;
  linked?: boolean;
  preview?: boolean;
}) {
  const style = useBlockStyle();
  // The mark already says Oxidal, so the name gets the room.
  const short =
    brand === 'oxidal' && name.startsWith('Oxidal ')
      ? name.slice('Oxidal '.length)
      : undefined;
  if (style === 'gear')
    return (
      <>
        {unsaved && <UnsavedBlock />}
        {matched && enabled && <OriginalDrive />}
        <span
          data-preview={preview || undefined}
          data-linked={!!linked}
          className="contents"
        >
          <GearCard
            name={name}
            category={category}
            enabled={enabled}
            brand={brand}
            glyph={drawing}
            effect={art}
            photo={photo}
            knobs={knobs ?? readings}
          />
        </span>
        {pin >= 0 && (
          <span className="gear-pin" aria-label={'Pinned ' + (pin + 1)}>
            <PushPin weight="fill" />
            {pin + 1}
          </span>
        )}
      </>
    );
  return (
    <>
      {unsaved && <UnsavedBlock />}
      {matched && enabled && <OriginalDrive />}
      {/* A plain plate until the photo loads; the drawing only without one. */}
      {photo && <CaptureCover src={photo} />}
      {(drawing || art) && (
        <DrawingCover glyph={drawing} art={art} lv2={brand === 'lv2'} />
      )}
      <span
        className="flex w-full items-center gap-1.5"
        data-preview={preview || undefined}
        data-linked={!!linked}
        data-bypassed={!enabled}
      >
        <span className="focus-symbol" aria-hidden="true">
          {icon}
        </span>
        {brand && <BrandMark brand={brand} />}
        {pin >= 0 && (
          <span
            className="inline-flex items-center gap-1"
            aria-label={'Pinned ' + (pin + 1)}
          >
            <PushPin weight="fill" />
            {pin + 1}
          </span>
        )}
        <small className="ml-auto truncate font-mono uppercase">
          {enabled ? category : 'Bypass'}
        </small>
      </span>{' '}
      <span className="rf-identity" title={name}>
        <strong>
          {short ? (
            <>
              <span className="sr-only">Oxidal </span>
              {short}
            </>
          ) : (
            name
          )}
        </strong>{' '}
        {detail && <span className="rf-maker">{detail}</span>}
      </span>{' '}
      <span aria-hidden="true" className="rf-block-summary">
        {readings?.length ? <BlockReadings readings={readings} /> : summary}
      </span>
    </>
  );
}
