// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { createElement, useState } from 'react';

import { RigPerformanceEditor } from './RigPerformanceEditor';
import type { RigViewProps } from './useMixedRigSession';

export function usePerformanceEditor({ rig, vm }: RigViewProps) {
  const [revision, setRevision] = useState<string>();
  const current = rig.matching?.revision;
  return {
    open: current ? () => setRevision(current) : undefined,
    sheet:
      current && current === revision
        ? createElement(RigPerformanceEditor, {
            key: current,
            rig,
            vm,
            close: () => setRevision(undefined),
          })
        : null,
  };
}
