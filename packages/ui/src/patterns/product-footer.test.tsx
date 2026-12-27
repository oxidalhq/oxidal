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
  ).toHaveTextContent('Oxidal0.1.0Richard SentinoAGPL-3.0');
  expect(screen.getByRole('link', { name: '0.1.0' })).toHaveAttribute(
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

it('drops the logo and name when it sits beside the logo', () => {
  render(<ProductFooter {...props} version="0.1.0" build="dev" beside />);
  const credit = screen.getByRole('group', { name: 'About this build' });
  expect(credit).toHaveTextContent('0.1.0 devRichard Sentino · AGPL-3.0');
  expect(credit).not.toHaveTextContent('Oxidal');
  expect(screen.queryByRole('contentinfo')).toBeNull();
});

it('shows nothing without a version', () => {
  const { container } = render(<ProductFooter {...props} />);
  expect(container).toBeEmptyDOMElement();
});

it('says when a build is not a release', () => {
  const { rerender } = render(<ProductFooter {...props} version="0.1.0" />);
  expect(screen.queryByText('dev')).toBeNull();
  rerender(<ProductFooter {...props} version="0.1.0" build="dev" />);
  expect(screen.getByText('dev')).toBeVisible();
});
