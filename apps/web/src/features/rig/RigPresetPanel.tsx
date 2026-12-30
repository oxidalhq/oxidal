// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useMemo, useState } from 'react';

import { Eyebrow } from '@oxidal/design-system/components/text';
import { cn } from '@oxidal/design-system/lib/cn';

import {
  midiPosition,
  recallOccurrence,
  SET_LIST_CHANGED,
  type SetOrder,
  setOrder,
} from '../../api';
import { friendlyError } from '../../lib/friendlyError';
import {
  choiceKey,
  choiceSource,
  choiceSummary,
  loadPresetChoices,
  type PresetChoice,
} from '../../presetChoices';
import { LibrarySearch } from '../library/LibrarySearch';
import { reviewLeavingEdits } from './unsavedGuard';

const keyOf = (c: PresetChoice) =>
  c.kind === 'scenes'
    ? choiceKey({ kind: 'scenes', revision: c.revision })
    : choiceKey({ kind: 'tone3000', id: c.id, owned: c.owned });

/**
 * The presets and the set list in the Rig's left panel: the same list the
 * Library shows and the preset picker chooses from, in the same order. A row
 * plays that preset through the same unsaved-edit checks as the picker.
 * @see docs/interface.md
 */
export function RigPresetPanel({
  playingKey,
  refresh,
  disabled,
  onSelect,
}: {
  /** The list key of the preset sounding now ('' for a draft). */
  playingKey: string;
  /** Changes when the list may have changed, such as after a save. */
  refresh?: unknown;
  disabled: boolean;
  onSelect: (choice: PresetChoice) => void;
}) {
  const [items, setItems] = useState<PresetChoice[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  // An edit made elsewhere, such as in the Library, reloads the list.
  const [edits, setEdits] = useState(0);
  useEffect(() => {
    const changed = () => setEdits((n) => n + 1);
    window.addEventListener(SET_LIST_CHANGED, changed);
    return () => window.removeEventListener(SET_LIST_CHANGED, changed);
  }, []);
  // Only a preset the list does not have yet reads the whole list again.
  const unlisted =
    playingKey &&
    items.length > 0 &&
    !items.some((item) => keyOf(item) === playingKey)
      ? playingKey
      : null;
  // The set list itself, so a preset played twice shows twice, in set order.
  const [order, setOrderShown] = useState<SetOrder | null>(null);
  useEffect(() => {
    let live = true;
    void Promise.all([loadPresetChoices(), setOrder().catch(() => null)])
      .then(([loaded, set]) => {
        if (!live) return;
        setItems(loaded.items);
        setOrderShown(set);
        setError(loaded.error);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [refresh, unlisted, edits]);

  // Which set entry is playing, when the playing preset came from the set.
  const [current, setCurrent] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void midiPosition().then(
      (p) => live && setCurrent(p.occurrence?.entry.id ?? null),
      () => live && setCurrent(null),
    );
    return () => {
      live = false;
    };
  }, [playingKey, refresh, edits]);
  const [recalling, setRecalling] = useState(false);
  const recall = async (id: string, name: string) => {
    if (!order || recalling) return;
    const leaving = await reviewLeavingEdits(name);
    if (leaving === 'stay') return;
    setRecalling(true);
    setError('');
    try {
      await recallOccurrence(id, order.revision, leaving === 'discard');
      setCurrent(id);
    } catch (cause) {
      setError(friendlyError(cause, 'open this set list entry'));
      setEdits((n) => n + 1);
    } finally {
      setRecalling(false);
    }
  };

  const needle = query.trim().toLowerCase();
  const setList = useMemo(() => {
    if (!order)
      return items
        .filter((c) => c.inSetList)
        .map((choice) => ({ choice, entry: null as string | null }));
    const byReference = new Map(
      items.map((c) => [
        c.kind === 'scenes'
          ? `rig:${c.revision}`
          : `${c.owned ? 'owned' : 'original'}:${c.id}`,
        c,
      ]),
    );
    return order.entries.flatMap(({ entry }) => {
      const choice = byReference.get(`${entry.preset.kind}:${entry.preset.id}`);
      return choice ? [{ choice, entry: entry.id as string | null }] : [];
    });
  }, [items, order]);
  // The playing entry; without one, the first entry of the playing preset.
  const playingRow = (() => {
    const byEntry = setList.findIndex((r) => r.entry && r.entry === current);
    return byEntry >= 0
      ? byEntry
      : setList.findIndex((r) => keyOf(r.choice) === playingKey);
  })();
  const all = useMemo(
    () =>
      items.filter(
        (c) =>
          !needle ||
          `${c.name} ${choiceSource(c)} ${choiceSummary(c)}`
            .toLowerCase()
            .includes(needle),
      ),
    [items, needle],
  );

  const row = (
    c: PresetChoice,
    number?: number,
    entry?: string | null,
    playingEntry?: boolean,
  ) => {
    const playing =
      number === undefined ? keyOf(c) === playingKey : !!playingEntry;
    return (
      <li key={`${entry ?? number ?? 'all'}:${keyOf(c)}`}>
        <button
          type="button"
          disabled={disabled || loading || recalling}
          aria-current={playing ? 'true' : undefined}
          onClick={() => (entry ? void recall(entry, c.name) : onSelect(c))}
          className={cn(
            // Set list rows keep their numbers in one right-aligned column;
            // other rows start flush with their heading, as in Layout A.
            'grid w-full items-baseline gap-x-2 rounded-md px-2 py-1.5 text-left hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60',
            number === undefined
              ? 'grid-cols-[minmax(0,1fr)]'
              : 'grid-cols-[1.25rem_minmax(0,1fr)]',
            playing && 'bg-accent font-semibold',
          )}
        >
          {number !== undefined && (
            <span className="text-right font-mono text-xs text-muted-foreground tabular-nums">
              {number}
            </span>
          )}
          <span className="min-w-0">
            <span className="block truncate text-sm">{c.name}</span>
            <span className="block truncate text-xs font-normal text-muted-foreground">
              {choiceSource(c)} · {choiceSummary(c)}
            </span>
          </span>
        </button>
      </li>
    );
  };

  return (
    <div className="grid content-start gap-4 p-3">
      <LibrarySearch
        label="Find a preset"
        clearLabel="Clear preset search"
        placeholder="Find a preset or sound…"
        value={query}
        onChange={setQuery}
      />
      {error && (
        <p role="status" className="text-sm text-muted-foreground">
          {error}
        </p>
      )}
      {!needle && setList.length > 0 && (
        <section className="grid gap-1" aria-label="Set list">
          <Eyebrow>
            Set list ·{' '}
            {playingRow >= 0
              ? `${playingRow + 1} of ${setList.length}`
              : setList.length}
          </Eyebrow>
          <ul className="m-0 grid list-none gap-0.5 p-0">
            {setList.map((r, i) =>
              row(r.choice, i + 1, r.entry, i === playingRow),
            )}
          </ul>
        </section>
      )}
      <section className="grid gap-1" aria-label="All presets">
        <Eyebrow>
          {needle ? 'Matches' : 'All presets'} · {all.length}
        </Eyebrow>
        {loading ? (
          <p className="text-sm text-muted-foreground">Loading presets…</p>
        ) : all.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {needle ? 'No preset matches.' : 'No saved presets yet.'}
          </p>
        ) : (
          <ul className="m-0 grid list-none gap-0.5 p-0">
            {all.map((c) => row(c))}
          </ul>
        )}
      </section>
    </div>
  );
}
