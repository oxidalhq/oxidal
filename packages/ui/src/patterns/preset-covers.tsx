// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { Play } from '@phosphor-icons/react';

import { Button } from '../components/ui/button';
import { Segment, SegmentedControl } from '../components/ui/segmented';
import { Caption } from '../components/ui/text';
import { cn } from '../lib/cn';
import { ArtworkMosaic } from '../widgets/artwork-mosaic';

/** One preset as a square cover: its models' pictures, name and contents. */
export type PresetCover = {
  id: string;
  name: string;
  /** What it holds, such as "4 blocks · 3 with artwork". */
  caption: string;
  pictures: { src: string; title: string }[];
  /** Playing now: the cover is outlined and its button says so. */
  playing?: boolean;
};

/**
 * Presets as a grid of square covers. The name opens the details and covers
 * the whole card; Play starts the preset. A cover whose pictures cannot load
 * shows the preset's first letter.
 * @see docs/interface.md
 */
export function PresetCovers({
  covers,
  label,
  onOpen,
  onPlay,
  playDisabled = false,
}: {
  covers: PresetCover[];
  /** The list's accessible name, such as "TONE3000 presets". */
  label: string;
  onOpen: (id: string) => void;
  onPlay: (id: string) => void;
  playDisabled?: boolean;
}) {
  return (
    <ul
      aria-label={label}
      className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-4 p-0"
    >
      {covers.map((cover) => (
        <li key={cover.id} className="relative grid gap-1.5">
          <span
            className={cn(
              'relative grid aspect-square w-full place-items-center overflow-hidden rounded-pad border border-border bg-card',
              cover.playing && 'border-foreground shadow-raised',
            )}
          >
            <ArtworkMosaic
              sources={cover.pictures}
              fallback={
                <span
                  aria-hidden="true"
                  className="font-display text-3xl font-semibold text-muted-foreground"
                >
                  {cover.name.slice(0, 1)}
                </span>
              }
            />
          </span>
          {/* The name opens the details; it covers the card, so the whole
              card is the way in. */}
          <button
            type="button"
            onClick={() => onOpen(cover.id)}
            className="truncate rounded-sm text-left text-sm font-medium after:absolute after:inset-0 after:rounded-pad focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {cover.name}
          </button>
          <Caption as="span" className="truncate text-xs">
            {cover.caption}
          </Caption>
          <Button
            size="sm"
            variant="outline"
            disabled={playDisabled}
            aria-label={`${cover.playing ? 'Playing' : 'Play'} ${cover.name}`}
            className="relative z-10"
            onClick={() => onPlay(cover.id)}
          >
            <Play aria-hidden="true" /> {cover.playing ? 'Playing' : 'Play'}
          </Button>
        </li>
      ))}
    </ul>
  );
}

/** Which presets a provider list shows: all, the provider's own, or yours. */
export type PresetSource = 'all' | 'factory' | 'imported';

/**
 * Splits a provider's presets into its own factory presets and the ones the
 * player imported, with how many each holds.
 */
export function PresetSourceTabs({
  value,
  onChange,
  counts,
  factoryLabel,
}: {
  value: PresetSource;
  onChange: (source: PresetSource) => void;
  counts: Record<PresetSource, number>;
  /** Such as "TONE3000 factory". */
  factoryLabel: string;
}) {
  return (
    <SegmentedControl
      size="sm"
      aria-label="Which presets"
      value={value}
      onValueChange={(next) => onChange(next as PresetSource)}
      className="flex-wrap justify-self-start"
    >
      <Segment value="all" className="flex-none">
        All ({counts.all})
      </Segment>
      <Segment value="factory" className="flex-none">
        {factoryLabel} ({counts.factory})
      </Segment>
      <Segment value="imported" className="flex-none">
        Imported ({counts.imported})
      </Segment>
    </SegmentedControl>
  );
}
