// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';

import { ProductFooter } from './product-footer';

afterEach(cleanup);

const props = {
  releaseHref: 'https://example.test/releases/tag/v0.1.0',
  author: 'Richard Sentino',
  aboutHref: '/about',
  licence: 'AGPL-3.0',
  licenceHref: 'https://example.test/blob/main/LICENSE',
};

it('links the version to its release, the author to About and the licence to LICENSE', () => {
  render(<ProductFooter {...props} version="0.1.0" />);
  expect(
    screen.getByRole('contentinfo', { name: 'About this build' }),
  ).toHaveTextContent('Oxidal v0.1.0 · Richard Sentino · AGPL-3.0');
  expect(screen.getByRole('link', { name: 'v0.1.0' })).toHaveAttribute(
    'href',
    props.releaseHref,
  );
  expect(screen.getByRole('link', { name: 'Richard Sentino' })).toHaveAttribute(
    'href',
    '/about',
  );
  expect(screen.getByRole('link', { name: 'AGPL-3.0' })).toHaveAttribute(
    'href',
    props.licenceHref,
  );
});

it('shows nothing without a version', () => {
  const { container } = render(<ProductFooter {...props} />);
  expect(container).toBeEmptyDOMElement();
});

it('adds the build id only when it is given', () => {
  const { rerender } = render(<ProductFooter {...props} version="0.1.0" />);
  expect(screen.queryByText(/3359a20/)).toBeNull();
  rerender(<ProductFooter {...props} version="0.1.0" build="3359a20" />);
  expect(screen.getByText(/3359a20/)).toBeVisible();
});
