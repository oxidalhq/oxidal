// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import type { RigDocument } from '../../api';
import type { NodeAuthoring } from '../../generated/contract';
import {
  processingEdit,
  processingInstances,
  processingKey,
} from './rigProcessing';

const opened = {
  revision: 'factory',
  manifest: {
    name: 'Factory',
    oxidal: {
      graph: {
        nodes: [
          { id: 'a', instance: 'first' },
          { id: 'b', instance: 'second' },
        ],
      },
    },
    tone3000: {
      instances: [
        { id: 'first', preset: 'amp' },
        { id: 'second', preset: 'amp' },
      ],
    },
    requiredExtensions: ['urn:oxidal:native-settings:1'],
    extensions: {
      'urn:oxidal:native-settings:1': { instances: { first: { nam_size: 1 } } },
    },
    resources: [{ id: 'amp' }],
  },
} as unknown as RigDocument;
it('keeps the original settings and exact source across overrides, disable and clear', () => {
  const choice = {
    enabled: true,
    target_frames: 64,
    nam_size: 0,
    oversampling: 2,
    instances: { second: { blocks: { amp: 1 } } },
  };
  const edit = processingEdit(opened, 'Mine', choice);
  expect(edit.resources).toEqual({
    amp: { kind: 'bundle', resource: 'amp', revision: 'factory' },
  });
  const manifest = JSON.parse(edit.manifest_json);
  expect(manifest.extensions[processingKey]).toEqual(choice);
  expect(opened.manifest.extensions[processingKey]).toBeUndefined();
  const disabled = JSON.parse(
    processingEdit({ ...opened, manifest }, 'Mine', {
      ...choice,
      enabled: false,
    }).manifest_json,
  );
  expect(disabled.extensions[processingKey]).toEqual({
    ...choice,
    enabled: false,
  });
  expect(
    disabled.requiredExtensions.filter((key: string) => key === processingKey),
  ).toHaveLength(1);
  const restored = processingEdit(
    { ...opened, manifest: disabled },
    'Factory',
    { enabled: false },
  );
  expect(JSON.parse(restored.manifest_json)).toEqual(opened.manifest);
});
it('separates two instances using the same block and capture and never treats a missing rate as off', () => {
  const rows = [
    {
      node: 'b',
      status: {
        settings: [
          {
            target: 'block:amp:slimSize',
            label: 'NAM size · left · Amp',
            value: 1,
          },
          { target: 'osEnabled', value: 0 },
        ],
      },
    },
    {
      node: 'a',
      status: {
        settings: [
          {
            target: 'block:amp:slimSize',
            label: 'NAM size · left · Amp',
            value: 0,
          },
        ],
      },
    },
  ] as unknown as NodeAuthoring[];
  const results = processingInstances(opened, rows);
  expect(results.map((row) => [row.id, row.blocks[0]?.size, row.rate])).toEqual(
    [
      ['first', 0, undefined],
      ['second', 1, 'Off'],
    ],
  );
});
