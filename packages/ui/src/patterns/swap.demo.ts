// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import * as React from 'react';

import type { ToneCatalogue, ToneSearch, ToneSelect } from './model-browser';
import type { ModelChoice } from './swap-sheet';

const PER_PAGE = 2;
const FEED_SIZE = 10;
const FAVOURITES = ['t3k-dumble', 't3k-deluxe', 't3k-1969'];

/** Stands in for the device's TONE3000 downloads: each takes about half a second. */
export function useModelDownloads(initial: ModelChoice[]) {
  const [models, setModels] = React.useState(initial);
  const [downloads, setDownloads] = React.useState<Record<string, number>>({});
  const timers = React.useRef<ReturnType<typeof setInterval>[]>([]);
  React.useEffect(() => {
    const running = timers.current;
    return () => running.forEach(clearInterval);
  }, []);
  const onGet = (choice: ModelChoice) => {
    let progress = 0;
    setDownloads((d) => ({ ...d, [choice.id]: progress }));
    const timer = setInterval(() => {
      progress += 25;
      if (progress <= 100) {
        setDownloads((d) => ({ ...d, [choice.id]: progress }));
        return;
      }
      clearInterval(timer);
      setDownloads((d) => {
        const next = { ...d };
        delete next[choice.id];
        return next;
      });
      setModels((all) =>
        all.map((m) => (m.id === choice.id ? { ...m, downloaded: true } : m)),
      );
    }, 120);
    timers.current.push(timer);
  };
  const [search, setSearch] = React.useState<ToneSearch>({
    query: '',
    collection: 'trending',
    gear: null,
  });
  const [page, setPage] = React.useState(1);
  const onSearch = React.useCallback((next: ToneSearch) => {
    setSearch(next);
    setPage(1);
  }, []);
  const singlePage =
    search.collection === 'trending' || search.collection === 'latest';
  const words = singlePage ? '' : search.query.toLowerCase();
  const listed = models.filter(
    (m) =>
      m.from === 'tone3000' &&
      // Captures picked in the TONE3000 window only show once downloaded.
      (!m.id.startsWith('t3k-pick') || search.collection === 'downloaded') &&
      (!search.gear || m.gear === search.gear) &&
      `${m.label} ${m.caption} ${m.creator ?? ''}`
        .toLowerCase()
        .includes(words) &&
      (search.collection === 'favorites'
        ? FAVOURITES.includes(m.id)
        : search.collection === 'downloaded'
          ? m.downloaded
          : search.collection !== 'created'),
  );
  const found = search.collection === 'latest' ? listed.reverse() : listed;
  const catalogue: ToneCatalogue = {
    status: {
      state: 'ready',
      page,
      totalPages: singlePage
        ? 1
        : Math.max(1, Math.ceil(found.length / PER_PAGE)),
    },
    results: found.slice(0, singlePage ? FEED_SIZE : page * PER_PAGE),
    onSearch,
    onMore: () => setPage((p) => p + 1),
    onSignIn: () => {},
    onRetry: () => {},
  };
  return { models, setModels, downloads, onGet, catalogue };
}

/** Captures the stand-in TONE3000 window hands back, one per visit. */
const PICKS: ModelChoice[] = [
  {
    id: 't3k-pick-2203',
    label: 'Master volume 2203',
    caption: 'NAM · Standard · 48 kHz',
    kind: 'amp',
    from: 'tone3000',
    creator: 'Porch Tones',
    gear: 'amp',
    size: 'Standard',
    loudness: -2,
  },
  {
    id: 't3k-pick-tweed',
    label: 'Tweed deluxe, edge of breakup',
    caption: 'NAM · Lite · 48 kHz',
    kind: 'amp',
    from: 'tone3000',
    creator: 'Jane Capture',
    gear: 'amp-cab',
    size: 'Lite',
    loudness: -6,
  },
  {
    id: 't3k-pick-greenback',
    label: '4x12 Greenbacks, SM57 off axis',
    caption: 'IR · 48 kHz',
    kind: 'cab',
    from: 'tone3000',
    creator: 'Porch Tones',
    gear: 'cab',
    loudness: -1,
  },
  {
    id: 't3k-pick-klone',
    label: 'Gold overdrive, low gain',
    caption: 'NAM · Standard · 48 kHz',
    kind: 'pedal',
    from: 'tone3000',
    creator: 'Jane Capture',
    gear: 'pedal',
    size: 'Standard',
    loudness: -3,
  },
];

/**
 * Stands in for TONE3000's own catalogue window: Open waits a moment, as
 * picking would, then hands back the next capture of that kind.
 */
export function useToneSelect(
  store: ReturnType<typeof useModelDownloads>,
  {
    purpose = 'try',
    start = 'closed',
  }: { purpose?: ToneSelect['purpose']; start?: ToneSelect['state'] } = {},
): ToneSelect {
  const [state, setState] = React.useState<ToneSelect['state']>(start);
  const [ids, setIds] = React.useState<string[]>([]);
  const timer = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  React.useEffect(() => () => clearTimeout(timer.current), []);
  const { setModels } = store;
  const open = (kind?: ModelChoice['kind']) => {
    setState('waiting');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const next = PICKS.find(
        (p) => (!kind || p.kind === kind) && !ids.includes(p.id),
      );
      setState('closed');
      if (!next) return;
      setModels((all) =>
        all.some((m) => m.id === next.id) ? all : [...all, next],
      );
      setIds((all) => [next.id, ...all]);
    }, 1500);
  };
  return {
    state,
    purpose,
    picked: ids
      .map((id) => store.models.find((m) => m.id === id))
      .filter((m): m is ModelChoice => !!m),
    onOpen: open,
    onOpenInTab: () => open(),
    onCancel: () => {
      clearTimeout(timer.current);
      setState('closed');
    },
  };
}
