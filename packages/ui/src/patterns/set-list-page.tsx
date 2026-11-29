import { DotsThree, Play, Plus } from '@phosphor-icons/react';

import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../components/ui/dropdown-menu';
import { List, ListRow } from '../components/ui/list-row';
import { EmptyState } from '../components/ui/states';
import { Caption, Title } from '../components/ui/text';

/** What a set list entry needs before it can play. */
export type SetListEntryState = 'ready' | 'needs-tones' | 'needs-pack';

export type SetListEntry = {
  id: string;
  name: string;
  /** The genre or what it is for, in a few words. */
  caption?: string;
  state: SetListEntryState;
};

const STATE_TEXT: Record<SetListEntryState, string> = {
  ready: 'Ready',
  'needs-tones': 'Needs tones',
  'needs-pack': 'Needs an effect pack',
};

/**
 * The Set list page, redrawn.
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
 *   its own row. It takes a place in the play order once it is ready.
 */
export function SetListPage({
  entries,
  onAddStarter,
  onAddPresets,
  onPlaySet,
  onPlayEntry,
  onFix,
  starterCount = 16,
}: {
  entries: SetListEntry[];
  onAddStarter: () => void;
  onAddPresets: () => void;
  onPlaySet: () => void;
  onPlayEntry: (entry: SetListEntry) => void;
  /** Get tones or install the pack, for a sound that is not ready. */
  onFix: (entry: SetListEntry) => void;
  starterCount?: number;
}) {
  const ready = entries.filter((e) => e.state === 'ready');
  const waiting = entries.length - ready.length;
  return (
    <section aria-label="Set list" className="grid gap-4">
      <header className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
        <div className="grid min-w-0 flex-1 gap-0.5">
          <Title as="h2" size="md">
            Set list
          </Title>
          <Caption className="text-xs">
            {entries.length
              ? `${entries.length} ${entries.length === 1 ? 'sound' : 'sounds'} · ${ready.length} ready`
              : 'The order your footswitch and MIDI program changes step through.'}
          </Caption>
        </div>
        {entries.length > 0 && (
          <>
            <Button variant="outline" onClick={onAddPresets}>
              <Plus aria-hidden="true" /> Add presets
            </Button>
            <Button disabled={!ready.length} onClick={onPlaySet}>
              <Play aria-hidden="true" weight="fill" /> Play this set
            </Button>
          </>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              size="icon"
              aria-label="More set list actions"
            >
              <DotsThree aria-hidden="true" weight="bold" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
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
            <DropdownMenuItem>Download backup</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      {entries.length === 0 ? (
        <EmptyState
          title="Your set list is empty"
          action={
            <span className="flex flex-wrap justify-center gap-2">
              <Button onClick={onAddStarter}>
                <Plus aria-hidden="true" /> Add the starter set list
              </Button>
              <Button variant="outline" onClick={onAddPresets}>
                Add presets
              </Button>
            </span>
          }
        >
          The starter set list is {starterCount} sounds, one per core genre. It
          adds all of them. Each one needs its TONE3000 tones, and some need
          effect packs, before it can play; the list shows which.
        </EmptyState>
      ) : (
        <>
          {waiting > 0 && (
            <Caption role="status" className="text-sm">
              {waiting} {waiting === 1 ? 'sound is' : 'sounds are'} waiting for
              tones or packs. Fix one from its row; it joins the play order when
              it is ready.
            </Caption>
          )}
          <List aria-label="Set list entries">
            {entries.map((entry) => {
              const isReady = entry.state === 'ready';
              return (
                <ListRow
                  key={entry.id}
                  className={isReady ? undefined : 'opacity-90'}
                  leading={
                    <span
                      aria-hidden="true"
                      className={
                        isReady
                          ? 'grid size-7 place-items-center rounded-full border border-foreground text-xs font-semibold'
                          : 'grid size-7 place-items-center rounded-full border border-dashed border-border text-xs text-muted-foreground'
                      }
                    >
                      {isReady ? ready.indexOf(entry) + 1 : '–'}
                    </span>
                  }
                  title={entry.name}
                  caption={entry.caption}
                  trailing={
                    <>
                      <Badge size="sm" tone={isReady ? 'neutral' : 'warning'}>
                        {STATE_TEXT[entry.state]}
                      </Badge>
                      {isReady ? (
                        <Button
                          size="sm"
                          variant="outline"
                          aria-label={`Play ${entry.name}`}
                          onClick={() => onPlayEntry(entry)}
                        >
                          <Play aria-hidden="true" /> Play
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          aria-label={`${entry.state === 'needs-pack' ? 'Install pack' : 'Get tones'} for ${entry.name}`}
                          onClick={() => onFix(entry)}
                        >
                          {entry.state === 'needs-pack'
                            ? 'Install pack'
                            : 'Get tones'}
                        </Button>
                      )}
                    </>
                  }
                />
              );
            })}
          </List>
        </>
      )}
    </section>
  );
}
