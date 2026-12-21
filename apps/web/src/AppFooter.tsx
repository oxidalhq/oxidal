// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { ProductFooter } from '@oxidal/design-system/patterns/product-footer';

import { AUTHOR, LICENCE, REPOSITORY, VERSION } from './productInfo';

/**
 * The product footer: the release version, the author and the licence. It
 * takes no space of its own.
 *
 * Focus draws a canvas that never scrolls, so the label floats over the bottom
 * edge, above the phone controls' own line. A phone has no spare line there, so
 * Focus hides it. Classic scrolls, so the label sits in the page's bottom
 * padding at the end of the content and never prints over it.
 * @see docs/interface.md
 */
export function AppFooter({ focus }: { focus: boolean }) {
  const label = (
    <ProductFooter
      className="leading-3"
      version={VERSION}
      releaseHref={`${REPOSITORY}/releases/tag/v${VERSION}`}
      author={AUTHOR}
      aboutHref="#settings/about"
      licence={LICENCE}
      licenceHref={`${REPOSITORY}/blob/main/LICENSE`}
    />
  );
  if (focus)
    return (
      <div
        data-slot="app-footer"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--app-bottom-height,0px)+2px)] z-strip flex justify-center max-[679px]:hidden [&_a]:pointer-events-auto"
      >
        {label}
      </div>
    );
  return (
    <div data-slot="app-footer" className="relative h-0">
      <div className="absolute inset-x-0 top-0">{label}</div>
    </div>
  );
}
