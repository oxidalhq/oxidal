// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  ArrowsDownUp,
  MagnifyingGlass,
  Play,
  Star,
  X,
} from '@phosphor-icons/react';
import * as React from 'react';

import { Badge, Led } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '../components/ui/dropdown-menu';
import { Segment, SegmentedControl } from '../components/ui/segmented';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetHeader,
} from '../components/ui/sheet';
import { EmptyState, Skeleton } from '../components/ui/states';
import { Caption } from '../components/ui/text';
import { Toggle } from '../components/ui/toggle';
import { glyphForBlock } from '../lib/block-glyphs';
import { cn } from '../lib/cn';
import { useWideWorkspace } from '../lib/use-media';
import { ArtworkMosaic, PictureOr } from '../widgets/artwork-mosaic';
import { BlockGlyph } from '../widgets/block-glyph';
import {
  type BlockSource,
  SourceCard,
  SourceLine,
  SourcePicture,
} from '../widgets/block-source';
import type { BlockKind } from '../widgets/chain';

export type LibraryBadge = {
  text: string;
  tone?: 'neutral' | 'live' | 'warning' | 'selected';
};

export type LibraryItem = {
  id: string;
  title: string;
  caption?: string;
  kind?: BlockKind;
  artwork?: string;
  /** Every model's picture: the artwork view draws them as one mosaic cover. */
  artworks?: { src: string; title: string }[];
  badge?: LibraryBadge;
  /** More status chips after the first: Ready, Unsaved, In set list #2. */
  badges?: LibraryBadge[];
  playable?: boolean;
  favourite?: boolean;
  searchText?: string;
  /** Where it comes from: shown on the row, and in full in the details. */
  origin?: BlockSource;
  /** What it is for, in one sentence. */
  about?: string;
  /** What is inside it, in order. */
  chain?: { kind: BlockKind; label: string }[];
  /** Plain facts for the details: label and value. */
  facts?: [string, string][];
  /** Device publication time, when known. */
  added?: number;
};

const SORTS = [
  { id: 'library', label: 'Library order' },
  { id: 'name', label: 'Name' },
  { id: 'added', label: 'Newest' },
] as const;
type SortId = (typeof SORTS)[number]['id'];

function sortItems(items: LibraryItem[], sort: SortId) {
  const by = (pick: (i: LibraryItem) => number) =>
    [...items].sort(
      (a, b) =>
        pick(b) - pick(a) ||
        a.title.localeCompare(b.title) ||
        a.id.localeCompare(b.id),
    );
  if (sort === 'library') return items;
  if (sort === 'name')
    return [...items].sort((a, b) => a.title.localeCompare(b.title));
  return by((i) => i.added ?? 0);
}

export type RowAction = {
  label: string;
  /** One word for a phone, where the label has no room. */
  short?: string;
  icon?: React.ReactNode;
  destructive?: boolean;
  disabled?: boolean;
  /** A link instead of a button, such as a file to download. */
  href?: string;
  download?: boolean;
  run: (id: string) => void;
};

/** One action as a button, or a link when it has an address. */
function ActionButton({
  action,
  id,
  className,
  size = 'sm',
  variant = 'outline',
}: {
  action: RowAction;
  id: string;
  className?: string;
  size?: 'sm' | 'md';
  variant?: 'outline' | 'destructive';
}) {
  const content = (
    <>
      {action.icon} <span className="truncate">{action.label}</span>
    </>
  );
  return action.href && !action.disabled ? (
    <Button size={size} variant={variant} className={className} asChild>
      <a href={action.href} download={action.download}>
        {content}
      </a>
    </Button>
  ) : (
    <Button
      size={size}
      variant={variant}
      className={className}
      disabled={action.disabled}
      onClick={() => action.run(id)}
    >
      {content}
    </Button>
  );
}

