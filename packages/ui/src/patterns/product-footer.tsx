// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cn } from '../lib/cn';
import { OxidalMark } from '../widgets/oxidal-mark';

const LINK =
  'rounded-sm py-1 underline-offset-4 hover:text-foreground hover:underline focus-visible:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

/**
 * A quiet label beside the logo, or on the bottom edge of a phone: the Oxidal release version,
 * the author and the licence. Each part is its own link: the version goes to
 * its GitHub release, the author to the About page and the licence to the
 * LICENSE file on the main branch. The label has no border and takes no space
 * of its own: the screen lays it over its bottom edge. The version is
 * built in, so it is there from the first paint and needs no "unavailable"
 * placeholder; it shows nothing if no version is given. A
 * build from `main` adds "dev" after the release it follows.
 * @see docs/interface.md
 */
export function ProductFooter({
  version,
  releaseHref,
  author,
  aboutHref,
  licence,
  licenceHref,
  build,
  beside = false,
  className,
}: {
  /**
   * The release version, such as 0.1.0. The application reads it at build time.
   */
  version?: string;
  /** The GitHub release for that version, such as the `v0.1.0` tag. */
  releaseHref: string;
  author: string;
  /** The About page. */
  aboutHref: string;
  /** The licence name, such as AGPL-3.0. */
  licence: string;
  /** The LICENSE file on the main branch. */
  licenceHref: string;
  /** After the version: "dev" for a build that is not a release. */
  build?: string;
  /** Two short lines beside the logo, which already says Oxidal. */
  beside?: boolean;
  className?: string;
}) {
  if (!version) return null;
  if (beside)
    return (
      // With no room beside a long preset name, the label wraps onto a hidden
      // second line: it is there in full or not at all.
      <div
        data-slot="product-credit"
        role="group"
        aria-label="About this build"
        className={cn(
          'flex h-6 min-w-0 shrink-[999] flex-wrap overflow-clip text-xs leading-3 text-muted-foreground',
          className,
        )}
      >
        <span aria-hidden="true" className="h-6 w-px" />
        <p className="m-0 whitespace-nowrap">
          <a href={releaseHref} className="font-mono hover:underline">
            {version}
            {build && ' ' + build}
          </a>
          <br />
          <a href={aboutHref} className="hover:underline">
            {author}
          </a>
          <span className="max-lg:hidden">
            {' · '}
            <a href={licenceHref} className="hover:underline">
              {licence}
            </a>
          </span>
        </p>
      </div>
    );
  return (
    <footer
      data-slot="product-footer"
      aria-label="About this build"
      className={cn(
        'flex justify-center px-page text-xs leading-3 text-muted-foreground',
        className,
      )}
    >
      <p className="m-0 flex items-center gap-4 whitespace-nowrap">
        <span className="flex items-center gap-1.5">
          <OxidalMark className="size-3 text-brand" />
          <span className="font-semibold text-foreground">Oxidal</span>
          <a href={releaseHref} className={cn(LINK, 'font-mono')}>
            {version}
          </a>
          {build && <span className="font-mono">{build}</span>}
        </span>
        <a href={aboutHref} className={LINK}>
          {author}
        </a>
        <a href={licenceHref} className={LINK}>
          {licence}
        </a>
      </p>
    </footer>
  );
}
