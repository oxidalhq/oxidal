// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useState } from 'react';

import { Caption } from '@oxidal/design-system/components/text';

import { AdjustmentDialog } from './AdjustmentDialog';
import type { RigDocument } from './api';
import { ControlChoice } from './ControlChoice';
import type { Control, Scene } from './generated/contract';
import { sceneDifferences } from './sceneDifferences';

/** Read-only comparison of two loaded scene definitions. @see docs/interface.md */
export function CompareScenes({
  scenes,
  rig,
  controls = [],
  active,
  returnFocus,
  close,
}: {
  scenes: Scene[];
  rig?: RigDocument | null;
  controls?: Control[];
  active?: string | null;
  returnFocus?: () => HTMLElement | null;
  close: () => void;
}) {
  const [ids, choose] = useState(() => [active, undefined]);
  if (scenes.length < 2) return null;
  const a = scenes.find((s) => s.id === ids[0]) ?? scenes[0]!;
  const b =
    scenes.find((s) => s.id !== a.id && s.id === ids[1]) ??
    scenes.find((s) => s.id !== a.id)!;
  const rows = sceneDifferences(a, b, controls, rig);
  const items = scenes.map((s): [string, string] => [s.id, s.name]);
  return (
    <AdjustmentDialog
      title="Compare scenes"
      description="Choosing scenes here leaves the playing sound alone."
      returnFocus={returnFocus}
      onCancel={close}
      sideSheet
    >
      <div className="grid gap-4">
        <div className="grid grid-cols-2 gap-4">
          <ControlChoice
            label="First scene"
            value={a.id}
            items={items}
            change={(id) => choose([id, id === b.id ? a.id : b.id])}
          />
          <ControlChoice
            label="Second scene"
            value={b.id}
            items={items}
            change={(id) => choose([id === a.id ? b.id : a.id, id])}
          />
        </div>
        <Caption>
          {rows.length
            ? rows.length === 1
              ? '1 difference'
              : rows.length + ' differences'
            : 'These scenes specify the same settings.'}
        </Caption>
        {rows.length > 0 && (
          <dl className="divide-y divide-border">
            {rows.map((r) => (
              <div
                key={r.key}
                className="grid grid-cols-2 gap-x-4 gap-y-1 py-2 wrap-anywhere"
              >
                <dt className="col-span-2 text-sm font-medium">{r.label}</dt>
                <dd className="font-mono">
                  <span className="sr-only">{a.name} </span>
                  {r.left}
                </dd>
                <dd className="font-mono text-brand">
                  <span className="sr-only">{b.name} </span>
                  {r.right}
                </dd>
              </div>
            ))}
          </dl>
        )}
        <Caption>
          Loaded scene settings only. Path gains are linear, with 1 at unity.
          “Not set” means the scene supplies no value for that control.
        </Caption>
      </div>
    </AdjustmentDialog>
  );
}
