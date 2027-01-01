// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { type ReactNode, useEffect, useRef, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import { ActionRow } from '@oxidal/design-system/components/form-layout';
import {
  Segment,
  SegmentedControl,
} from '@oxidal/design-system/components/segmented';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@oxidal/design-system/components/select';
import { Label } from '@oxidal/design-system/components/text';
import { autoDiscard } from '@oxidal/design-system/lib/rig-preferences';
import { EntryTempo } from '@oxidal/design-system/patterns/metronome';
import {
  type Choice,
  SetListEditor,
  type WaitingRow,
} from '@oxidal/design-system/widgets/set-list-editor';

import { AdjustmentDialog } from '../../AdjustmentDialog';
import {
  chordSheets,
  type LibraryCatalog,
  libraryCatalog,
  mediaLibrary,
  type OccurrenceEdit,
  practiceTiming,
  presetVersions,
  recallOccurrence,
  rigDocument,
  type SetOrder,
  setOrder,
  songView,
} from '../../api';
import { CueEntryBacking } from '../../components/media/SongLinkControls';
import { errorDetails, friendlyError } from '../../lib/friendlyError';
import { setReturnTarget, useSessionState } from '../../lib/sessionState';
import { readScenes } from '../../sceneFormat';
import { songOfEntry } from '../practice/practiseSong';
import { usePractise } from '../practice/usePractise';
import { GetTonesDialog } from './oxidal/GetTonesDialog';
import { cardState } from './oxidal/oxidalSounds.model';
import { useOxidalSounds } from './oxidal/useOxidalSounds';
import { RehearsalReport } from './RehearsalReport';
import { dropWaiting } from './setList';

type Row = SetOrder['entries'][number];
type Settings = Row['entry']['settings'];
const none = 'none:';
const presetKey = (preset: Pick<Row['entry']['preset'], 'kind' | 'id'>) =>
  `${preset.kind}:${preset.id}`;

