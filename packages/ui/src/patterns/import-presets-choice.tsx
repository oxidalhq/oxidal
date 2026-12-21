// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { ReactNode } from 'react';

import { Button } from '../components/ui/button';
import { Segment, SegmentedControl } from '../components/ui/segmented';

export type ImportForm = 'paths' | 'scenes';

/**
 * The step after several TONE3000 presets are imported into an empty rig:
 * how should they play? Parallel paths play together; scenes play one at a
 * time, each named after its preset. It shows one plain sentence about what
 * the choice means and never refuses: a heavy rig only says so.
 */
export function ImportPresetsChoice({
  names,
  form,
  onForm,
  canChoose = true,
  note,
  rowNotes,
  children,
  addDisabled = false,
  onCancel,
  onAdd,
}: {
  /** The presets, in the order they will be added. */
  names: string[];
  form: ImportForm;
  onForm: (form: ImportForm) => void;
  /** Only an empty rig can take them as scenes. */
  canChoose?: boolean;
  /** What the chosen form means, with the load estimate when the rig is heavy. */
  note: string;
  /** A short remark beside a preset, such as missing model files. */
  rowNotes?: ReactNode[];
  /** Anything that must be read before adding, such as a changed rig. */
  children?: ReactNode;
  addDisabled?: boolean;
  onCancel: () => void;
  onAdd: () => void;
}) {
  const scenes = canChoose && form === 'scenes';
  return (
    <div className="grid min-w-0 gap-3">
      <ol className="m-0 grid max-h-[35dvh] list-none gap-2 overflow-y-auto p-0">
        {names.map((name, index) => (
          <li key={index} className="break-words">
            {scenes ? 'Scene' : 'Path'} {index + 1} · {name}
            {rowNotes?.[index]}
          </li>
        ))}
      </ol>
      {canChoose && (
        <SegmentedControl
          aria-label="How the presets play"
          value={form}
          onValueChange={(value) => onForm(value as ImportForm)}
        >
          <Segment value="paths">Parallel paths</Segment>
          <Segment value="scenes">Scenes</Segment>
        </SegmentedControl>
      )}
      <p className="m-0 text-sm">{note}</p>
      {children}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button disabled={addDisabled} onClick={onAdd}>
          {scenes ? 'Add as scenes' : 'Add parallel paths'}
        </Button>
      </div>
    </div>
  );
}
