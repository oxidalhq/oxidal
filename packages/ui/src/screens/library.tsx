// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  ArrowsClockwise,
  CloudArrowDown,
  Copy,
  Cube,
  DownloadSimple,
  FilePlus,
  ListPlus,
  Microphone,
  MusicNotes,
  PencilSimple,
  Play,
  Plus,
  Queue,
  Scissors,
  SlidersHorizontal,
  Trash,
  UploadSimple,
} from '@phosphor-icons/react';
import { type ComponentProps, useState } from 'react';

import { Button } from '../components/ui/button';
import { useConfirm } from '../components/ui/confirm';
import { Segment, SegmentedControl } from '../components/ui/segmented';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetHeader,
} from '../components/ui/sheet';
import { PageHeading } from '../patterns/app-shell';
import { BankPlanning, EstimateNotice } from '../patterns/bank-planning';
import { BankPreparation } from '../patterns/bank-preparation';
import { BankTools } from '../patterns/bank-tools';
import { GaplessManager } from '../patterns/gapless-manager';
import { type LibraryItem, LibraryList } from '../patterns/library-list';
import { LIBRARY_SECTIONS } from '../patterns/library-sections';
import { ModelBrowser } from '../patterns/model-browser';
import { DeviceFilesDemo } from '../patterns/model-browser.demo';
import {
  PresetCovers,
  type PresetSource,
  PresetSourceTabs,
} from '../patterns/preset-covers';
import { SoundBrowser } from '../patterns/sound-browser';
import { SOUNDS as OXIDAL_SOUNDS } from '../patterns/sound-browser.data';
import { StemWorkspaceDemo } from '../patterns/stem-workspace.demo';
import { useModelDownloads, useToneSelect } from '../patterns/swap.demo';
import { MODELS } from '../patterns/swap.fixtures';
import { Workspace } from '../patterns/workspace';
import { CaptureSceneSheet } from './capture-scene-sheet';
import {
  DI,
  PRESETS,
  STARTING_FAVOURITES,
  STEM_SONGS,
  TRACKS,
  withUsage,
} from './fixtures';
import { SetListSection } from './set-list-section';
import { Songbook } from './songbook';
import { useCaptureScenes } from './use-capture-scenes';

/** Library › TONE3000: the same search the rig's Change sheet uses. */
/** The TONE3000 plugin's factory presets and two the player imported. */
const TONE3000_PRESETS = [
  'Ampeg Bass Drive',
  'Bogner Fullstack',
  'Dumble Spread',
  'Marshall Bluesbreaker',
  'Matchless Crunch',
  'Mesa Pitch Shift',
  'Stereo Crunch Verb',
  'Stereo Fuzz',
  'For the Love of God',
  'Psychosocial',
].map((name, i) => ({
  id: `t${i}`,
  name,
  factory: i < 8,
  caption: `${i < 8 ? 10 : 4} blocks · 3 with artwork`,
  pictures: ['Amp', 'Cab', 'Pedal'].map((title, n) => ({
    src: n % 2 ? '/examples/plugin-art.svg' : '/examples/amp-head.svg',
    title,
  })),
}));

function Tone3000Section() {
  const store = useModelDownloads(MODELS);
  const toneSelect = useToneSelect(store, { purpose: 'keep' });
  const [playing, setPlaying] = useState<string | null>(null);
  const [tab, setTab] = useState<'browse' | 'imported'>('browse');
  const [source, setSource] = useState<PresetSource>('all');
  const shown = TONE3000_PRESETS.filter(
    (p) => source === 'all' || (source === 'factory') === p.factory,
  );
  return (
    <div className="grid min-w-0 gap-4">
      <SegmentedControl
        size="sm"
        aria-label="TONE3000"
        value={tab}
        onValueChange={(value) => setTab(value as 'browse' | 'imported')}
        className="justify-self-start"
      >
        <Segment value="browse">Browse TONE3000</Segment>
        <Segment value="imported">
          Imported presets ({TONE3000_PRESETS.length})
        </Segment>
      </SegmentedControl>
      {tab === 'browse' ? (
        <ModelBrowser
          models={store.models}
          only="tone3000"
          beside
          playing={playing}
          downloads={store.downloads}
          catalogue={store.catalogue}
          select={toneSelect}
          onTry={(m) => setPlaying(m.id)}
          onPlay={(m) => setPlaying(m.id)}
          onGet={store.onGet}
        />
      ) : (
        <>
          <PresetSourceTabs
            value={source}
            onChange={setSource}
            factoryLabel="TONE3000 factory"
            counts={{
              all: TONE3000_PRESETS.length,
              factory: TONE3000_PRESETS.filter((p) => p.factory).length,
              imported: TONE3000_PRESETS.filter((p) => !p.factory).length,
            }}
          />
          <PresetCovers
            label="TONE3000 presets"
            covers={shown.map((p) => ({ ...p, playing: p.id === playing }))}
            onOpen={() => {}}
            onPlay={setPlaying}
          />
        </>
      )}
    </div>
  );
}