function ChoiceField({
  label,
  value,
  choices,
  empty,
  segmented = false,
  onChange,
}: {
  label: string;
  value?: string | null;
  choices: Choice[];
  empty: string;
  segmented?: boolean;
  onChange: (value: string | null) => void;
}) {
  const options = [{ id: none, label: empty }, ...choices];
  if (value && !choices.some((c) => c.id === value))
    options.push({ id: value, label: `Unavailable · ${value}` });
  const choose = (next: string) => onChange(next === none ? null : next);
  return (
    <div className="grid gap-1">
      <Label as="span">{label}</Label>
      {segmented && options.length <= 5 ? (
        <SegmentedControl
          aria-label={label}
          className="flex-wrap"
          value={value ?? none}
          onValueChange={choose}
        >
          {options.map((option) => (
            <Segment
              key={option.id}
              value={option.id}
              className="whitespace-normal"
            >
              {option.label}
            </Segment>
          ))}
        </SegmentedControl>
      ) : (
        <Select value={value ?? none} onValueChange={choose}>
          <SelectTrigger aria-label={label}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {options.map((option) => (
              <SelectItem key={option.id} value={option.id}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </div>
  );
}

async function readSheets() {
  const all: Choice[] = [];
  let after: string | undefined;
  do {
    const page = await chordSheets(after);
    all.push(
      ...page.sheets.map((sheet) => ({ id: sheet.id, label: sheet.title })),
    );
    after = page.next ?? undefined;
  } while (after);
  return all;
}

async function readTracks() {
  const { assets } = await mediaLibrary();
  return assets
    .filter((asset) => asset.kind === 'backing')
    .map((asset) => ({ id: asset.id, label: asset.title }));
}

async function startingScenes(content: string) {
  const { manifest } = await rigDocument(content);
  return (
    readScenes<{ scenes: { id: string; name: string }[] }>(
      manifest,
    )?.scenes.map((scene) => ({ id: scene.id, label: scene.name })) ?? []
  );
}

function EntryEditor({
  row,
  form,
  disabled,
  tracks,
  sheets,
  onSave,
}: {
  row: Row;
  form: string;
  disabled: boolean;
  tracks: Choice[];
  sheets: Choice[];
  onSave: (settings: Settings, original: Settings) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState(row.entry.settings);
  const [original] = useState(row.entry.settings);
  const [family, setFamily] =
    useState<Awaited<ReturnType<typeof presetVersions>>>();
  const [scenes, setScenes] = useState<Choice[]>([]);
  const [mixes, setMixes] = useState<Choice[]>([]);
  const [error, setError] = useState('');
  /** The tempo Oxidal heard in the track, once it was analysed. */
  const [found, setFound] = useState<{ track: string; bpm: number }>();
  const { kind, id } = row.entry.preset;
  useEffect(() => {
    let active = true;
    void presetVersions(kind, id).then(
      (versions) => {
        if (active) setFamily(versions);
      },
      (cause: unknown) => {
        if (active) setError(friendlyError(cause, 'read set entry versions'));
      },
    );
    return () => {
      active = false;
    };
  }, [kind, id]);
  const content = family?.preset.versions.find(
    (v) => v.id === (draft.version ?? family.preset.default_version),
  )?.content;
  useEffect(() => {
    let active = true;
    if (content && kind === 'rig')
      void startingScenes(content)
        .then((choices) => {
          if (active) setScenes(choices);
        })
        .catch((e) => {
          if (active) setError(friendlyError(e, 'read starting scenes'));
        });
    return () => {
      active = false;
    };
  }, [content, kind]);
  useEffect(() => {
    let active = true;
    if (draft.track)
      void songView(draft.track)
        .then((s) => {
          if (active)
            setMixes(s.mixes.map((m) => ({ id: m.id, label: m.title })));
        })
        .catch(() => {
          if (active) setMixes([]);
        });
    return () => {
      active = false;
    };
  }, [draft.track]);
  useEffect(() => {
    const { track } = draft;
    let active = true;
    if (track)
      void practiceTiming(track)
        .then((timing) => {
          const bpm = timing?.bpm && Math.round(timing.bpm * 10) / 10;
          if (active && bpm && bpm >= 40 && bpm <= 240)
            setFound({ track, bpm });
        })
        .catch(() => {
          // Only a suggestion; the song's tempo can be typed.
        });
    return () => {
      active = false;
    };
    // The track alone decides what was heard.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.track]);
  const { tempo } = draft;
  return (
    <form
      id={form}
      onSubmit={(event) => {
        event.preventDefault();
        if (!disabled && family) void onSave(draft, original);
      }}
    >
      <fieldset disabled={disabled || !family} className="grid gap-2">
        <ChoiceField
          label="Version"
          value={draft.version}
          choices={
            family?.preset.versions.map(({ id, name }) => ({
              id,
              label: name,
            })) ?? []
          }
          empty="Follow default"
          segmented
          onChange={(version) => {
            const next = family?.preset.versions.find(
              (v) => v.id === (version ?? family.preset.default_version),
            )?.content;
            if (next !== content) setScenes([]);
            setDraft({
              ...draft,
              version,
              scene: next === content ? draft.scene : null,
            });
          }}
        />
        {kind === 'rig' && (
          <ChoiceField
            label="Starts on scene"
            value={draft.scene}
            choices={scenes}
            empty="Preset starting scene"
            segmented
            onChange={(scene) => setDraft({ ...draft, scene })}
          />
        )}
        <ChoiceField
          label="Backing track"
          value={draft.track}
          choices={tracks}
          empty="None"
          onChange={(track) => {
            setMixes([]);
            setDraft({ ...draft, track, mix: null, own_media: true });
          }}
        />
        {draft.track && (
          <ChoiceField
            label="Saved mix"
            value={draft.mix}
            choices={mixes}
            empty="Original track"
            onChange={(mix) => setDraft({ ...draft, mix, own_media: true })}
          />
        )}
        <ChoiceField
          label="Chord sheet"
          value={draft.sheet}
          choices={sheets}
          empty="None"
          onChange={(sheet) => setDraft({ ...draft, sheet, own_media: true })}
        />
        <EntryTempo
          bpm={tempo ? tempo.bpm_tenths / 10 : null}
          meter={tempo ? `${tempo.beats}/${tempo.unit}` : '4/4'}
          countIn={(tempo?.count_in_bars ?? 0) as 0 | 1 | 2}
          found={found?.track === draft.track ? found?.bpm : null}
          onChange={({ bpm, meter, countIn }) => {
            const [beats, unit] = meter.split('/').map(Number);
            setDraft({
              ...draft,
              tempo:
                bpm == null
                  ? undefined
                  : {
                      bpm_tenths: Math.round(bpm * 10),
                      beats: beats!,
                      unit: unit!,
                      count_in_bars: countIn,
                    },
            });
          }}
        />
      </fieldset>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

export function SetOrderList({
  catalog,
  connected,
  onChanged,
  onReady,
  onPlay,
  onOpenRig,
  menu,
  onAddStarter,
  notice,
}: {
  catalog: LibraryCatalog;
  connected: boolean;
  onChanged: () => void;
  onReady: (ready: boolean) => void;
  onPlay: () => void;
  /** Show the Rig itself, for practice. */
  onOpenRig: () => void;
  /** The ⋯ menu items; `check` opens the rehearsal check. */
  menu: (check?: () => void) => ReactNode;
  onAddStarter: () => void;
  /** What the last action did, shown under the list. */
  notice?: ReactNode;
}) {
  const unit = useOxidalSounds({ connected, onChanged, onOpenRig: onPlay });
  const [tones, setTones] = useState<string | null>(null);
  const [signIn, setSignIn] = useSessionState<string | null>(
    'oxidal-sounds-signin',
    null,
  );
  const [checking, setChecking] = useState(false);
  const tried = useRef(new Set<string>());
  const [order, setState] = useState<SetOrder>();
  const [tracks, setTracks] = useState<Choice[]>([]);
  const [sheets, setSheets] = useState<Choice[]>([]);
  const [versionNames, setVersionNames] = useState<Record<string, string>>({});
  const [sceneNames, setSceneNames] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [reloading, setReloading] = useState(false);
  const lock = useRef(false);
  const generation = useRef(0);
  useEffect(() => {
    if (!connected) return;
    let active = true;
    void readTracks().then(
      (choices) => {
        if (active) setTracks(choices);
      },
      () => {
        if (active) setError('Backing tracks could not be read.');
      },
    );
    void readSheets().then(
      (choices) => {
        if (active) setSheets(choices);
      },
      () => {
        if (active) setError('Chord sheets could not be read.');
      },
    );
    return () => {
      active = false;
    };
  }, [reload, connected]);
  const revision = catalog.revision;
  useEffect(() => {
    if (!connected) return;
    const request = ++generation.current;
    let active = true;
    const current = () => active && request === generation.current;
    void Promise.resolve()
      .then(() => setOrder())
      .then((result) => {
        if (current()) {
          setState(result);
          onReady(true);
        }
      })
      .catch((e) => {
        if (current()) {
          onReady(false);
          setError(friendlyError(e, 'read the performance order'));
        }
      })
      .finally(() => {
        if (current()) setReloading(false);
      });
    return () => {
      active = false;
    };
  }, [revision, onReady, connected, reload]);
  useEffect(() => {
    let active = true;
    // Only resolve labels the rows use. The editor always reads the selected version's choices.
    const versions = new Map<string, Row>();
    const documents = new Set<string>();
    for (const row of order?.entries ?? []) {
      if (row.entry.settings.version)
        versions.set(presetKey(row.entry.preset), row);
      if (row.entry.settings.scene && row.entry.preset.kind === 'rig')
        documents.add(row.content);
    }
    for (const [key, { entry }] of versions) {
      void presetVersions(entry.preset.kind, entry.preset.id).then(
        ({ preset }) => {
          if (active)
            setVersionNames((names) => ({
              ...names,
              ...Object.fromEntries(
                preset.versions.map(({ id, name }) => [`${key}:${id}`, name]),
              ),
            }));
        },
        () => {},
      );
    }
    for (const content of documents) {
      void startingScenes(content).then(
        (choices) => {
          if (active)
            setSceneNames((names) => ({
              ...names,
              ...Object.fromEntries(
                choices.map(({ id, label }) => [`${content}:${id}`, label]),
              ),
            }));
        },
        () => {},
      );
    }
    return () => {
      active = false;
    };
  }, [order]);

  const available = catalog.items.filter(
    (item) =>
      !item.archived &&
      !item.superseded &&
      !item.in_set_list &&
      ((item.kind === 'rig' && item.origin === 'oxidal_example') ||
        ((item.kind === 'rig' || item.kind === 'owned') &&
          (item.origin ?? 'mine') === 'mine')),
  );
  async function run(what: string, work: () => Promise<void>) {
    if (!order || reloading || lock.current || !connected) return false;
    lock.current = true;
    generation.current++;
    setBusy(true);
    setError('');
    try {
      await work();
      return true;
    } catch (cause) {
      setError(friendlyError(cause, what));
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function act(id: string, action: OccurrenceEdit['action']) {
    return run('update the set list', async () => {
      const updated = await setOrder({
        expected_revision: order!.revision,
        entry: id,
        action,
      });
      setState(updated);
      onChanged();
    });
  }
  const practice = usePractise(onOpenRig);
  /** The entry that waits for a yes: the playing preset has unsaved edits. */
  const [leaving, setLeaving] = useState<string | null>(null);
  function play(id: string, discard = autoDiscard()) {
    setLeaving(null);
    void run('play this set entry', async () => {
      try {
        await recallOccurrence(id, order!.revision, discard);
      } catch (cause) {
        // The rig is not on this page, so the device says what would be lost.
        if (discard || !/unsaved changes/.test(errorDetails(cause)))
          throw cause;
        setLeaving(id);
        return;
      }
      onPlay();
    });
  }
  // What each waiting sound still needs, from what this unit has now.
  const waitingItems = (order?.waiting ?? []).map((w) => {
    const item = unit.items.find((i) => i.recipe?.id === w.sound);
    return { w, item, state: item ? cardState(item, unit.facts) : null };
  });
  const waitingRows: WaitingRow[] = waitingItems.map(({ w, item, state }) => ({
    key: w.sound,
    name: w.name,
    caption: item?.recipe?.genres.join(' · '),
    slot: w.slot,
    state:
      state?.kind === 'pack'
        ? 'needs-pack'
        : state?.kind === 'tone' ||
            state?.kind === 'signed-out' ||
            state?.kind === 'unavailable'
          ? 'needs-tones'
          : 'getting-ready',
  }));
  const tonesItem =
    unit.items.find((i) => i.key === tones) ??
    (unit.facts.ready && unit.facts.signedIn === true
      ? unit.items.find((i) => i.key === signIn)
      : undefined);
  // A waiting sound that has everything it needs is saved here, once, so it
  // joins the play order without another step.
  useEffect(() => {
    if (!connected || unit.busy || tonesItem) return;
    const next = waitingItems.find(
      ({ item, state }) =>
        item && state?.kind === 'build' && !tried.current.has(item.key),
    )?.item;
    if (!next) return;
    tried.current.add(next.key);
    void unit.build(next);
    // waitingItems follows order, unit.items and unit.facts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order, unit.items, unit.facts, unit.busy, connected, tonesItem]);
  function fix(sound: string) {
    const found = waitingItems.find(({ w }) => w.sound === sound);
    const state = found?.state;
    if (!found?.item || !state) return;
    if (state.kind === 'pack') void unit.installPacks(state.packs);
    else if (state.kind === 'signed-out') {
      setSignIn(found.item.key);
      setReturnTarget({ hash: '#library/setlist', label: 'Set list' });
      window.location.hash = 'settings/accounts';
    } else setTones(found.item.key);
  }
  const failure = error && (
    <div role="alert" className="grid gap-2">
      {error}
      <Button
        variant="outline"
        disabled={busy || reloading || !connected}
        onClick={() => {
          setError('');
          setReloading(true);
          onChanged();
          setReload((count) => count + 1);
        }}
      >
        Reload set list
      </Button>
    </div>
  );
  if (!order) return failure || null;
  return (
    <div className="space-y-3">
      <SetListEditor
        name="Set list"
        quietName
        entries={order.entries.map(({ entry, name, content }) => {
          const { version, scene, track, sheet } = entry.settings;
          const preset = presetKey(entry.preset);
          return {
            key: entry.id,
            preset,
            name,
            version: version
              ? (versionNames[`${preset}:${version}`] ?? 'Named')
              : 'Default',
            scene: scene
              ? (sceneNames[`${content}:${scene}`] ?? 'Chosen scene')
              : '',
            track: track ?? undefined,
            sheet: sheet ?? undefined,
          };
        })}
        presets={available.map((item) => ({
          id: presetKey(item),
          name: item.name,
          versions: [],
          scenes: [],
        }))}
        tracks={tracks}
        sheets={sheets}
        disabled={!connected || busy || reloading || practice.busy}
        error={failure}
        onPlay={() => play(order.entries[0]!.entry.id)}
        onPlayFrom={(id) => play(id)}
        onPractise={(id) => {
          const row = order.entries.find((r) => r.entry.id === id);
          if (row) void practice.practise(songOfEntry(row, order.revision));
        }}
        waiting={waitingRows}
        onFix={fix}
        onDropWaiting={(sound) =>
          void run('take this sound out of the set list', async () => {
            await dropWaiting(sound);
            onChanged();
            setState(await setOrder());
          })
        }
        menu={menu(() => setChecking(true))}
        starter={{ count: 16, onAdd: onAddStarter }}
        actions={{
          add: (ids) =>
            run('add presets to the set list', async () => {
              const entries = ids.map((id) => {
                const item = available.find(
                  (choice) => presetKey(choice) === id,
                );
                if (!item) throw new Error('A selected preset is unavailable.');
                return { kind: item.kind, id: item.id };
              });
              await libraryCatalog({
                expected_revision: order.revision,
                action: { kind: 'append_set', entries },
              });
              onChanged();
              setState(await setOrder());
            }),
          move: (id, before) => void act(id, { kind: 'place', before }),
          repeat: (id) =>
            void act(id, { kind: 'repeat', new_id: crypto.randomUUID() }),
          remove: (id) => act(id, { kind: 'remove' }),
          details: (id, form, close) => {
            const row = order.entries.find(
              (candidate) => candidate.entry.id === id,
            )!;
            return (
              <>
                <EntryEditor
                  key={id}
                  row={row}
                  form={form}
                  tracks={tracks}
                  sheets={sheets}
                  disabled={busy || reloading || !connected}
                  onSave={async (settings, original) => {
                    if (
                      JSON.stringify(row.entry.settings) !==
                      JSON.stringify(original)
                    ) {
                      setError(
                        'This set entry changed. Close it and open it again before editing.',
                      );
                      return false;
                    }
                    if (JSON.stringify(settings) === JSON.stringify(original)) {
                      close();
                      return true;
                    }
                    if (!(await act(id, { kind: 'change', settings })))
                      return false;
                    close();
                    return true;
                  }}
                />
                <CueEntryBacking
                  row={row}
                  disabled={!connected || busy || reloading}
                />
              </>
            );
          },
        }}
      />
      {practice.busy && (
        <p role="status" className="text-sm text-muted-foreground">
          Getting the song ready…
        </p>
      )}
      {practice.error && <p role="alert">{practice.error}</p>}
      {practice.dialog}
      {unit.progress && (
        <p role="status" className="text-sm text-muted-foreground">
          {unit.progress.label}…
        </p>
      )}
      {unit.error && <p role="alert">{unit.error}</p>}
      {(unit.notice || notice) && (
        <p role="status" className="text-sm text-muted-foreground">
          {unit.notice || notice}
        </p>
      )}
      {checking && (
        <RehearsalReport
          revision={order.revision}
          start
          onClose={() => setChecking(false)}
        />
      )}
      {leaving && (
        <AdjustmentDialog
          title="Discard unsaved changes?"
          onCancel={() => setLeaving(null)}
        >
          <p>
            The preset that is playing has unsaved changes. Opening{' '}
            {order.entries.find((row) => row.entry.id === leaving)?.name ??
              'this entry'}{' '}
            will discard them. To keep them, save the preset in the Rig first.
          </p>
          <ActionRow>
            <Button variant="outline" onClick={() => setLeaving(null)}>
              Keep playing
            </Button>
            <Button onClick={() => play(leaving, true)}>
              Discard and open
            </Button>
          </ActionRow>
        </AdjustmentDialog>
      )}
      {tonesItem && (
        <GetTonesDialog
          item={tonesItem}
          unit={unit}
          onClose={() => {
            setTones(null);
            setSignIn(null);
          }}
        />
      )}
    </div>
  );
}
