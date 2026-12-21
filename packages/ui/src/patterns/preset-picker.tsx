// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { type ReactNode, useState } from 'react';

import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Checkbox } from '../components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetFooter,
  SheetHeader,
} from '../components/ui/sheet';
import { Caption, Label } from '../components/ui/text';

type Preset = {
  id: string;
  name: string;
  detail?: string;
  source?: 'mine' | 'oxidal' | 'tone3000';
  disabledReason?: string;
  createsRig?: boolean;
};

/** Mounted for one selection. Cancelling clears the search and selection order. */
export function PresetPicker({
  name,
  destination,
  count,
  presets,
  disabled,
  error,
  loadingChains,
  chainError,
  onRetryChains,
  onClose,
  onAdd,
}: {
  name: string;
  destination: 'set' | 'bank';
  count: number;
  presets: Preset[];
  disabled: boolean;
  error?: ReactNode;
  loadingChains?: boolean;
  chainError?: string;
  onRetryChains?: () => void;
  onClose: () => void;
  onAdd: (ids: string[]) => Promise<void>;
}) {
  const [picked, setPicked] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [source, setSource] = useState('mine');
  const bank = destination === 'bank';
  const saving = bank && disabled;
  const showChains = bank && source !== 'oxidal';
  const available = bank
    ? presets.filter((p) => (p.source ?? 'mine') === source)
    : presets;
  const selected = picked.map((id) => presets.find((p) => p.id === id));
  const creates = bank ? selected.filter((p) => p?.createsRig).length : 0;
  const find = query.trim().toLowerCase();
  const matches = available.filter(
    (preset) =>
      preset.name.toLowerCase().includes(find) ||
      preset.detail?.toLowerCase().includes(find),
  );
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <SheetContent
        onOpenChange={(open) => {
          if (!open && !saving) onClose();
        }}
      >
        <SheetHeader
          title={`Add to ${name}`}
          description="Select one or more presets. They’ll appear in the order you select them."
        />
        <SheetBody>
          {error}
          {bank && (
            <div className="grid gap-1">
              <Label as="span">Preset source</Label>
              <Select
                disabled={saving}
                value={source}
                onValueChange={(next) => {
                  setSource(next);
                  setQuery('');
                }}
              >
                <SelectTrigger aria-label="Preset source">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="mine">Mine</SelectItem>
                  <SelectItem value="oxidal">Oxidal</SelectItem>
                  <SelectItem value="tone3000">TONE3000</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
          <input
            type="search"
            aria-label="Find a preset"
            placeholder="Find a preset…"
            value={query}
            onChange={(ev) => setQuery(ev.target.value)}
            className="min-h-touch rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          />
          {showChains &&
            (loadingChains ? (
              <Caption role="status">Reading TONE3000 presets…</Caption>
            ) : (
              chainError && (
                <div className="flex flex-wrap items-center gap-2">
                  <Caption
                    role="status"
                    className="min-w-0 flex-1 [overflow-wrap:anywhere]"
                  >
                    {chainError}
                  </Caption>
                  {onRetryChains && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={disabled}
                      onClick={onRetryChains}
                    >
                      Retry
                    </Button>
                  )}
                </div>
              )
            ))}
          <ul aria-label="Presets" className="m-0 grid list-none p-0">
            {matches.map((p) => {
              const order = picked.indexOf(p.id);
              return (
                <li
                  key={p.id}
                  className="flex min-h-touch items-center gap-2 border-b border-border last:border-b-0"
                >
                  <Checkbox
                    id={`pick-${p.id}`}
                    checked={order >= 0}
                    disabled={
                      saving || (bank && !!p.disabledReason && order < 0)
                    }
                    onCheckedChange={(on) =>
                      setPicked((all) =>
                        on ? [...all, p.id] : all.filter((x) => x !== p.id),
                      )
                    }
                  />
                  <label
                    htmlFor={`pick-${p.id}`}
                    className="flex min-w-0 flex-1 items-center justify-between gap-2 py-2 text-sm font-medium [overflow-wrap:anywhere]"
                  >
                    <span>
                      <span>{p.name}</span>
                      {p.detail && (
                        <span className="block text-xs font-normal text-muted-foreground">
                          {p.detail}
                        </span>
                      )}
                      {bank && p.disabledReason && (
                        <span className="block text-xs font-normal text-muted-foreground">
                          {p.disabledReason}
                        </span>
                      )}
                    </span>
                    {order >= 0 && (
                      <Badge size="sm" tone="selected">
                        {count + order + 1}
                      </Badge>
                    )}
                  </label>
                </li>
              );
            })}
          </ul>
          {available.length > 0 && !matches.length && (
            <Caption role="status">
              No matching presets. Try another name.
            </Caption>
          )}
          {!available.length &&
            !(showChains && (loadingChains || chainError)) && (
              <Caption>
                {!bank
                  ? 'There are no presets available to add.'
                  : source === 'tone3000'
                    ? 'No TONE3000 presets to add. Import a preset in the TONE3000 tab.'
                    : 'No more presets to add from this source. Try another preset source.'}
              </Caption>
            )}
        </SheetBody>
        <SheetFooter>
          {creates > 0 && (
            <Caption role="status" className="w-full">
              {creates} new {creates === 1 ? 'rig' : 'rigs'} will be saved in
              Mine. Originals stay unchanged.
            </Caption>
          )}
          <Button variant="outline" disabled={saving} onClick={() => onClose()}>
            Cancel
          </Button>
          <Button
            disabled={
              disabled ||
              !picked.length ||
              selected.some((p) => !p || (bank && p.disabledReason))
            }
            onClick={() => void onAdd(picked)}
          >
            {saving
              ? 'Adding presets…'
              : `${creates ? 'Create and add' : 'Add'}${picked.length ? ' ' + picked.length : ''} to the ${destination}`}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
