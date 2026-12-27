// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';

import packageJson from '../package.json';
import { AppCredit, AppFooter } from './AppFooter';

afterEach(cleanup);

it('shows the package.json version, linked to its plain v release tag', () => {
  render(<AppFooter focus={false} />);
  const { version } = packageJson;
  expect(screen.getByRole('link', { name: version })).toHaveAttribute(
    'href',
    `https://github.com/oxidalhq/oxidal/releases/tag/v${version}`,
  );
});

it('links the author to About and the licence to LICENSE on main', () => {
  render(<AppFooter focus={false} />);
  expect(screen.getByRole('link', { name: 'Richard Sentino' })).toHaveAttribute(
    'href',
    '#settings/about',
  );
  expect(screen.getByRole('link', { name: 'AGPL-3.0' })).toHaveAttribute(
    'href',
    'https://github.com/oxidalhq/oxidal/blob/main/LICENSE',
  );
});

it('floats over the bottom edge of a phone in Focus, as plain text', () => {
  const { container } = render(<AppFooter focus />);
  expect(container.firstElementChild).toHaveClass(
    'fixed',
    'pointer-events-none',
  );
});

it('sits in the page padding, not fixed, in Classic', () => {
  const { container } = render(<AppFooter focus={false} />);
  expect(container.firstElementChild).not.toHaveClass('fixed');
  expect(container.firstElementChild).toHaveClass('h-0');
  expect(screen.getByRole('contentinfo')).toBeVisible();
});

it('sits beside the logo without saying Oxidal again', () => {
  render(<AppCredit />);
  const credit = screen.getByRole('group', { name: 'About this build' });
  expect(credit).toHaveTextContent('Richard Sentino · AGPL-3.0');
  expect(credit).not.toHaveTextContent('Oxidal');
});
