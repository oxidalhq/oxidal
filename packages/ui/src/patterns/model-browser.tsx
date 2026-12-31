// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  ArrowClockwise,
  ArrowSquareOut,
  CircleNotch,
  DownloadSimple,
  FolderSimple,
  MagnifyingGlass,
  Play,
  Trash,
} from '@phosphor-icons/react';
import * as React from 'react';

import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { FilterSelect } from '../components/ui/filter-select';
import { List, ListRow } from '../components/ui/list-row';
import { Segment, SegmentedControl } from '../components/ui/segmented';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetHeader,
} from '../components/ui/sheet';
import { Progress } from '../components/ui/states';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '../components/ui/tabs';
import { Caption, Eyebrow, Title } from '../components/ui/text';
import { glyphFor } from '../lib/block-glyphs';
import { cn } from '../lib/cn';
import { folderLabel, shortFolderLabels } from '../lib/folder-path';
import { useMedia } from '../lib/use-media';
import {
  type BlockSource,
  CreatorBadge,
  SourceCard,
  SourcePicture,
} from '../widgets/block-source';
import { ToneLogo } from '../widgets/capture-cover';
import { type FolderCount, FolderTree } from './folder-tree';

/** The kinds of gear TONE3000 sorts its tones into. */
export type ToneGear =
  'amp' | 'amp-cab' | 'pedal' | 'outboard' | 'cab' | 'space' | 'experimental';
/** The lists TONE3000 offers to browse. */
export type ToneCollection =
  'trending' | 'latest' | 'favorites' | 'downloaded' | 'created';

/** A model or IR the block can load: one already on the device, or one from TONE3000. */
export type ModelChoice = {
  id: string;
  label: string;
  /** Model type and size, sample rate, mic. */
  caption: string;
  kind: 'amp' | 'cab' | 'pedal';
  from: 'mine' | 'tone3000';
  creator?: string;
  licence?: string;
  /** For TONE3000 choices: already downloaded to the device. */
  downloaded?: boolean;
  /**
   * How loud the model plays with its level at zero, in dB, measured once
   * when it is added to the device. Used to match loudness while trying.
   */
  loudness?: number;
  /** Its full source record (picture, creator, links), when the device has one. */
  origin?: BlockSource;
  gear?: ToneGear;
  /** The folder the player keeps it in, for files on this device. */
  folder?: string;
  /** Such as "Standard", "Lite" or "Feather". */
  size?: string;
  /** The models inside one TONE3000 tone, when it holds several. */
  variants?: { id: string; label: string }[];
};

export type ToneSearch = {
  query: string;
  collection: ToneCollection;
  gear: ToneGear | null;
};

export type ToneCatalogueStatus =
  | { state: 'ready'; page: number; totalPages: number }
  | { state: 'searching' }
  | { state: 'offline' }
  | { state: 'signed-out' }
  | { state: 'failed'; message: string };

/** TONE3000's catalogue as the device reports it. */
export type ToneCatalogue = {
  profile?: { username: string; avatar?: string };
  loadVariants?: (
    id: string,
    signal: AbortSignal,
  ) => Promise<NonNullable<ModelChoice['variants']>>;
  status: ToneCatalogueStatus;
  /** The tones found so far, across the pages loaded. */
  results: ModelChoice[];
  onSearch: (search: ToneSearch) => void;
  onMore: () => void;
  onSignIn: () => void;
  onRetry: () => void;
};

/**
 * TONE3000's own catalogue page (their Select flow), opened in a window over
 * Oxidal: every TONE3000 filter, and the capture picked comes back here.
 */
export type ToneSelect = {
  /**
   * closed: ready to open. waiting: the window is open and nothing is
   * picked yet. blocked: the browser stopped the window opening.
   */
  state: 'closed' | 'waiting' | 'blocked' | 'offline';
  /**
   * What a pick is for: tried in the rig (removed again unless kept), kept
   * on the device, or added to the rig as a new block.
   */
  purpose: 'try' | 'keep' | 'add';
  /** Captures picked in TONE3000 while this list was open, newest first. */
  picked: ModelChoice[];
  /**
   * Open TONE3000's page in a window, or bring it to the front. `kind`
   * limits its catalogue to that kind of gear.
   */
  onOpen: (kind?: ModelChoice['kind']) => void;
  /** Open it in a tab instead, when the browser blocks windows. */
  onOpenInTab: () => void;
  /** Stop waiting for a pick. */
  onCancel: () => void;
};

