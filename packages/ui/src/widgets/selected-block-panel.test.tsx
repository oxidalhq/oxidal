import { render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';

import { SOURCES } from './block-source.data';
import { SelectedBlockPanel } from './selected-block-panel';

it('keeps plugin source facts in the top-left block identity', () => {
  render(
    <SelectedBlockPanel
      title="Gate"
      caption="Dynamics"
      position="Main line · 1 of 1"
      source={SOURCES.gate}
      on
      onMinimise={() => {}}
      renderSwitch={() => <span>On</span>}
      onAllControls={() => {}}
      controlCount={4}
      controls={null}
    />,
  );

  const identity = document.querySelector(
    '[data-slot="block-panel-identity"]',
  )!;
  const facts = within(identity as HTMLElement);
  expect(facts.getByText('Calf 0.90.3 · calf-plugins')).toBeVisible();
  expect(
    facts.getByText('Passes the ARM64 check; Pi run pending'),
  ).toBeVisible();
  expect(
    facts.getByText('http://calf.sourceforge.net/plugins/Gate'),
  ).toBeVisible();
  expect(
    facts.getByRole('link', { name: /Licence and copyright/ }),
  ).toHaveAttribute('href', '/api/v1/packs/calf/copyright');
  expect(screen.queryByRole('region', { name: 'About Gate' })).toBeNull();
});
