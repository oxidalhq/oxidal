// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  ArrowDown,
  ArrowUp,
  PencilSimple,
  Play,
  Plus,
  PushPin,
  Trash,
} from '@phosphor-icons/react';
import { type ComponentProps, type ReactNode, useState } from 'react';

import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { CollapsibleSection } from '../components/ui/collapsible';
import { ActionRow } from '../components/ui/form-layout';
import { Caption, Label } from '../components/ui/text';
import { GaplessStatus } from './gapless-bank';
import { OrderedRow } from './ordered-row';
import { useOrderedRows } from './ordered-rows';
import { PresetPicker } from './preset-picker';

type EntryOptions = {
  pinned: boolean;
  scene?: string | null;
  fade_ms?: number | null;
};
type Entry = EntryOptions &
  ComponentProps<typeof GaplessStatus> & {
    id: string;
    name: string;
    source: string;
    scenes: { id: string; name: string }[];
    loadingScene?: boolean;
  };
export type BankAction =
  | { kind: 'move'; by: number }
  | { kind: 'remove' | 'recall' }
  | { kind: 'update'; options: Partial<EntryOptions> };

const pageSize = 20;

/** The order here controls preparation priority. Controller mappings use stable IDs. */
export function GaplessManager({
  entries,
  disabled,
  onAction,
  onInspect,
  picker,
  tools,
  children,
}: {
  entries: Entry[];
  disabled: boolean;
  onAction: (id: string, action: BankAction) => void;
  onInspect?: (id: string) => void;
  picker?: Pick<
    ComponentProps<typeof PresetPicker>,
    'presets' | 'error' | 'loadingChains' | 'chainError' | 'onRetryChains'
  > & {
    add: (ids: string[]) => Promise<boolean>;
    onOpen?: () => void;
  };
  /** Usually BankTools: shown above the list, where it is easy to find. */
  tools?: ReactNode;
  children?: ReactNode;
}) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string>();
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const find = query.trim().toLowerCase();
  function move(from: number, to: number) {
    onAction(entries[from]!.id, { kind: 'move', by: to - from });
    setPage(Math.floor(to / pageSize));
  }
  const sort = useOrderedRows(
    entries.map((e) => e.id),
    disabled || !!find,
    move,
  );
  const matches = entries
    .map((item, i) => ({ item, i }))
    .filter(({ item }) => item.name.toLowerCase().includes(find));
  const last = Math.max(0, Math.ceil(matches.length / pageSize) - 1);
  const current = Math.min(page, last);
  const count = (state: Entry['state']) =>
    entries.filter((item) => item.state === state).length;
  return (
    <section
      aria-label="Manage Gapless Bank"
      className="@container grid min-w-0 gap-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-medium tabular-nums" role="status">
          {entries.length} total · {count('playing')} playing · {count('ready')}{' '}
          ready · {count('waiting')} not loaded
          {count('queued') > 0 && ` · ${count('queued')} waiting`}
          {count('preparing') > 0 && ` · ${count('preparing')} preparing`}
          {count('failed') > 0 && ` · ${count('failed')} unavailable`}
        </div>
        <div className="flex flex-wrap gap-2">
          {picker && (
            <Button
              variant="outline"
              disabled={disabled}
              onClick={() => {
                setAdding(true);
                picker.onOpen?.();
              }}
            >
              <Plus /> Add presets
            </Button>
          )}
          {children}
        </div>
      </div>
      {adding && picker && (
        <PresetPicker
          name="Gapless Bank"
          destination="bank"
          count={entries.length}
          presets={picker.presets}
          error={picker.error}
          loadingChains={picker.loadingChains}
          chainError={picker.chainError}
          onRetryChains={picker.onRetryChains}
          disabled={disabled}
          onClose={() => setAdding(false)}
          onAdd={async (ids) => {
            if (await picker.add(ids)) {
              setQuery('');
              setPage(Math.floor(entries.length / pageSize));
              setAdding(false);
            }
          }}
        />
      )}
      {tools}
      <CollapsibleSection
        title="How Gapless Bank works"
        defaultOpen={!entries.length}
      >
        <ol className="m-0 grid gap-1 pl-5 text-sm text-muted-foreground">
          <li>
            Choose <strong className="text-foreground">Add presets</strong> to
            select from Mine, Oxidal or TONE3000. You can switch sources without
            losing your selections.
          </li>
          <li>
            Drag rigs into order. Pinned rigs prepare first. Tap a rig to set
            its starting scene and fade.
          </li>
          <li>
            Save your edits before preparing. Audio restarts briefly. Once a rig
            is ready, you can switch without restarting audio.
          </li>
        </ol>
      </CollapsibleSection>
      {(entries.length > pageSize || query) && (
        <input
          className="min-h-touch w-full rounded-lg border border-input bg-background px-3"
          type="search"
          aria-label="Search Gapless Bank"
          placeholder="Find a rig…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(0);
          }}
        />
      )}
      {!matches.length && (
        <Caption>{find ? 'No matching rigs.' : 'Your bank is empty.'}</Caption>
      )}
      <ol {...sort.listProps} className="m-0 grid min-w-0 list-none gap-2 p-0">
        {matches
          .slice(current * pageSize, (current + 1) * pageSize)
          .map(({ item, i }) => {
            const act = (action: BankAction) => onAction(item.id, action);
            const open = editing === item.id;
            const toggle = () => {
              if (!open) onInspect?.(item.id);
              setEditing(open ? undefined : item.id);
            };
            const scene = item.scene
              ? (item.scenes.find((s) => s.id === item.scene)?.name ??
                (item.loadingScene ? 'Loading scene…' : 'Scene unavailable'))
              : 'Default scene';
            const pin = (item.pinned ? 'Unpin ' : 'Pin ') + item.name;
            return (
              <OrderedRow
                key={item.id}
                sort={sort}
                index={i}
                name={item.name}
                expanded={open}
                onEdit={toggle}
                description={
                  <>
                    <span className="@lg:hidden">
                      <GaplessStatus state={item.state} />
                      {item.scene && <> · {scene}</>}
                    </span>
                    <span className="hidden @lg:inline">
                      {item.source} · {scene} · {item.fade_ms ?? 10} ms
                    </span>
                  </>
                }
                actions={
                  <>
                    <Badge
                      size="sm"
                      className="mr-1 hidden @lg:inline-flex"
                      tone={
                        item.state === 'playing'
                          ? 'live'
                          : item.state === 'failed'
                            ? 'warning'
                            : 'neutral'
                      }
                    >
                      <GaplessStatus state={item.state} compact />
                    </Badge>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-pressed={item.pinned}
                      aria-label={pin}
                      title={pin}
                      disabled={disabled}
                      onClick={() =>
                        act({
                          kind: 'update',
                          options: { pinned: !item.pinned },
                        })
                      }
                    >
                      <PushPin
                        weight={item.pinned ? 'fill' : 'regular'}
                        aria-hidden="true"
                      />
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      aria-expanded={open}
                      aria-label={`Edit scene, fade and order for ${item.name}`}
                      title="Edit scene, fade and order"
                      onClick={toggle}
                      // The name opens the same settings. Phones need its width.
                      className="@max-lg:hidden"
                    >
                      <PencilSimple aria-hidden="true" />
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={disabled || item.state !== 'ready'}
                      className="@max-lg:size-touch @max-lg:p-0"
                      aria-label={`Switch to ${item.name}`}
                      title={`Switch to ${item.name}`}
                      onClick={() => act({ kind: 'recall' })}
                    >
                      <Play aria-hidden="true" />
                      <span className="hidden @lg:inline">Switch</span>
                    </Button>
                  </>
                }
              >
                {item.reason && (
                  <Caption
                    className={`col-span-2 col-start-3 min-w-0 pb-1 [overflow-wrap:anywhere] ${item.state === 'failed' ? 'text-danger-ink' : ''}`}
                  >
                    {item.reason}
                  </Caption>
                )}
                {open && (
                  <div className="col-span-full mt-1 ml-3 grid min-w-0 gap-3 border-t border-border py-3">
                    <Caption className="[overflow-wrap:anywhere]">
                      {item.name} · {item.source}
                    </Caption>
                    <ActionRow className="flex-wrap">
                      <Label className="grid min-w-0 gap-1">
                        Starting scene
                        <select
                          className="min-h-touch max-w-full rounded-lg border border-input bg-background px-2"
                          disabled={
                            disabled || (!item.scenes.length && !item.scene)
                          }
                          value={item.scene ?? ''}
                          onChange={(e) =>
                            act({
                              kind: 'update',
                              options: { scene: e.target.value || null },
                            })
                          }
                        >
                          <option value="">Default scene</option>
                          {item.scene &&
                            !item.scenes.some((s) => s.id === item.scene) && (
                              <option disabled value={item.scene}>
                                {scene}
                              </option>
                            )}
                          {item.scenes.map((scene) => (
                            <option value={scene.id} key={scene.id}>
                              {scene.name}
                            </option>
                          ))}
                        </select>
                      </Label>
                      <Label className="grid gap-1">
                        Fade (ms)
                        <input
                          key={item.fade_ms ?? 10}
                          type="number"
                          className="min-h-touch w-24 rounded-lg border border-input bg-background px-2"
                          min={1}
                          max={250}
                          step={1}
                          disabled={disabled}
                          defaultValue={item.fade_ms ?? 10}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') e.currentTarget.blur();
                          }}
                          onBlur={(e) => {
                            const ms = e.target.valueAsNumber;
                            e.target.value = String(item.fade_ms ?? 10);
                            if (
                              Number.isInteger(ms) &&
                              ms >= 1 &&
                              ms <= 250 &&
                              ms !== (item.fade_ms ?? 10)
                            )
                              act({ kind: 'update', options: { fade_ms: ms } });
                          }}
                        />
                      </Label>
                    </ActionRow>
                    <ActionRow className="flex-wrap">
                      <Button
                        size="sm"
                        variant="outline"
                        aria-label={`Move ${item.name} up`}
                        disabled={disabled || !!find || i === 0}
                        onClick={() => move(i, i - 1)}
                      >
                        <ArrowUp aria-hidden="true" />
                        Up
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        aria-label={`Move ${item.name} down`}
                        disabled={
                          disabled || !!find || i === entries.length - 1
                        }
                        onClick={() => move(i, i + 1)}
                      >
                        <ArrowDown aria-hidden="true" />
                        Down
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        aria-label={`Remove ${item.name} from Gapless Bank`}
                        disabled={disabled}
                        onClick={() => act({ kind: 'remove' })}
                      >
                        <Trash aria-hidden="true" />
                        Remove
                      </Button>
                    </ActionRow>
                    {!!find && (
                      <Caption>Clear search to reorder the bank.</Caption>
                    )}
                  </div>
                )}
              </OrderedRow>
            );
          })}
      </ol>
      {entries.length > 0 && (
        <Caption id={sort.hint}>
          {find
            ? 'Clear search to reorder the bank.'
            : 'Drag a handle to reorder, or focus it and press the up and down arrows.'}
        </Caption>
      )}
      {last > 0 && (
        <ActionRow>
          <Button
            variant="outline"
            disabled={!current}
            onClick={() => setPage(current - 1)}
          >
            Previous
          </Button>
          <Caption>
            Page {current + 1} of {last + 1}
          </Caption>
          <Button
            variant="outline"
            disabled={current === last}
            onClick={() => setPage(current + 1)}
          >
            Next
          </Button>
        </ActionRow>
      )}
    </section>
  );
}
