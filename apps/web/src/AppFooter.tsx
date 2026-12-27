// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { ProductFooter } from '@oxidal/design-system/patterns/product-footer';

import {
  AUTHOR,
  DEVELOPMENT,
  LICENCE,
  REPOSITORY,
  VERSION,
} from './productInfo';

const DETAILS = {
  version: VERSION,
  build: DEVELOPMENT ? 'dev' : undefined,
  releaseHref: `${REPOSITORY}/releases/tag/v${VERSION}`,
  author: AUTHOR,
  aboutHref: '#settings/about',
  licence: LICENCE,
  licenceHref: `${REPOSITORY}/blob/main/LICENSE`,
};

/** The version, author and licence beside the Focus logo. @see docs/interface.md */
export function AppCredit() {
  return <ProductFooter {...DETAILS} beside />;
}

/**
 * The product footer: the release version, the author and the licence. It
 * takes no space of its own.
 *
 * Focus shows these beside the logo. A phone has no room there, so it gets one
 * line under the controls. That line is plain text on a phone: a thumb reaching
 * for a control must not open a page. Classic scrolls, so the label sits in the
 * page's bottom padding at the end of the content and never prints over it.
 * @see docs/interface.md
 */
export function AppFooter({ focus }: { focus: boolean }) {
  const label = <ProductFooter {...DETAILS} />;
  if (focus)
    return (
      <div
        data-slot="app-footer"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--app-bottom-height,0px)+5px)] z-strip flex justify-center max-md:bottom-[calc(var(--app-bottom-height,0px)+3px)] [@media(min-width:680px)_and_(min-height:561px)]:hidden"
      >
        {/* Its own background, so blocks panned behind it never print through. */}
        <div className="rounded-full bg-background px-2">{label}</div>
      </div>
    );
  return (
    <div data-slot="app-footer" className="relative h-0">
      <div className="absolute inset-x-0 top-0">{label}</div>
    </div>
  );
}
