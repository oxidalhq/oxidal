// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Preview } from '@storybook/react-vite';
import { createElement, useEffect } from 'react';

import '../../web/src/styles.css';

/** The four display modes the product ships; the toolbar switches them. */
const DISPLAYS = ['default', 'stage', 'sunlight', 'epaper'] as const;

const preview: Preview = {
  globalTypes: {
    display: {
      description: 'Display mode (Settings › Display)',
      toolbar: {
        title: 'Display',
        icon: 'contrast',
        items: DISPLAYS.map((value) => ({
          value,
          title: {
            default: 'Default',
            stage: 'Night',
            sunlight: 'Sunlight',
            epaper: 'E-paper',
          }[value],
        })),
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { display: 'default' },
  parameters: {
    options: {
      storySort: {
        order: [
          'Focus',
          [
            'Experience',
            'Workspace',
            'Rig',
            'Tones',
            'Rehearsal',
            'Stage',
            'Device',
          ],
          'Classic',
          [
            'Screens',
            'Workspace',
            'Rig',
            'Tones',
            'Rehearsal',
            'Stage',
            'Device',
            'App examples',
            'Layouts',
          ],
          'Shared',
          ['Foundations', 'Components', 'Widgets'],
          'Guide',
          [
            'Principles',
            'Components',
            'Container ladder',
            'Display modes',
            'Screens',
          ],
          'Archive',
        ],
      },
    },
    layout: 'padded',
    a11y: { test: 'error' },
    viewport: {
      options: {
        iphone16: {
          name: 'iPhone 16',
          styles: { width: '393px', height: '852px' },
        },
        iphoneXr: {
          name: 'iPhone XR',
          styles: { width: '414px', height: '896px' },
        },
        foldCover: {
          name: 'Galaxy Z Fold 4, cover',
          styles: { width: '344px', height: '882px' },
        },
        foldInner: {
          // About the unfolded inner screen; check on the device.
          name: 'Galaxy Z Fold 4, open',
          styles: { width: '882px', height: '1104px' },
        },
        boox: {
          name: 'BOOX (portrait)',
          styles: { width: '768px', height: '1024px' },
        },
        laptop: {
          name: 'Laptop',
          styles: { width: '1280px', height: '800px' },
        },
      },
    },
  },
  // Every story starts with block pictures off, whatever the last one left on.
  beforeEach: () => {
    localStorage.removeItem('oxidal.focus.capture-artwork');
  },
  decorators: [
    (Story, context) => {
      const display = String(context.globals.display ?? 'default');
      useEffect(() => {
        if (display === 'default')
          delete document.documentElement.dataset.display;
        else document.documentElement.dataset.display = display;
      }, [display]);
      return createElement(Story);
    },
  ],
};

export default preview;
