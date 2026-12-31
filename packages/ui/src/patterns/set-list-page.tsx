// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '../components/ui/dropdown-menu';
import {
  SetListEditor,
  type WaitingRow,
  type WaitingState,
} from '../widgets/set-list-editor';

/** What a set list entry needs before it can play. */
export type SetListEntryState = 'ready' | WaitingState;

export type SetListEntry = {
  id: string;
  name: string;
  /** The genre or what it is for, in a few words. */
  caption?: string;
  state: SetListEntryState;
};

/**
 * The Set list page.
 *
 * - One heading, and under it one line that says how many sounds and how many
 *   are ready.
 * - Two actions in view: Add presets, and Play this set. Everything else
 *   (rehearsal check, suggested sets, show removed, backup, manage) is in the
 *   ⋯ menu, so a page with one song and a page with sixteen look alike.
 * - An empty list is one card with one clear action: add the starter set list
 *   (or add presets of your own).
 * - Adding the starter adds the whole list. A sound that still needs tones or
 *   an effect pack is in the list, marked, with the action that fixes it on
 *   its own row. It has no number and cannot be played; when it is ready it
 *   takes its place in the play order with no second add.
 *
 * The app uses the same `SetListEditor` with the same props; this page is the
 * Storybook sample of it with fixed data.
 */
export function SetListPage({
  entries,
  onAddStarter,
  onPlaySet,
  onFix,
  onRemoveWaiting,
  starterCount = 16,
}: {
  entries: SetListEntry[];
  onAddStarter: () => void;
  onPlaySet: () => void;
  /** Get tones or install the pack, for a sound that is not ready. */
  onFix: (entry: SetListEntry) => void;
  onRemoveWaiting?: (entry: SetListEntry) => void;
  starterCount?: number;
}) {
  const ready = entries.filter((e) => e.state === 'ready');
  const waiting: WaitingRow[] = entries.flatMap((entry, index) =>
    entry.state === 'ready'
      ? []
      : [
          {
            key: entry.id,
            name: entry.name,
            caption: entry.caption,
            state: entry.state,
            slot: entries.slice(0, index).filter((e) => e.state === 'ready')
              .length,
          },
        ],
  );
  const find = (key: string) => entries.find((e) => e.id === key)!;
  return (
    <SetListEditor
      name="Set list"
      entries={ready.map((e) => ({
        key: e.id,
        preset: e.id,
        name: e.name,
        version: 'Default',
        scene: '',
      }))}
      presets={[]}
      tracks={[]}
      sheets={[]}
      waiting={waiting}
      onFix={(key) => onFix(find(key))}
      onDropWaiting={onRemoveWaiting && ((key) => onRemoveWaiting(find(key)))}
      onPlay={onPlaySet}
      starter={{ count: starterCount, onAdd: onAddStarter }}
      menu={
        <>
          <DropdownMenuItem>Check set for rehearsal</DropdownMenuItem>
          <DropdownMenuItem>Manage presets</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={onAddStarter}>
            Add the starter set list
          </DropdownMenuItem>
          <DropdownMenuItem>Add Oxidal effects tour</DropdownMenuItem>
          <DropdownMenuItem>Add Worship service</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem>Show removed</DropdownMenuItem>
          <DropdownMenuItem>Back up or load…</DropdownMenuItem>
        </>
      }
    />
  );
}