function MiniChain({ chain }: { chain: NonNullable<LibraryItem['chain']> }) {
  const shown = chain.slice(0, 6);
  return (
    <span
      aria-hidden="true"
      className="inline-flex max-w-full flex-wrap items-center gap-y-1"
    >
      {shown.map((b, i) => (
        <span key={`${b.label}-${i}`} className="inline-flex items-center">
          {i > 0 && <span className="h-px w-2 bg-wire" />}
          <span className="rounded inline-flex items-center gap-1 border border-border bg-background px-1 py-0.5">
            <Led kind={b.kind} className="size-1.5" />
            <BlockGlyph glyph={glyphForBlock(b)} className="size-3.5" />
          </span>
        </span>
      ))}
      {chain.length > shown.length && (
        <span className="ml-1 text-2xs text-muted-foreground">
          +{chain.length - shown.length}
        </span>
      )}
    </span>
  );
}

const pictureOf = (item: LibraryItem, tile?: React.ReactNode) =>
  tile && !item.kind && !item.origin ? (
    <span
      aria-hidden="true"
      className="grid size-11 place-items-center rounded-md border border-border bg-background text-muted-foreground [&_svg]:size-5"
    >
      {tile}
    </span>
  ) : (
    <SourcePicture
      source={item.origin}
      glyph={glyphForBlock({
        kind: item.kind ?? 'amp',
        label: item.title,
        caption: item.caption,
        origin: item.origin,
      })}
      className="size-11"
    />
  );

/** The same selectable row is used for saved rigs, native preset files and the library stories. */
export function LibraryRow({
  item,
  active,
  leading,
  actions,
  onOpen,
  openPrefix,
  testId,
}: {
  item: LibraryItem;
  active: boolean;
  leading: React.ReactNode;
  actions: React.ReactNode;
  onOpen?: () => void;
  openPrefix?: string;
  testId?: string;
}) {
  return (
    <li
      data-testid={testId}
      data-slot="library-row"
      data-active={active || undefined}
      className={cn(
        'relative grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-lg border border-border bg-card px-3 py-2.5 hover:border-foreground/40 @max-[26rem]/rows:grid-cols-[auto_minmax(0,1fr)] @max-[26rem]/rows:gap-y-1',
        active && 'border-foreground shadow-raised',
      )}
    >
      <span className="relative z-10">{leading}</span>
      <button
        type="button"
        aria-pressed={active}
        onClick={onOpen}
        disabled={!onOpen}
        // The whole row answers a tap; the button itself is a full touch
        // target too, even with only a title and one line.
        className="grid min-h-touch min-w-0 content-center gap-1 text-left outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:outline-2 focus-visible:after:outline-ring"
      >
        {openPrefix && <span className="sr-only">{openPrefix} </span>}
        <span className="truncate font-display text-lg leading-tight font-semibold max-sm:line-clamp-3 max-sm:wrap-anywhere max-sm:whitespace-normal">
          {item.title}
        </span>
        {item.caption && (
          <span className="truncate text-sm text-muted-foreground max-[399px]:line-clamp-2 max-[399px]:whitespace-normal">
            {item.caption}
          </span>
        )}
        {/* A boolean: an empty badge list must not print "0". */}
        {!!(item.chain || item.origin || item.badge || item.badges?.length) && (
          <span
            data-library-detail
            className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 pt-0.5"
          >
            {item.chain && <MiniChain chain={item.chain} />}
            {item.origin && <SourceLine source={item.origin} plain />}
            {[item.badge, ...(item.badges ?? [])]
              .filter((badge): badge is LibraryBadge => Boolean(badge))
              .map((badge) => (
                <Badge key={badge.text} tone={badge.tone} size="sm">
                  {badge.text}
                </Badge>
              ))}
          </span>
        )}
      </button>
      <span className="relative z-10 flex flex-wrap items-center justify-end gap-1 @max-[26rem]/rows:col-span-full">
        {actions}
      </span>
    </li>
  );
}

/**
 * Everything about one item, with every action one tap away: the panel
 * beside a list on wide screens, or the body of its sheet on phones.
 */
