// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';

import { ArtworkMosaic } from './artwork-mosaic';

const meta: Meta<typeof ArtworkMosaic> = {
  id: 'widgets-artwork-mosaic',
  title: 'Shared/Widgets/Artwork mosaic',
  component: ArtworkMosaic,
  parameters: { layout: 'padded' },
};
export default meta;

const pictures = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    src: i % 2 ? '/examples/plugin-art.svg' : '/examples/amp-head.svg',
    title: `Model ${i + 1}`,
  }));

/** A preset's cover from one, two, three and six model pictures. */
export const Covers: StoryObj = {
  render: () => (
    <div className="grid max-w-3xl grid-cols-4 gap-4">
      {[1, 2, 3, 6].map((n) => (
        <span
          key={n}
          className="relative grid aspect-square overflow-hidden rounded-pad border border-border bg-card"
        >
          <ArtworkMosaic sources={pictures(n)} />
        </span>
      ))}
    </div>
  ),
};

/** Pictures that cannot be loaded, such as a tone removed from TONE3000, are
 * left out; when none load the cover shows its placeholder, and the preset
 * still plays. */
export const MissingPictures: StoryObj = {
  render: () => (
    <div className="grid max-w-3xl grid-cols-4 gap-4">
      {[
        [pictures(1)[0]!, { src: '/examples/missing.png', title: 'Removed' }],
        [{ src: '/examples/missing.png', title: 'Removed' }],
      ].map((sources, n) => (
        <span
          key={n}
          className="relative grid aspect-square place-items-center overflow-hidden rounded-pad border border-border bg-card"
        >
          <ArtworkMosaic
            sources={sources}
            fallback={
              <span className="font-display text-3xl font-semibold text-muted-foreground">
                S
              </span>
            }
          />
        </span>
      ))}
    </div>
  ),
};
