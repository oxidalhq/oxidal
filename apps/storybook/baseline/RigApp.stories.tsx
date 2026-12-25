// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { lazy, Suspense } from 'react';
import { expect, within } from 'storybook/test';

import demo from './parallel-echo.json';

// Loaded with the page, so a slow machine does not fail the story. The app
// still starts after the simulated device is ready.
const [app] = await Promise.all([
  import('../../web/src/App'),
  import('../../web/src/MixedRig'),
]);
const App = lazy(() => Promise.resolve(app));

// Mount the shipping app. Only its device transport is simulated.
function simulator() {
  const previous = window.EventSource;
  const fetch = window.fetch;
  const replies: Record<string, unknown> = structuredClone(demo.responses);
  const rig = structuredClone(demo.responses['/api/v1/rig-audio']);
  replies['/api/v1/rig-audio'] = rig;
  class Events extends EventTarget {
    timer = setTimeout(() => {
      this.dispatchEvent(new Event('open'));
      this.dispatchEvent(
        new MessageEvent('state', { data: JSON.stringify(demo.snapshot) }),
      );
    }, 0);
    close() {
      clearTimeout(this.timer);
    }
  }
  window.EventSource = Events as unknown as typeof EventSource;
  window.fetch = async (input, init) => {
    const url = new URL(
      input instanceof Request ? input.url : String(input),
      location.href,
    );
    if (!url.pathname.startsWith('/api/')) return fetch(input, init);
    const path = url.pathname;
    const method =
      init?.method ?? (input instanceof Request ? input.method : 'GET');
    if (
      path === '/api/v1/rig-audio' &&
      method === 'POST' &&
      typeof init?.body === 'string'
    ) {
      const { action } = JSON.parse(init.body);
      if (action.kind === 'control') {
        const change = action.command;
        const item = rig.control.controls.find(
          (c) =>
            c.target.node === change.target.node &&
            c.target.kind === change.target.kind &&
            ('symbol' in c.target
              ? c.target.symbol === change.target.symbol
              : c.target.port === change.target.port),
        );
        if (item) {
          item.value = change.value;
          item.display = String(change.value);
          rig.control.modified = true;
          rig.control.revision++;
          return Response.json(rig);
        }
      }
    }
    if (method === 'GET' && Object.hasOwn(replies, path))
      return Response.json(replies[path]);
    return Response.json(
      { error: 'This action requires a device.' },
      { status: 404 },
    );
  };
  const url = location.href;
  history.replaceState(history.state, '', '#rig');
  return () => {
    window.fetch = fetch;
    window.EventSource = previous;
    history.replaceState(history.state, '', url);
  };
}
const meta = {
  title: 'Focus/Experience/App rig',
  parameters: { layout: 'fullscreen' },
  beforeEach: simulator,
  render: () => (
    <Suspense fallback="Loading rig…">
      <App />
    </Suspense>
  ),
} satisfies Meta;
export default meta;
export const ParallelEchoes: StoryObj<typeof meta> = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByText(
        'Echo A',
        { selector: '[data-block] strong' },
        { timeout: 15000 },
      ),
    ).toBeVisible();
    await expect(
      await canvas.findByText('Echo B', { selector: '[data-block] strong' }),
    ).toBeVisible();
  },
};
