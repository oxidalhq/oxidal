// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it } from 'vitest';

import type { RigDocument } from '../../api';
import { spilloverEdit } from './spillover';

it('keeps the saved rig, scene routing and linked resources intact when changing bank tails', () => {
  const opened = {
    revision: 'original',
    manifest: {
      name: 'Factory',
      oxidal: { recall: { tails: 'cut' }, graph: { nodes: [] } },
      extensions: { 'urn:oxidal:authoring': { scene_tails: 'cut' } },
      resources: [{ id: 'amp' }],
    },
  } as unknown as RigDocument;
  const before = structuredClone(opened);
  const edit = spilloverEdit(opened, 'Personal', true);
  expect(opened).toEqual(before);
  const next = JSON.parse(edit.manifest_json);
  expect(next).toEqual({
    ...opened.manifest,
    name: 'Personal',
    oxidal: { ...opened.manifest.oxidal, recall: { tails: 'preserve' } },
  });
  expect(edit.resources).toEqual({
    amp: { kind: 'bundle', resource: 'amp', revision: 'original' },
  });
  expect(
    JSON.parse(
      spilloverEdit({ ...opened, manifest: next }, 'Factory', false)
        .manifest_json,
    ),
  ).toEqual(opened.manifest);
});