/** Tones and IRs as the app shows it: import and TONE3000 at the top, then
 * every capture and IR in one list filtered by gear and folder. */
function TonesSection() {
  return (
    <div className="grid min-w-0 gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline">
          <UploadSimple aria-hidden="true" /> Import…
        </Button>
        <Button variant="outline">
          <CloudArrowDown aria-hidden="true" /> Get from TONE3000
        </Button>
        <Button variant="ghost">
          <Cube aria-hidden="true" /> Build a rig from captures
        </Button>
      </div>
      <DeviceFilesDemo />
    </div>
  );
}

/**
 * Library: eight sections in one workspace, each built the way Oxidal sounds
 * is. Every row says what it is and its status and carries the one action
 * people come for; everything else sits in the details beside the list.
 */
export function Library({ section: initial = 'mine' }: { section?: string }) {
  const editor = useCaptureScenes();
  const [scene, selectScene] = useState<string | null>('b');
  const [section, setSection] = useState(initial);
  const [queries, setQueries] = useState<Record<string, string>>({});
  const query = queries[section] ?? '';
  const setQuery = (value: string) =>
    setQueries((old) => ({ ...old, [section]: value }));
  const [view, setView] = useState<'list' | 'artwork'>('list');
  const [selected, setSelected] = useState<string | null>('p1');
  const [mixing, setMixing] = useState<string | null>(null);
  const [favourites, setFavourites] = useState(STARTING_FAVOURITES);
  const favourite = (id: string, on: boolean) =>
    setFavourites((all) => {
      const next = new Set(all);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const use = (items: LibraryItem[]) => withUsage(items, favourites);
  const { ask, dialog } = useConfirm();
  const remove = (items: LibraryItem[]) => async (id: string) => {
    const item = items.find((i) => i.id === id);
    await ask({
      title: `Delete “${item?.title}”?`,
      body: 'This cannot be undone.',
      confirm: 'Delete',
      destructive: true,
    });
  };
  const common = {
    query,
    onQuery: setQuery,
    selected,
    onOpen: setSelected,
    onFavourite: favourite,
  };
  return (
    <>
      <CaptureSceneSheet
        editor={editor}
        active={scene}
        onSelect={selectScene}
      />
      <PageHeading title="Library" />
      <Workspace
        sections={LIBRARY_SECTIONS}
        current={section}
        onSelect={setSection}
        label="Library"
      >
        {section === 'mine' && (
          <LibraryList
            {...common}
            items={use(PRESETS)}
            detail={(item) =>
              item.id === 'p1' && (
                <Button
                  variant="outline"
                  onClick={() => editor.onOpenChange(true)}
                >
                  Edit scenes
                </Button>
              )
            }
            view={view}
            onView={setView}
            noun={['preset', 'presets']}
            primary={
              <Button>
                <Plus /> New preset
              </Button>
            }
            empty={{
              title: 'No presets yet',
              text: 'Create one with New preset, or start from Oxidal sounds.',
            }}
            mainAction={(item) =>
              item.badge?.text === 'Playing'
                ? null
                : { label: 'Load', icon: <Play />, run: () => {} }
            }
            actions={[
              { label: 'Add to set list', icon: <ListPlus />, run: () => {} },
              { label: 'Duplicate', icon: <Copy />, run: () => {} },
              { label: 'Rename', icon: <PencilSimple />, run: () => {} },
              { label: 'Download', icon: <DownloadSimple />, run: () => {} },
              {
                label: 'Delete…',
                icon: <Trash />,
                destructive: true,
                run: remove(PRESETS),
              },
            ]}
          />
        )}
        {section === 'oxidal' && (
          <SoundBrowser
            sounds={OXIDAL_SOUNDS}
            status={{ state: 'ready' }}
            onTry={() => {}}
            onSaveCopy={() => {}}
            onAddToSetList={() => {}}
            onGetTone={() => {}}
            onInstallPack={() => {}}
            onRetry={() => {}}
          />
        )}
        {section === 'tone3000' && <Tone3000Section />}
        {section === 'gapless' && <BankDemo />}
        {section === 'setlist' && <SetListSection />}
        {section === 'songbook' && <Songbook />}
        {section === 'tones' && <TonesSection />}
        {section === 'backing' && (
          <LibraryList
            {...common}
            items={use(TRACKS)}
            onPlay={() => {}}
            tile={<MusicNotes />}
            noun={['track', 'tracks']}
            primary={
              <Button variant="outline">
                <FilePlus /> Import…
              </Button>
            }
            empty={{
              title: 'No backing tracks yet',
              text: 'Import a WAV or MP3 to play over your rig.',
            }}
            mainAction={(item) =>
              item.playable
                ? { label: 'Cue', icon: <Queue />, run: () => {} }
                : null
            }
            actions={[
              {
                label: 'Open mixer',
                icon: <SlidersHorizontal />,
                run: setMixing,
              },
              { label: 'Split into stems…', icon: <Scissors />, run: () => {} },
              { label: 'Rename', icon: <PencilSimple />, run: () => {} },
              {
                label: 'Delete…',
                icon: <Trash />,
                destructive: true,
                run: remove(TRACKS),
              },
            ]}
          />
        )}
        {section === 'stems' && (
          <LibraryList
            {...common}
            items={use(STEM_SONGS)}
            onPlay={() => {}}
            tile={<SlidersHorizontal />}
            noun={['song', 'songs']}
            primary={
              <>
                <Button>
                  <Scissors /> Split a track…
                </Button>
                <Button variant="outline">
                  <FilePlus /> Import stems…
                </Button>
              </>
            }
            empty={{
              title: 'No songs with stems yet',
              text: 'Split one of your backing tracks, or import stems exported from another app.',
            }}
            mainAction={() => ({
              label: 'Open mixer',
              icon: <SlidersHorizontal />,
              run: setMixing,
            })}
            actions={[
              {
                label: 'Download stems',
                icon: <DownloadSimple />,
                run: () => {},
              },
              {
                label: 'Delete…',
                icon: <Trash />,
                destructive: true,
                run: remove(STEM_SONGS),
              },
            ]}
          />
        )}
        {section === 'di' && (
          <LibraryList
            {...common}
            items={use(DI)}
            onPlay={() => {}}
            tile={<Microphone />}
            noun={['recording', 'recordings']}
            primary={
              <Button>
                <Microphone /> Record DI
              </Button>
            }
            empty={{
              title: 'No DI recordings yet',
              text: 'Record your dry guitar and play it back through any rig.',
            }}
            mainAction={() => ({
              label: 'Reamp',
              icon: <ArrowsClockwise />,
              run: () => {},
            })}
            actions={[
              { label: 'Download', icon: <DownloadSimple />, run: () => {} },
              {
                label: 'Delete…',
                icon: <Trash />,
                destructive: true,
                run: remove(DI),
              },
            ]}
          />
        )}
      </Workspace>
      {dialog}
      <Sheet open={Boolean(mixing)} onOpenChange={(o) => !o && setMixing(null)}>
        <SheetContent
          onOpenChange={(o) => !o && setMixing(null)}
          className="md:w-[min(44rem,100vw)]"
        >
          <SheetHeader
            title="Stem mixer"
            description="Shape the mix while it plays, then save it as a backing track."
          />
          <SheetBody>{mixing && <StemWorkspaceDemo />}</SheetBody>
        </SheetContent>
      </Sheet>
    </>
  );
}

function BankDemo() {
  const [status, setStatus] = useState('');
  const saved: NonNullable<
    ComponentProps<typeof GaplessManager>['picker']
  >['presets'] = [
    { id: 'bright', name: 'Bright clean' },
    {
      id: 'crunch',
      name: 'Brown Crunch · 42f7001a',
      detail: 'Mine · Serial chain · 1 NAM block · 3 effects',
    },
    {
      id: 'crunch-stage',
      name: 'Brown Crunch · 9501f120',
      detail: 'Mine · 2 scenes · 2 NAM blocks · 4 effects',
    },
    { id: 'lead', name: 'Lead boost' },
    {
      id: 'my-drive',
      name: 'My drive',
      detail: 'Owned TONE3000 preset',
      createsRig: true,
    },
    ...OXIDAL_SOUNDS.slice(0, 2).map(({ id, name, scenes }) => ({
      id,
      name,
      detail: `${scenes.length} scenes`,
      source: 'oxidal' as const,
    })),
    ...TONE3000_PRESETS.map(({ id, name, caption }, index) => ({
      id,
      name,
      detail: caption,
      source: 'tone3000' as const,
      createsRig: true,
      disabledReason:
        index === 1 ? 'Download the missing capture first.' : undefined,
    })),
  ];
  const [whole, setWhole] = useState(false);
  const [library, setLibrary] = useState('');
  const [guide, setGuide] = useState(false);
  const [upcoming, setUpcoming] = useState<string[]>();
  const [entries, setEntries] = useState<
    ComponentProps<typeof GaplessManager>['entries']
  >([
    {
      id: 'blues',
      name: 'Beefy Blues Stack Dual',
      source: 'Oxidal sounds',
      state: 'playing',
      pinned: true,
      scenes: [
        { id: 'clean', name: 'Clean' },
        { id: 'lead', name: 'Lead' },
      ],
    },
    {
      id: 'blue',
      name: 'Blue Hammer',
      scene: 'lead',
      source: 'Oxidal sounds',
      state: 'ready',
      pinned: false,
      scenes: [
        { id: 'blues', name: 'Blues' },
        { id: 'lead', name: 'Lead' },
      ],
    },
    {
      id: 'ambient',
      name: 'My ambient rig',
      source: 'Mine',
      state: 'waiting',
      reason: 'In the next restart plan',
      pinned: false,
      scenes: [],
    },
    {
      id: 'metal',
      name: 'Friday rehearsal',
      source: 'Mine',
      state: 'failed',
      reason: 'Missing amp capture',
      pinned: false,
      scenes: [],
    },
  ]);
  return (
    <>
      <GaplessManager
        tools={
          <>
            <BankTools
              tools={[
                {
                  id: 'order',
                  label: 'What loads first',
                  content: (
                    <BankPlanning
                      whole={whole}
                      outside={
                        whole ? [{ id: 'atlas', name: 'All-Night Atlas' }] : []
                      }
                      library={library}
                      onLibrary={setLibrary}
                      readOrder={async () => ({
                        songs: ['blue', 'ambient'],
                        current: 'Slow Blues',
                      })}
                      disabled={false}
                      guide={guide}
                      onGuide={setGuide}
                      upcoming={upcoming}
                      onUpcoming={setUpcoming}
                      report={`${entries.filter((e) => e.state === 'waiting').length} not loaded · 5.33 ms per block · DSP p95 2.18 ms · 0 xruns`}
                    />
                  ),
                },
              ]}
            />
            {guide && <EstimateNotice block="capacity" />}
          </>
        }
        picker={{
          presets: saved.filter((r) => !entries.some((e) => e.id === r.id)),
          add: async (ids) => {
            setEntries([
              ...entries,
              ...ids.map((id) => ({
                id,
                name: saved.find((r) => r.id === id)!.name,
                source:
                  saved.find((r) => r.id === id)!.source === 'oxidal'
                    ? 'Oxidal sounds'
                    : 'Mine',
                state: 'waiting' as const,
                pinned: false,
                scenes: [],
              })),
            ]);
            return true;
          },
        }}
        entries={entries}
        disabled={false}
        onAction={(id, action) => {
          const next = [...entries];
          const i = next.findIndex((e) => e.id === id);
          switch (action.kind) {
            case 'move':
              next.splice(i + action.by, 0, ...next.splice(i, 1));
              break;
            case 'remove':
              next.splice(i, 1);
              break;
            case 'update':
              next[i] = { ...next[i]!, ...action.options };
              break;
            case 'recall':
              setEntries(
                next.map((e) => ({
                  ...e,
                  state:
                    e.id === id
                      ? 'playing'
                      : e.state === 'playing'
                        ? 'ready'
                        : e.state,
                })),
              );
              return;
          }
          setEntries(next);
        }}
      >
        {!!entries.length && (
          <BankPreparation
            disabled={false}
            canPrepare={!guide && entries.some((e) => e.state === 'waiting')}
            planned={entries
              .filter((e) => e.state === 'ready' || e.state === 'waiting')
              .map((e) => e.name)}
            loads={{
              count: entries.filter((e) => e.state !== 'failed').length,
              total: entries.length,
            }}
            whole={whole}
            onWhole={setWhole}
            status={status}
            onConfirm={(action) => {
              setStatus(
                action === 'levels'
                  ? 'Bank levels checked. Audio was not restarted.'
                  : '',
              );
              if (action === 'levels') return;
              setEntries(
                entries.map((e) =>
                  e.state === 'waiting'
                    ? { ...e, state: 'ready', reason: undefined }
                    : e,
                ),
              );
            }}
          />
        )}
      </GaplessManager>
    </>
  );
}