/** TONE3000's own gear categories, in its order and words. */
const GEAR: Record<ToneGear, string> = {
  amp: 'Amp head',
  'amp-cab': 'Amp + cab',
  pedal: 'Pedal',
  outboard: 'Outboard',
  cab: 'Cabinet',
  space: 'Spaces',
  experimental: 'Experimental',
};
const GEAR_FOR: Record<ModelChoice['kind'], ToneGear[]> = {
  amp: ['amp', 'amp-cab', 'outboard', 'experimental'],
  cab: ['cab', 'space', 'experimental'],
  pedal: ['pedal', 'outboard', 'experimental'],
};
const COLLECTIONS: [ToneCollection, string][] = [
  ['trending', 'Trending'],
  ['latest', 'Latest'],
  ['favorites', 'Favourites'],
  ['created', 'Created'],
  ['downloaded', 'Downloaded'],
];

type Where = 'all' | 'mine' | 'tone3000';

/**
 * Find the next tone without leaving the rig: search and filter what is on
 * the device and everything on TONE3000 in one list. Try plays a model
 * through the rig at once; Get keeps a TONE3000 tone on the device. A row
 * opens in place to show its picture, creator, licence and the models the
 * tone holds, so the list never goes away.
 */
export function ModelBrowser({
  models,
  kind,
  only,
  beside = false,
  playing,
  downloads = {},
  disabled = false,
  catalogue,
  select,
  folders,
  onTry,
  onPlay,
  onGet,
  downloadHref,
  onMove,
  onDelete,
}: {
  /** Models on the device; TONE3000 ones too when there is no `catalogue`. */
  models: ModelChoice[];
  /** The kind of block they are for; every kind when not given. */
  kind?: ModelChoice['kind'];
  /** Look in TONE3000 only, as Library › TONE3000 does, or only at the
   * files on this device, as Library › Tones and IRs does. */
  only?: 'tone3000' | 'mine';
  /** On a wide screen, show the open tone beside the list. */
  beside?: boolean;
  /** The model playing now. */
  playing?: string | null;
  /** TONE3000 downloads in progress: model id → percent. */
  downloads?: Record<string, number>;
  /**
   * Nothing can be tried, played or kept for now, such as while a comparison
   * is being prepared or after the playing preset changed.
   */
  disabled?: boolean;
  catalogue?: ToneCatalogue;
  /** Find a capture on TONE3000's own page, with all its filters. */
  select?: ToneSelect;
  /** Hear it through the rig now; `variant` is one model inside the tone. */
  onTry: (choice: ModelChoice, variant?: string) => void;
  /**
   * Hear it on its own, as TONE3000's own player does: the model alone, with
   * no rig around it. Given, it is each row's main action and Try through my
   * rig moves to the details.
   */
  onPlay?: (choice: ModelChoice, variant?: string) => void;
  /** Keep a TONE3000 tone on the device. */
  onGet?: (choice: ModelChoice, variant?: string) => void;
  /** The folders files on this device are kept in: a Folder filter beside
   * the others, and a Folders button that arranges them. */
  folders?: {
    list: FolderCount[];
    selected: string | null;
    onSelect: (path: string | null) => void;
    onCreate: (path: string) => void;
    onRename: (from: string, to: string) => void;
    onDelete: (path: string) => void;
    /** Delete a folder and the files in it, after the device checks them. */
    onDeleteFiles?: (path: string) => void;
  };
  /** Where a file on this device can be downloaded from. */
  downloadHref?: (choice: ModelChoice) => string;
  /** Move a file on this device to another folder. */
  onMove?: (choice: ModelChoice) => void;
  /** Delete a file from this device. */
  onDelete?: (choice: ModelChoice) => void;
}) {
  const [where, setWhere] = React.useState<Where>(only ?? 'all');
  // List and details side by side only when the browser itself has room: a
  // Library sheet on a wide screen is still narrow.
  const root = React.useRef<HTMLDivElement>(null);
  const screenWide = useMedia('(min-width: 72rem)');
  const [width, setWidth] = React.useState<number | null>(null);
  React.useEffect(() => {
    const el = root.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(entry!.contentRect.width),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const wide = beside && (width === null ? screenWide : width >= 760);
  const [query, setQuery] = React.useState('');
  const [collection, setCollection] =
    React.useState<ToneCollection>('trending');
  const [gear, setGear] = React.useState('all');
  const [size, setSize] = React.useState('all');
  const [opened, setOpened] = React.useState<string | null>(null);
  const [arranging, setArranging] = React.useState(false);
  const short = shortFolderLabels(folders?.list.map((f) => f.path) ?? []);
  const [variants, setVariants] = React.useState<Record<string, string>>({});
  const picked = new Set(select?.picked.map((m) => m.id));

  // Trending and Latest are single-page feeds. The device can search the
  // account lists, but the browser filters these two feeds after loading them.
  const filterLoadedFeed = collection === 'trending' || collection === 'latest';
  const wordsToFind = query.trim().toLowerCase();
  const remoteQuery = filterLoadedFeed ? '' : query.trim();
  const search = catalogue?.onSearch;
  const previousFilters = React.useRef<{
    collection: ToneCollection;
    gear: string;
  } | null>(null);
  React.useEffect(() => {
    if (!search) return;
    const previous = previousFilters.current;
    previousFilters.current = { collection, gear };
    if (!previous) return;
    const run = () =>
      search({
        query: remoteQuery,
        collection,
        gear: gear === 'all' ? null : (gear as ToneGear),
      });
    if (previous.collection !== collection || previous.gear !== gear) {
      run();
      return;
    }
    const timer = setTimeout(run, 250);
    return () => clearTimeout(timer);
  }, [search, remoteQuery, collection, gear]);

  const words = (m: ModelChoice) =>
    `${m.label} ${m.caption} ${m.creator ?? ''}`
      .toLowerCase()
      .includes(wordsToFind);
  const fits = (m: ModelChoice) =>
    (!kind || m.kind === kind) && (size === 'all' || m.size === size);
  const everyTone =
    catalogue?.results ?? models.filter((m) => m.from === 'tone3000');
  const mine = models.filter(
    (m) =>
      m.from === 'mine' &&
      fits(m) &&
      words(m) &&
      (gear === 'all' || m.gear === gear) &&
      (!folders || folders.selected === null || m.folder === folders.selected),
  );
  const tones = everyTone.filter(
    (m) =>
      fits(m) &&
      (catalogue
        ? !filterLoadedFeed || words(m)
        : words(m) && (gear === 'all' || m.gear === gear)),
  );
  const sizes = [
    ...new Set(
      [...models, ...everyTone]
        .filter((m) => (!kind || m.kind === kind) && m.size)
        .map((m) => m.size!),
    ),
  ];
  const narrowed =
    query !== '' ||
    gear !== 'all' ||
    size !== 'all' ||
    collection !== 'trending' ||
    (folders?.selected ?? null) !== null;
  const clear = () => {
    setQuery('');
    setGear('all');
    setSize('all');
    setCollection('trending');
    folders?.onSelect(null);
  };
  const status = catalogue?.status ?? {
    state: 'ready' as const,
    page: 1,
    totalPages: 1,
  };
  const showMine = where !== 'tone3000';
  const showTones = where !== 'mine';
  const listed = [...(showMine ? mine : []), ...(showTones ? tones : [])];
  const shownDetail = listed.find((m) => m.id === opened) ?? listed[0];

  const [loaded, setLoaded] = React.useState<{
    id: string;
    models: ModelChoice['variants'];
  }>();
  const detail = wide
    ? shownDetail
    : [...listed, ...(select?.picked ?? [])].find((item) => item.id === opened);
  const loadVariants = catalogue?.loadVariants;
  const activeId =
    detail?.from === 'tone3000' && !detail.variants ? detail.id : undefined;
  React.useEffect(() => {
    if (!activeId || !loadVariants) return;
    const controller = new AbortController();
    void loadVariants(activeId, controller.signal)
      .then((models) => {
        if (!controller.signal.aborted) setLoaded({ id: activeId, models });
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setLoaded({ id: activeId, models: undefined });
      });
    return () => controller.abort();
  }, [activeId, loadVariants]);
  const detailOf = (m: ModelChoice) => {
    const choices =
      m.variants ?? (loaded?.id === m.id ? loaded.models : undefined);
    const ready = m.from === 'mine' || m.downloaded;
    const busy = downloads[m.id] !== undefined;
    const variant =
      choices?.find((v) => v.id === variants[m.id])?.id ?? choices?.[0]?.id;
    return (
      <div className="grid gap-3">
        {m.origin ? (
          <SourceCard
            source={m.origin}
            className={cn(wide && 'border-0 bg-transparent p-0')}
          />
        ) : (
          <div className="grid gap-1">
            {wide && (
              <Title as="h3" className="text-lg leading-tight">
                {m.label}
              </Title>
            )}
            <Caption className="text-sm">{m.caption}</Caption>
          </div>
        )}
        {loaded?.id === m.id && !choices && (
          <Caption>Could not load the models for this tone.</Caption>
        )}
        {choices && choices.length > 0 && (
          <FilterSelect
            label={`Model in ${m.label}`}
            value={variant ?? ''}
            base={variant ?? ''}
            all={null}
            onValue={(v) => setVariants((all) => ({ ...all, [m.id]: v }))}
            options={choices.map((v) => [v.id, v.label])}
            className="w-full"
          />
        )}
        {onPlay && playing !== m.id && (
          <Button disabled={disabled} onClick={() => onPlay(m, variant)}>
            <Play /> Play on its own
          </Button>
        )}
        {(wide || onPlay) && playing !== m.id && (
          <Button
            variant={onPlay ? 'outline' : 'default'}
            disabled={disabled}
            onClick={() => onTry(m, variant)}
          >
            Try through my rig
          </Button>
        )}
        {!ready && onGet && !busy && (
          <Button
            variant="outline"
            disabled={disabled}
            onClick={() => onGet(m, variant)}
          >
            <DownloadSimple /> Keep on this device
          </Button>
        )}
        {m.from === 'mine' && (downloadHref || onMove || onDelete) && (
          <div className="flex flex-wrap gap-2 border-t border-border pt-3">
            {m.folder && (
              <Caption as="p" className="w-full text-xs">
                In {folderLabel(m.folder)}
              </Caption>
            )}
            {downloadHref && (
              <Button variant="outline" size="sm" asChild>
                <a href={downloadHref(m)} download>
                  <DownloadSimple /> Download
                </a>
              </Button>
            )}
            {onMove && (
              <Button variant="outline" size="sm" onClick={() => onMove(m)}>
                <FolderSimple /> Move to folder…
              </Button>
            )}
            {onDelete && (
              <Button variant="ghost" size="sm" onClick={() => onDelete(m)}>
                <Trash /> Delete…
              </Button>
            )}
          </div>
        )}
      </div>
    );
  };

  const row = (m: ModelChoice) => {
    const ready = m.from === 'mine' || m.downloaded;
    const isPlaying = playing === m.id;
    const busy = downloads[m.id] !== undefined;
    const open = opened === m.id;
    const variant = variants[m.id] ?? m.variants?.[0]?.id;
    return (
      <React.Fragment key={m.id}>
        <ListRow
          title={
            beside ? (
              <span className="font-display text-lg leading-tight font-semibold">
                {m.label}
              </span>
            ) : (
              m.label
            )
          }
          className={cn(
            beside &&
              'mb-2 rounded-lg !border border-border bg-card px-3 py-2.5 last:mb-0',
            beside &&
              wide &&
              shownDetail?.id === m.id &&
              'border-foreground shadow-raised',
          )}
          selected={isPlaying}
          expanded={open}
          onClick={() => setOpened(open ? null : m.id)}
          leading={
            <SourcePicture
              source={m.origin}
              glyph={glyphFor('', `${m.kind} ${m.label}`)}
              className="ml-1 size-10"
            />
          }
          caption={
            m.origin?.kind === 'tone3000' ? (
              <span className="flex min-w-0 flex-wrap items-center gap-1">
                <span>
                  {[
                    picked.has(m.id) && 'Picked on TONE3000',
                    m.downloaded && 'Downloaded',
                    m.caption,
                    m.origin.format &&
                      !m.caption.includes(m.origin.format) &&
                      m.origin.format,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
                <CreatorBadge
                  name={m.origin.creator.name}
                  src={m.origin.creator.avatar}
                />
                <span className="truncate">
                  {m.origin.creator.username
                    ? '@' + m.origin.creator.username
                    : m.origin.creator.name}
                </span>
              </span>
            ) : (
              [
                picked.has(m.id) && 'Picked on TONE3000',
                m.from === 'tone3000' && m.downloaded && 'Downloaded',
                // A file on this device names its gear, then format or rate.
                m.from === 'mine' ? m.caption : (m.size ?? m.caption),
                m.creator && `by ${m.creator}`,
              ]
                .filter(Boolean)
                .join(' · ')
            )
          }
          trailing={
            busy ? (
              <Progress
                value={downloads[m.id] ?? 0}
                label={`Downloading ${m.label}`}
                className="w-20"
              />
            ) : isPlaying ? (
              <Badge tone="live" size="sm">
                Playing
              </Badge>
            ) : (
              <>
                {!ready && onGet && (
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={`Get ${m.label}`}
                    disabled={disabled}
                    onClick={() => onGet(m, variant)}
                  >
                    <DownloadSimple />
                  </Button>
                )}
                {onPlay ? (
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={`Play ${m.label}`}
                    title="Play it on its own, with no rig around it"
                    disabled={disabled}
                    onClick={() => onPlay(m, variant)}
                  >
                    <Play />
                    <span className="max-sm:sr-only">Play</span>
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={`Try ${m.label}`}
                    disabled={disabled}
                    onClick={() => onTry(m, variant)}
                  >
                    <Play />
                    <span className="max-sm:sr-only">Try</span>
                  </Button>
                )}
              </>
            )
          }
        />
        {open && !wide && (
          <div className="border-b border-border px-2 py-3">{detailOf(m)}</div>
        )}
      </React.Fragment>
    );
  };

  return (
    <div ref={root} data-slot="model-browser" className="@container grid gap-3">
      {!only && (
        <SegmentedControl
          size="sm"
          aria-label="Where to look"
          value={where}
          onValueChange={(v) => v && setWhere(v as Where)}
          className="w-full"
        >
          <Segment value="all">All</Segment>
          <Segment value="mine">On device</Segment>
          <Segment value="tone3000">TONE3000</Segment>
        </SegmentedControl>
      )}

      <label className="flex h-10 items-center gap-2 rounded-md border border-input bg-background px-3 focus-within:outline-2 focus-within:outline-ring">
        <MagnifyingGlass
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground"
        />
        <span className="sr-only">Search models</span>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by name, gear or creator"
          style={{ outline: 'none' }}
          className="min-w-0 flex-1 bg-transparent text-sm"
        />
      </label>

      <div className="flex flex-wrap items-center gap-2">
        {(showTones || only === 'mine') && (
          <FilterSelect
            label="Gear"
            value={gear}
            all="Any gear"
            onValue={setGear}
            options={(kind
              ? GEAR_FOR[kind]
              : (Object.keys(GEAR) as ToneGear[])
            ).map((g) => [g, GEAR[g]])}
            className={cn(
              'min-w-0 flex-1 basis-32',
              beside && '@min-[60rem]:w-48 @min-[60rem]:flex-none',
            )}
          />
        )}
        {folders && (
          <FilterSelect
            label="Folder"
            value={folders.selected ?? 'all'}
            all="Any folder"
            onValue={(v) => folders.onSelect(v === 'all' ? null : v)}
            options={folders.list.map((f) => [
              f.path,
              `${short.get(f.path) ?? folderLabel(f.path)} (${f.files})`,
            ])}
            className={cn(
              'min-w-0 flex-1 basis-40',
              beside && '@min-[60rem]:w-64 @min-[60rem]:flex-none',
            )}
          />
        )}
        {sizes.length > 1 && (
          <FilterSelect
            label="Size"
            value={size}
            all="Any size"
            onValue={setSize}
            options={sizes.map((s) => [s, s])}
            className={cn(
              'min-w-0 flex-1 basis-32',
              beside && '@min-[60rem]:w-48 @min-[60rem]:flex-none',
            )}
          />
        )}
        {folders && (
          <Button
            variant="outline"
            onClick={() => setArranging(true)}
            title="Make, rename or delete folders"
            // Beside the filters it sits at the end; on a line of its own it
            // fills the line rather than leaving it half empty.
            className="ml-auto @max-[40rem]:ml-0 @max-[40rem]:flex-1"
          >
            <FolderSimple /> Folders
          </Button>
        )}
      </div>

      <div className="flex min-h-9 items-center justify-between gap-2">
        <Caption as="span" role="status" className="text-xs">
          {[
            showMine && `${mine.length} on this device`,
            showTones && `${tones.length} from TONE3000`,
          ]
            .filter(Boolean)
            .join(' · ')}
        </Caption>
        {narrowed && (
          <Button size="sm" variant="ghost" onClick={clear}>
            Clear filters
          </Button>
        )}
      </div>

      <div
        className={cn(
          'grid gap-4',
          wide && 'grid-cols-[minmax(0,1fr)_minmax(0,24rem)] items-start',
        )}
      >
        <div className="grid min-w-0 gap-3">
          {showMine && (
            <section aria-label="On this device" className="grid gap-1">
              {!only && <Eyebrow>On this device</Eyebrow>}
              {mine.length ? (
                <List>{mine.map(row)}</List>
              ) : (
                <Caption>Nothing on this device matches.</Caption>
              )}
            </section>
          )}

          {showTones && (
            <section aria-label="From TONE3000" className="grid gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <ToneLogo className="h-4 w-auto" />
                {catalogue?.profile && (
                  <span className="inline-flex min-w-0 items-center gap-2 text-sm">
                    <CreatorBadge
                      name={catalogue.profile.username}
                      src={catalogue.profile.avatar}
                    />
                    <span className="truncate">
                      @{catalogue.profile.username}
                    </span>
                  </span>
                )}
              </div>
              {select && status.state !== 'signed-out' && (
                <>
                  <SelectCard select={select} kind={kind} />
                  {select.picked.length > 0 && (
                    <List aria-label="Picked on TONE3000">
                      {select.picked.filter(fits).map(row)}
                    </List>
                  )}
                </>
              )}
              {status.state !== 'ready' && status.state !== 'searching' ? (
                <CatalogueNotice
                  status={status}
                  onSignIn={catalogue?.onSignIn}
                  onRetry={catalogue?.onRetry}
                />
              ) : (
                <Tabs
                  value={collection}
                  onValueChange={(v) => setCollection(v as ToneCollection)}
                  className="grid min-w-0 gap-2"
                >
                  {catalogue && (
                    <TabsList
                      aria-label="TONE3000 list"
                      className="flex-wrap [mask-image:none] px-0"
                    >
                      {COLLECTIONS.map(([value, label]) => (
                        <TabsTrigger key={value} value={value}>
                          {label}
                        </TabsTrigger>
                      ))}
                    </TabsList>
                  )}
                  <TabsContent
                    value={collection}
                    className="grid min-w-0 gap-2"
                  >
                    {tones.length > 0 && <List>{tones.map(row)}</List>}
                    {status.state === 'searching' ? (
                      <p
                        role="status"
                        className="m-0 flex items-center gap-2 text-sm text-muted-foreground"
                      >
                        <CircleNotch
                          aria-hidden="true"
                          className="size-4 animate-spin"
                        />
                        Searching TONE3000…
                      </p>
                    ) : (
                      <>
                        {tones.length === 0 && (
                          <Caption>
                            Nothing in this TONE3000 list matches.
                          </Caption>
                        )}
                        {!filterLoadedFeed &&
                          status.page < status.totalPages && (
                            <Button
                              variant="outline"
                              className="justify-self-center"
                              onClick={catalogue?.onMore}
                            >
                              Show more
                            </Button>
                          )}
                      </>
                    )}
                  </TabsContent>
                </Tabs>
              )}
            </section>
          )}
        </div>
        {wide && shownDetail && (
          <div className="sticky top-4 rounded-lg border border-border bg-card p-4">
            {detailOf(shownDetail)}
          </div>
        )}
      </div>
      {folders && (
        <Sheet open={arranging} onOpenChange={setArranging}>
          <SheetContent className="w-full sm:max-w-sm">
            <SheetHeader title="Folders" />
            <SheetBody>
              <FolderTree
                heading={false}
                folders={folders.list}
                total={models.filter((m) => m.from === 'mine').length}
                selected={folders.selected}
                onSelect={(path) => {
                  folders.onSelect(path);
                  setArranging(false);
                }}
                onCreate={folders.onCreate}
                onRename={folders.onRename}
                onDelete={folders.onDelete}
                onDeleteFiles={
                  folders.onDeleteFiles &&
                  ((path) => {
                    setArranging(false);
                    folders.onDeleteFiles?.(path);
                  })
                }
              />
            </SheetBody>
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
}

/** The way into TONE3000's own catalogue, and what happens while it is open. */
function SelectCard({
  select,
  kind,
}: {
  select: ToneSelect;
  kind?: ModelChoice['kind'];
}) {
  const what =
    kind === 'cab' ? 'cab or IR' : kind === 'pedal' ? 'pedal' : 'amp';
  const after =
    select.purpose === 'try'
      ? `The ${what} you pick downloads and plays here. If you don't keep it, it is removed again.`
      : select.purpose === 'add'
        ? 'The capture you pick is added to the rig.'
        : 'The capture you pick downloads to this device.';
  if (select.state === 'offline')
    return (
      <Notice
        title="TONE3000 needs the internet"
        about="Captures on this device still work. Connect Oxidal to Wi-Fi in Settings › Connections."
        action="Try again"
        onAction={() => select.onOpen(kind)}
      />
    );
  if (select.state === 'blocked')
    return (
      <Notice
        title="The TONE3000 window was blocked"
        about="Allow pop-ups for Oxidal in this browser, or open TONE3000 in a tab. It comes back here when you pick."
        action="Open in a tab"
        onAction={select.onOpenInTab}
      />
    );
  const waiting = select.state === 'waiting';
  return (
    <div
      role="status"
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border bg-card px-3 py-2.5',
        waiting ? 'border-foreground' : 'border-border',
      )}
    >
      <span className="grid min-w-0 flex-1 basis-56 gap-0.5">
        <span className="flex items-center gap-2 text-sm font-semibold">
          {waiting && (
            <CircleNotch aria-hidden="true" className="size-4 animate-spin" />
          )}
          {waiting ? 'Pick a capture on TONE3000' : 'Find more on TONE3000'}
        </span>
        <Caption as="span" className="text-xs">
          {waiting
            ? after
            : `Opens TONE3000's own catalogue, with all its filters. ${after}`}
        </Caption>
      </span>
      {waiting ? (
        <span className="flex gap-2">
          <Button size="sm" variant="ghost" onClick={select.onCancel}>
            Cancel
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => select.onOpen(kind)}
          >
            <ArrowSquareOut /> Show TONE3000
          </Button>
        </span>
      ) : (
        <Button size="sm" onClick={() => select.onOpen(kind)}>
          <span aria-hidden="true">
            <ToneLogo compact className="h-3 w-auto" />
          </span>{' '}
          Open TONE3000
        </Button>
      )}
    </div>
  );
}

export function CatalogueNotice({
  status,
  onSignIn,
  onRetry,
}: {
  status: Extract<
    ToneCatalogueStatus,
    { state: 'signed-out' | 'offline' | 'failed' }
  >;
  onSignIn?: () => void;
  onRetry?: () => void;
}) {
  if (status.state === 'signed-out')
    return (
      <Notice
        title="Sign in to search TONE3000"
        about="Your favourites and downloads come with you. Models on this device still work."
        action="Sign in"
        onAction={onSignIn}
      />
    );
  if (status.state === 'offline')
    return (
      <Notice
        title="TONE3000 needs the internet"
        about="Models on this device still work. Connect Oxidal to Wi-Fi in Settings › Connections to search."
        action="Try again"
        onAction={onRetry}
      />
    );
  return (
    <Notice
      title="TONE3000 did not answer"
      about={status.message}
      action="Try again"
      onAction={onRetry}
    />
  );
}

/** One notice for a failure, with the way out. */
function Notice({
  title,
  about,
  action,
  onAction,
}: {
  title: string;
  about: string;
  action: string;
  onAction?: () => void;
}) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-foreground bg-card px-3 py-2"
    >
      <span className="grid min-w-0 flex-1 basis-48 gap-0.5">
        <span className="text-sm font-semibold">{title}</span>
        <Caption as="span" className="text-xs">
          {about}
        </Caption>
      </span>
      <Button size="sm" variant="outline" onClick={onAction}>
        {action === 'Try again' && <ArrowClockwise />} {action}
      </Button>
    </div>
  );
}