export function LibraryDetail({
  item,
  main,
  actions,
  extra,
  tile,
  showTitle,
}: {
  item: LibraryItem;
  tile?: React.ReactNode;
  main?: RowAction | null;
  actions: RowAction[];
  extra?: React.ReactNode;
  showTitle: boolean;
}) {
  const others = actions.filter(
    (a) => !a.destructive && a.label !== main?.label,
  );
  const dangerous = actions.filter((a) => a.destructive);
  return (
    <div data-slot="library-detail" className="grid gap-3">
      {showTitle && (
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3">
          {item.artwork ? (
            <PictureOr
              src={item.artwork}
              alt=""
              className="size-11 rounded-md border border-border object-cover"
              fallback={pictureOf(item, tile)}
            />
          ) : (
            pictureOf(item, tile)
          )}
          <div className="grid min-w-0 gap-0.5">
            <h2 className="m-0 truncate font-display text-xl leading-tight font-semibold">
              {item.title}
            </h2>
            {item.caption && (
              <Caption as="span" className="text-xs">
                {item.caption}
              </Caption>
            )}
          </div>
        </div>
      )}
      {item.about && <Caption className="text-sm">{item.about}</Caption>}
      {item.chain && <MiniChain chain={item.chain} />}
      {main && (
        <Button
          className="w-full"
          disabled={main.disabled}
          onClick={() => main.run(item.id)}
        >
          {main.icon} {main.label}
        </Button>
      )}
      {others.length > 0 && (
        <div className="grid grid-cols-2 gap-2">
          {others.map((action) => (
            <ActionButton
              key={action.label}
              action={action}
              id={item.id}
              className="min-w-0"
            />
          ))}
        </div>
      )}
      {extra}
      {item.facts && (
        <dl className="m-0 grid gap-1 border-t border-border pt-2">
          {item.facts.map(([label, value]) => (
            <div
              key={label}
              className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-2 text-sm"
            >
              <dt className="small-caps text-xs text-muted-foreground">
                {label}
              </dt>
              <dd className="m-0 min-w-0 break-words">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {item.origin && <SourceCard source={item.origin} />}
      {dangerous.map((action) => (
        <ActionButton
          key={action.label}
          action={action}
          id={item.id}
          variant="destructive"
          className="justify-self-start"
        />
      ))}
    </div>
  );
}

/**
 * A Library section, built the way Oxidal sounds is: a list you can scan,
 * one word of status and one labelled action on every row, and the details
 * beside the list (a sheet on phones) with every other action in plain sight.
 * Nothing hides behind a menu.
 *
 * Sorted libraries (everything but the set list) are not dragged: the Sort
 * menu orders them by Library order, Name or Newest, and the
 * star keeps favourites one tap away with the Favourites filter.
 */
export function LibraryList({
  items,
  query,
  onQuery,
  searchLabels,
  filters,
  filter,
  onFilter,
  view = 'list',
  onView,
  selected,
  onOpen,
  onPlay,
  mainAction,
  actions = [],
  detail,
  layout = 'detail',
  tile,
  noun = ['item', 'items'],
  empty,
  loading = false,
  emptyContent,
  primary,
  sortable = true,
  onFavourite,
  sortOptions,
  onSortChange,
  renderRow,
  toolbar,
  toolbarEnd,
  aside,
  asideLabel = 'Details',
  className,
}: {
  items: LibraryItem[];
  query: string;
  onQuery: (query: string) => void;
  searchLabels?: { input: string; clear: string; placeholder?: string };
  filters?: { id: string; label: string }[];
  filter?: string;
  onFilter?: (id: string) => void;
  view?: 'list' | 'artwork';
  onView?: (view: 'list' | 'artwork') => void;
  selected?: string | null;
  onOpen: (id: string) => void;
  onPlay?: (id: string) => void;
  /** The one thing people come here to do, labelled on every row. */
  mainAction?: (item: LibraryItem) => RowAction | null;
  /** Everything else, in plain sight in the details. */
  actions?: RowAction[];
  /** More for the details of one item, such as its stems. */
  detail?: (item: LibraryItem) => React.ReactNode;
  /** `list` when the page shows the open item itself, as the Songbook does. */
  layout?: 'detail' | 'list';
  /** The picture for rows that have none of their own. */
  tile?: React.ReactNode;
  /** What the rows are: one and many. */
  noun?: [string, string];
  empty: { title: string; text?: string };
  /** The list is on its way: hold its place and leave the count out. */
  loading?: boolean;
  emptyContent?: React.ReactNode;
  /** The one action for this section: New preset, Import…, Split a track… */
  primary?: React.ReactNode;
  /** Offer the Sort menu (off for lists the player orders by hand). */
  sortable?: boolean;
  /** Offer the favourite star and the Favourites filter. */
  onFavourite?: (id: string, on: boolean) => void;
  /** Only offer orders supported by the underlying catalog. */
  sortOptions?: readonly SortId[];
  onSortChange?: (sort: SortId) => void;
  /** Rows in a list with their own details, play and management actions. */
  renderRow?: (
    item: LibraryItem,
    favourite: React.ReactNode,
    shown: LibraryItem[],
  ) => React.ReactNode;
  /** More controls after Favourites, Sort and View, on the same line. */
  toolbar?: React.ReactNode;
  /** Controls at the end of the toolbar line, such as a category. */
  toolbarEnd?: React.ReactNode;
  /**
   * A panel beside the rows for lists that draw their own rows: given the
   * rows shown, it returns the chosen one's details (nothing hides it).
   */
  aside?: (shown: LibraryItem[]) => React.ReactNode;
  asideLabel?: string;
  className?: string;
}) {
  const searchInput = React.useRef<HTMLInputElement>(null);
  const wide = useWideWorkspace('(min-width: 72rem)');
  const [sheet, setSheet] = React.useState(false);
  const [sort, setSort] = React.useState<SortId>(sortOptions?.[0] ?? 'library');
  const [favouritesOnly, setFavouritesOnly] = React.useState(false);
  const filtered = items.filter(
    (item) =>
      (!favouritesOnly || item.favourite) &&
      (item.searchText ?? `${item.title} ${item.caption ?? ''}`)
        .toLocaleLowerCase()
        .includes(query.trim().toLocaleLowerCase()),
  );
  const shown = sortable ? sortItems(filtered, sort) : filtered;
  const sortLabel = SORTS.find((s) => s.id === sort)!.label;
  const beside = layout === 'detail';
  const current = beside
    ? (shown.find((i) => i.id === selected) ?? (wide ? shown[0] : undefined))
    : undefined;
  const open = (id: string) => {
    onOpen(id);
    setSheet(true);
  };
  const details = (item: LibraryItem, showTitle: boolean) => (
    <LibraryDetail
      item={item}
      main={mainAction?.(item)}
      actions={actions}
      extra={detail?.(item)}
      tile={tile}
      showTitle={showTitle}
    />
  );
  const asideNode = shown.length > 0 && view === 'list' ? aside?.(shown) : null;
  const waiting = loading && items.length === 0;
  const count = waiting
    ? `Loading ${noun[1]}…`
    : shown.length === items.length
      ? `${items.length} ${items.length === 1 ? noun[0] : noun[1]}`
      : `${shown.length} of ${items.length} ${noun[1]}`;
  return (
    <div
      data-slot="library-list"
      className={cn(
        'grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-3',
        className,
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex min-h-touch min-w-36 flex-1 items-center gap-2 rounded-lg border border-input bg-background px-3 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring max-sm:grow-99 sm:min-w-48">
          <MagnifyingGlass
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground"
          />
          <input
            ref={searchInput}
            type="search"
            aria-label={searchLabels?.input ?? 'Search'}
            placeholder={searchLabels?.placeholder ?? 'Find…'}
            value={query}
            onChange={(event) => onQuery(event.target.value)}
            // The field's own frame shows focus; the input inside must not add a second ring.
            style={{ outline: 'none' }}
            className="min-h-touch min-w-0 flex-1 bg-transparent text-sm placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button
              type="button"
              aria-label={searchLabels?.clear ?? 'Clear search'}
              onClick={() => {
                onQuery('');
                searchInput.current?.focus();
              }}
              className="inline-flex size-touch shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          )}
        </label>
        {primary && (
          <span
            className={cn(
              'flex flex-wrap gap-2',
              // One button fits beside the search; more take their own row.
              layout === 'list' && 'max-sm:grow max-sm:[&>*]:flex-1',
            )}
          >
            {primary}
          </span>
        )}
      </div>
      {(toolbar ||
        toolbarEnd ||
        filters ||
        onView ||
        sortable ||
        onFavourite) && (
        // One row on a phone, moved sideways, so the list starts sooner.
        <div
          data-slot="filter-row"
          className="flex flex-wrap items-center justify-between gap-2 max-sm:-mx-3 max-sm:[scrollbar-width:none] max-sm:flex-nowrap max-sm:justify-start max-sm:overflow-x-auto max-sm:px-3 max-sm:py-1 max-sm:[&>*]:shrink-0"
        >
          {filters && onFilter && (
            <SegmentedControl
              size="sm"
              value={filter}
              onValueChange={onFilter}
              aria-label="Filter"
            >
              {filters.map((f) => (
                <Segment key={f.id} value={f.id}>
                  {f.label}
                </Segment>
              ))}
            </SegmentedControl>
          )}
          <span className="flex flex-wrap items-center gap-2 max-sm:flex-nowrap max-sm:[&>*]:shrink-0">
            {onFavourite && (
              <Toggle
                size="sm"
                pressed={favouritesOnly}
                onPressedChange={setFavouritesOnly}
              >
                <Star weight={favouritesOnly ? 'fill' : 'regular'} /> Favourites
              </Toggle>
            )}
            {sortable && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" variant="outline">
                    <ArrowsDownUp /> {sortLabel}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuLabel>Sort by</DropdownMenuLabel>
                  {SORTS.filter((s) =>
                    sortOptions
                      ? sortOptions.includes(s.id)
                      : s.id !== 'library',
                  ).map((s) => (
                    <DropdownMenuCheckboxItem
                      key={s.id}
                      checked={sort === s.id}
                      onSelect={() => {
                        setSort(s.id);
                        onSortChange?.(s.id);
                      }}
                    >
                      {s.label}
                    </DropdownMenuCheckboxItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {onView && (
              <SegmentedControl
                size="sm"
                value={view}
                onValueChange={(v) => onView(v as 'list' | 'artwork')}
                aria-label="View"
              >
                <Segment value="list">List</Segment>
                <Segment value="artwork">Artwork</Segment>
              </SegmentedControl>
            )}
            {toolbar}
          </span>
          {toolbarEnd && (
            <span className="flex flex-wrap items-center gap-2 max-sm:flex-nowrap sm:ml-auto max-sm:[&>*]:shrink-0">
              {toolbarEnd}
            </span>
          )}
        </div>
      )}
      <Caption as="span" role="status" className="text-sm">
        {count}
      </Caption>
      <div
        className={cn(
          'grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4',
          beside &&
            wide &&
            'grid-cols-[minmax(0,1fr)_minmax(0,24rem)] items-start',
          asideNode && 'grid-cols-[minmax(0,1fr)_24rem] items-start',
        )}
      >
        {waiting ? (
          <ul aria-hidden="true" className="m-0 grid list-none gap-2 p-0">
            {Array.from({ length: 6 }, (_, i) => (
              <li
                key={i}
                className="flex h-16 items-center gap-3 rounded-pad border border-border px-3"
              >
                <Skeleton className="size-10 shrink-0" />
                <Skeleton className={cn('h-4', i % 2 ? 'w-1/3' : 'w-1/2')} />
              </li>
            ))}
          </ul>
        ) : shown.length === 0 ? (
          !query.trim() && !favouritesOnly && emptyContent ? (
            emptyContent
          ) : (
            <EmptyState
              title={
                query
                  ? `Nothing matches “${query}”`
                  : favouritesOnly
                    ? 'No favourites here yet'
                    : empty.title
              }
            >
              {query
                ? 'Try fewer letters.'
                : favouritesOnly
                  ? 'Tap the star on anything you reach for often.'
                  : empty.text}
            </EmptyState>
          )
        ) : view === 'artwork' ? (
          <ul
            aria-label="Items"
            className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-3 p-0"
          >
            {shown.map((item) => (
              <li key={item.id} className="grid gap-1.5">
                <button
                  type="button"
                  aria-pressed={item.id === current?.id}
                  onClick={() => open(item.id)}
                  className={cn(
                    'grid gap-1.5 rounded-pad text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                    item.id === current?.id &&
                      '[&>span:first-child]:border-foreground [&>span:first-child]:shadow-raised',
                  )}
                >
                  <span className="grid aspect-square w-full place-items-center overflow-hidden rounded-pad border border-border bg-card">
                    {(() => {
                      const initial = (
                        <span className="font-display text-3xl font-semibold text-muted-foreground">
                          {item.title.slice(0, 1)}
                        </span>
                      );
                      return item.artworks?.length ? (
                        <ArtworkMosaic
                          sources={item.artworks}
                          fallback={initial}
                        />
                      ) : item.artwork ? (
                        <PictureOr
                          src={item.artwork}
                          alt=""
                          className="size-full object-cover"
                          fallback={initial}
                        />
                      ) : (
                        initial
                      );
                    })()}
                  </span>
                  <span className="truncate text-sm font-medium">
                    {item.title}
                  </span>
                  {item.caption && (
                    <Caption as="span" className="truncate text-xs">
                      {item.caption}
                    </Caption>
                  )}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <ul
            aria-label={noun[1]}
            className="@container/rows m-0 grid min-w-0 list-none grid-cols-[minmax(0,1fr)] gap-2 p-0"
          >
            {shown.map((item) => {
              const favourite = onFavourite && (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  className="max-sm:min-h-touch max-sm:min-w-touch"
                  aria-pressed={!!item.favourite}
                  aria-label={`Favourite ${item.title}`}
                  onClick={() => onFavourite(item.id, !item.favourite)}
                >
                  <Star weight={item.favourite ? 'fill' : 'regular'} />
                </Button>
              );
              if (renderRow)
                return (
                  <React.Fragment key={item.id}>
                    {renderRow(item, favourite, shown)}
                  </React.Fragment>
                );
              const active = item.id === (current?.id ?? selected);
              const main = mainAction?.(item);
              return (
                <LibraryRow
                  key={item.id}
                  item={item}
                  active={active}
                  onOpen={() => open(item.id)}
                  leading={
                    item.playable && onPlay ? (
                      <Button
                        size="icon"
                        variant="outline"
                        aria-label={`Play ${item.title}`}
                        onClick={() => onPlay(item.id)}
                        className="rounded-full"
                      >
                        <Play weight="fill" />
                      </Button>
                    ) : item.artwork ? (
                      <PictureOr
                        src={item.artwork}
                        alt=""
                        className="size-11 rounded-md border border-border object-cover"
                        fallback={pictureOf(item, tile)}
                      />
                    ) : (
                      pictureOf(item, tile)
                    )
                  }
                  actions={
                    <>
                      {favourite}
                      {main && (
                        <Button
                          size="sm"
                          variant="outline"
                          aria-label={`${main.label}: ${item.title}`}
                          onClick={() => main.run(item.id)}
                        >
                          {main.icon}
                          {main.short && (
                            <span className="sm:hidden">{main.short}</span>
                          )}
                          <span className="max-sm:sr-only">{main.label}</span>
                        </Button>
                      )}
                    </>
                  }
                />
              );
            })}
          </ul>
        )}
        {beside && wide && current && (
          <div className="sticky top-4 rounded-lg border border-border bg-card p-4">
            {details(current, true)}
          </div>
        )}
        {asideNode && (
          <aside
            aria-label={asideLabel}
            className="sticky top-4 rounded-lg border border-border bg-card p-4"
          >
            {asideNode}
          </aside>
        )}
      </div>
      {beside && !wide && (
        <Sheet open={sheet && Boolean(current)} onOpenChange={setSheet}>
          <SheetContent onOpenChange={setSheet}>
            <SheetHeader
              title={current?.title ?? ''}
              description={current?.caption}
            />
            <SheetBody>{current && details(current, false)}</SheetBody>
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
}
