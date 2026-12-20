import { type ReactNode, useState } from 'react';

import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Checkbox } from '../components/ui/checkbox';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetFooter,
  SheetHeader,
} from '../components/ui/sheet';
import { Caption } from '../components/ui/text';

/** Mounted for one selection. Cancelling clears the search and selection order. */
export function PresetPicker({
  name,
  destination,
  count,
  presets,
  disabled,
  error,
  onClose,
  onAdd,
}: {
  name: string;
  destination: 'set' | 'bank';
  count: number;
  presets: { id: string; name: string; detail?: string }[];
  disabled: boolean;
  error?: ReactNode;
  onClose: () => void;
  onAdd: (ids: string[]) => Promise<void>;
}) {
  const [picked, setPicked] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const find = query.trim().toLowerCase();
  const matches = presets.filter(
    (preset) =>
      preset.name.toLowerCase().includes(find) ||
      preset.detail?.toLowerCase().includes(find),
  );
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
      >
        <SheetHeader
          title={`Add to ${name}`}
          description="Select one or more presets. They’ll appear in the order you select them."
        />
        <SheetBody>
          {error}
          <input
            type="search"
            aria-label="Find a preset"
            placeholder="Find a preset…"
            value={query}
            onChange={(ev) => setQuery(ev.target.value)}
            className="min-h-touch rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          />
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
          {presets.length > 0 && !matches.length && (
            <Caption role="status">
              No matching presets. Try another name.
            </Caption>
          )}
          {!presets.length && (
            <Caption>
              {destination === 'bank'
                ? 'No more saved rigs to add. Create a preset in Mine or add a sound from its details.'
                : 'There are no presets available to add.'}
            </Caption>
          )}
        </SheetBody>
        <SheetFooter>
          <Button variant="outline" onClick={() => onClose()}>
            Cancel
          </Button>
          <Button
            disabled={
              disabled ||
              !picked.length ||
              picked.some((id) => !presets.some((p) => p.id === id))
            }
            onClick={() => void onAdd(picked)}
          >
            Add {picked.length || ''} to the {destination}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
