import { ArrowDown, ArrowUp, PushPin, Trash } from '@phosphor-icons/react';
import { type ComponentProps, type ReactNode, useState } from 'react';

import { Button } from '../components/ui/button';
import { ActionRow } from '../components/ui/form-layout';
import { Caption, Label } from '../components/ui/text';
import { GaplessStatus } from './gapless-bank';
import { useOrderedRows } from './ordered-rows';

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
  children,
}: {
  entries: Entry[];
  disabled: boolean;
  onAction: (id: string, action: BankAction) => void;
  onInspect?: (id: string) => void;
  children?: ReactNode;
}) {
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
    <section aria-label="Manage Gapless Bank" className="grid min-w-0 gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-medium tabular-nums" role="status">
          {entries.length} total · {count('playing')} playing · {count('ready')}{' '}
          ready · {count('waiting')} waiting
          {count('preparing') > 0 && ` · ${count('preparing')} preparing`}
          {count('failed') > 0 && ` · ${count('failed')} unavailable`}
        </div>
        {children}
      </div>
      <Caption>
        Choose Add to Gapless Bank in Mine or in a sound’s details. Pin a rig to
        prepare it first. Only ready rigs can switch without restarting audio.
      </Caption>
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
      <Caption id={sort.hint}>
        {find
          ? 'Clear search to reorder the bank.'
          : 'Drag a handle to reorder, or focus it and press the up and down arrows.'}
      </Caption>
      <ol
        {...sort.listProps}
        className="m-0 grid min-w-0 list-none divide-y divide-border p-0"
      >
        {matches
          .slice(current * pageSize, (current + 1) * pageSize)
          .map(({ item, i }) => {
            const act = (action: BankAction) => onAction(item.id, action);
            return (
              <li
                key={item.id}
                {...sort.rowProps(i, 'grid min-w-0 gap-2 py-3')}
              >
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  {sort.handle(i, item.name)}
                  <span className="font-mono text-sm text-muted-foreground">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <div className="min-w-0 flex-[1_1_10rem] [overflow-wrap:anywhere]">
                    <strong>{item.name}</strong>
                    <Caption>
                      {item.source} ·{' '}
                      {item.scene
                        ? (item.scenes.find((s) => s.id === item.scene)?.name ??
                          'Custom scene')
                        : 'Default scene'}{' '}
                      · {item.fade_ms ?? 10} ms
                    </Caption>
                  </div>
                  <GaplessStatus state={item.state} reason={item.reason} />
                  <Button
                    size="sm"
                    variant="outline"
                    aria-pressed={item.pinned}
                    aria-label={`${item.pinned ? 'Unpin' : 'Pin'} ${item.name}`}
                    disabled={disabled}
                    onClick={() =>
                      act({ kind: 'update', options: { pinned: !item.pinned } })
                    }
                  >
                    <PushPin
                      weight={item.pinned ? 'fill' : 'regular'}
                      aria-hidden="true"
                    />
                    {item.pinned ? 'Unpin' : 'Pin'}
                  </Button>
                  <Button
                    size="sm"
                    disabled={disabled || item.state !== 'ready'}
                    aria-label={`Switch to ${item.name}`}
                    onClick={() => act({ kind: 'recall' })}
                  >
                    Switch
                  </Button>
                </div>
                <details
                  onToggle={(event) => {
                    if (event.currentTarget.open) onInspect?.(item.id);
                  }}
                >
                  <summary
                    className="min-h-touch cursor-pointer py-2 text-sm font-medium"
                    aria-label={`Scene, fade and order for ${item.name}`}
                  >
                    Scene, fade and order
                  </summary>
                  <div className="grid gap-2">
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
                                Selected scene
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
                </details>
              </li>
            );
          })}
      </ol>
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
