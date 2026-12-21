// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cn } from '../lib/cn';

const LINK =
  'rounded-sm underline-offset-4 hover:text-foreground hover:underline focus-visible:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

/**
 * A quiet label for the bottom edge of the Rig: the Oxidal release version,
 * the author and the licence. Each part is its own link: the version goes to
 * its GitHub release, the author to the About page and the licence to the
 * LICENSE file on the main branch. The label has no border and takes no space
 * of its own: the screen lays it over its bottom edge. The version comes from
 * the web app's `package.json`, so it is there from the first paint and needs
 * no "unavailable" placeholder; it shows nothing if no version is given. The
 * build id is for debugging and stays hidden unless the application passes it.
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
  className,
}: {
  /**
   * The release version from the web app's `package.json`, such as 0.1.0. The
   * label adds the "v". The application reads it at build time.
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
  /** A short commit id, shown only when debugging. */
  build?: string;
  className?: string;
}) {
  if (!version) return null;
  return (
    <footer
      data-slot="product-footer"
      aria-label="About this build"
      className={cn(
        'flex justify-center px-page text-xs text-muted-foreground',
        className,
      )}
    >
      <p className="m-0">
        Oxidal{' '}
        <a href={releaseHref} className={LINK}>
          v{version}
        </a>
        {build && <span className="font-mono"> ({build})</span>}
        <span aria-hidden="true"> · </span>
        <a href={aboutHref} className={LINK}>
          {author}
        </a>
        <span aria-hidden="true"> · </span>
        <a href={licenceHref} className={LINK}>
          {licence}
        </a>
      </p>
    </footer>
  );
}
