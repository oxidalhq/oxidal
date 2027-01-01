// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  Faders,
  FileText,
  ListNumbers,
  MusicNote,
  SlidersHorizontal,
  Stack,
  Waveform,
} from '@phosphor-icons/react';
import {
  type ReactNode,
  useContext,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import {
  closeTool,
  type DockLayout,
  layoutOf,
  moveTool,
  openTools,
  placeOf,
  showTool,
} from '@oxidal/design-system/lib/dock-layout';
import { useVerticalRig } from '@oxidal/design-system/lib/use-media';
import { ToolLauncherContext } from '@oxidal/design-system/patterns/dock-context';
import { DockPlayer } from '@oxidal/design-system/patterns/dock-player';
import {
  DockSheet,
  type DockTool,
  DockZones,
} from '@oxidal/design-system/patterns/dock-zones';
import { MiniPlayer } from '@oxidal/design-system/widgets/mini-player';

import {
  BackingPanelBody,
  FullPlayerBody,
} from '../../components/media/PlayerSheet';
import {
  stateWord,
  usePlayerPosition,
  useSessionMedia,
} from '../../components/media/sessionMedia';
import { TimelineSaveStatus } from '../../components/media/SongTimelineSheet';
import { VenueEq } from '../../components/media/VenueEq';
import { TunerRailNote, TunerTool } from '../../GlobalTuner';
import { leaveScreen } from '../../lib/leaveGuard';
import { formatTime } from '../../lib/playerClock';
import { requestTuner } from '../../tunerNavigation';
import { LinkedSheet } from '../library/LinkedSheet';
import { setPresetSlot } from '../rig/PresetSlot';
import { DockPartsContext } from './dockParts';
import { StemsTool } from './StemsTool';
import {
  type DockToolId,
  OPEN_TOOL_EVENT,
  requestTool,
  type ToolRequest,
} from './toolNavigation';

/** The order tools are listed in, in the ☰ menu and a phone's sheet. */
const ORDER: DockToolId[] = [
  'player',
  'stems',
  'sheet',
  'setlist',
  'library',
  'tuner',
  'venue',
];

/** A phone's zones: none; its tools share one sheet. */
const EMPTY = layoutOf({});

/** Where the Rig's presets and set list draw themselves. */
function SetListSlot() {
  const [element, setElement] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setPresetSlot(element);
    return () => setPresetSlot(null);
  }, [element]);
  return <div ref={setElement} className="min-w-0" />;
}

/**
 * The tools kept beside every screen (C2): Player, Stems, Sheet, the Rig's
 * Set list, Tuner and Venue EQ in left, right and bottom zones, opened from
 * the capsule's ☰ menu; on a phone, one bottom sheet with a tab each. Moving,
 * folding or closing a tool sends nothing to the device: a playing track
 * and a running split carry on.
 * @see docs/interface.md
 */
export function AppDock({
  layout,
  onLayout: setLayout,
  focus = false,
  library,
  connected,
  stage,
  setList,
  placeBottom,
  children,
}: {
  layout: DockLayout;
  focus?: boolean;
  library?: ReactNode;
  onLayout: (layout: DockLayout) => void;
  connected: boolean;
  stage: boolean;
  /** The Rig offers its presets and set list as a tool. */
  setList: boolean;
  /** The screen does not place the bottom zone itself: put it under the page. */
  placeBottom: boolean;
  children: ReactNode;
}) {
  const phone = useVerticalRig();
  const media = useSessionMedia();
  const { player, shown, split } = media;
  const track = player?.track;
  const playing = shown === 'playing' || shown === 'stalled';
  const [expanded, setExpanded] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [tab, setTab] = useState<DockToolId>('player');
  // An unsaved Venue EQ edit is dropped some minutes after its panel closes,
  // so closing the panel asks first, as leaving the screen does.
  const onLayout = (next: DockLayout) => {
    const closes =
      placeOf(layout, 'venue') !== 'closed' &&
      placeOf(next, 'venue') === 'closed';
    if (closes && !phone) leaveScreen(() => setLayout(next));
    else setLayout(next);
  };
  const leaveTab = (go: () => void) => {
    if (sheetOpen && tab === 'venue') leaveScreen(go);
    else go();
  };

  const all: (DockTool & { id: DockToolId })[] = [
    {
      id: 'player',
      title: 'Player',
      icon: <MusicNote />,
      content:
        focus && !phone ? (
          <DockPlayer
            expanded={expanded}
            onExpandedChange={setExpanded}
            cued={!!track}
            compact={
              <BackingPanelBody
                docked
                stems={false}
                onFull={() => setExpanded(true)}
              />
            }
            full={<FullPlayerBody docked />}
          />
        ) : (
          <BackingPanelBody stems={false} />
        ),
      running: track && playing ? `${track.title} is playing` : undefined,
    },
    {
      id: 'stems',
      title: 'Stems',
      icon: <Faders />,
      content: <StemsTool />,
      running:
        split?.phase === 'running'
          ? `Splitting · ${split.percent}%`
          : undefined,
    },
    {
      id: 'sheet',
      title: 'Sheet',
      icon: <FileText />,
      content: phone ? (
        <div className="grid gap-2">
          <LinkedSheet />
          <PlayerStrip inSheet />
        </div>
      ) : (
        <LinkedSheet />
      ),
    },
    ...(setList
      ? [
          {
            id: 'setlist' as const,
            title: 'Set list',
            icon: <ListNumbers />,
            content: <SetListSlot />,
          },
        ]
      : []),
    ...(focus && library
      ? [
          {
            id: 'library' as const,
            title: 'Library',
            indicator: (
              <span
                className="rail-unsaved absolute top-1 right-1 hidden size-1.5 rounded-full bg-brand"
                title="Unsaved preset changes"
                aria-hidden="true"
              />
            ),
            icon: <Stack />,
            content: library,
          },
        ]
      : []),
    {
      id: 'tuner',
      title: 'Tuner',
      indicator: <TunerRailNote />,
      icon: <Waveform />,
      content: <TunerTool stage={stage} onStart={requestTuner} />,
    },
    {
      id: 'venue',
      title: 'Venue EQ',
      icon: <SlidersHorizontal />,
      content: <VenueEq connected={connected} />,
    },
  ];
  const offered = (id: DockToolId) => all.some((t) => t.id === id);

  const initialSide = (id: DockToolId) =>
    focus && ['sheet', 'setlist', 'library'].includes(id) ? 'left' : 'right';
  const open = (id: DockToolId, side?: 'left' | 'right') => {
    if (!offered(id)) return;
    // A phone has room for the whole tuner, so it starts listening at once.
    if (phone && id === 'tuner') return requestTuner();
    setTab(id);
    // A phone shows it in the sheet; the layout keeps it for a wider screen.
    onLayout(
      side ? moveTool(layout, id, side) : showTool(layout, id, initialSide(id)),
    );
    if (phone) setSheetOpen(true);
  };
  const openAll = (ids: DockToolId[]) => {
    const shown = ids.filter(offered);
    if (!shown[0]) return;
    setTab(shown[0]);
    // The first is placed last, so it is in front where they share a side.
    onLayout(
      shown.reduceRight(
        (next, id) => showTool(next, id, initialSide(id)),
        layout,
      ),
    );
    if (phone) setSheetOpen(true);
  };
  const toggle = (id: DockToolId) => {
    if (phone) {
      if (sheetOpen && tab === id) leaveTab(() => setSheetOpen(false));
      else if (sheetOpen) leaveTab(() => open(id));
      else open(id);
    } else {
      // A tool hidden in a folded dock or behind another tab is shown,
      // not closed: the menu reaches it the same way as a closed one.
      const place = placeOf(layout, id);
      const zone = place === 'closed' || place === 'float' ? null : place;
      const hidden =
        place === 'closed' ||
        (zone !== null &&
          (layout.zones[zone].collapsed || layout.zones[zone].active !== id));
      if (hidden) open(id);
      else onLayout(closeTool(layout, id, focus));
    }
  };

  // A phone shows one sheet at a time: the full player or a track's
  // details replace the dock's sheet.
  const [seenSheet, setSeenSheet] = useState(media.sheet);
  if (media.sheet !== seenSheet) {
    setSeenSheet(media.sheet);
    if (media.sheet && phone && sheetOpen) setSheetOpen(false);
  }

  // The menu's checked entries can stay the same when a tool moves.
  // Call the current handler so another shortcut cannot restore an old layout.
  const currentToggle = useRef(toggle);
  useLayoutEffect(() => {
    currentToggle.current = toggle;
  });

  // The capsule's ☰ menu lists every tool, ticked while it is open.
  const setEntries = useContext(ToolLauncherContext);
  const shownOn = (id: DockToolId) =>
    phone ? sheetOpen && tab === id : placeOf(layout, id) !== 'closed';
  const entries = all.map((t) => ({
    id: t.id,
    title: t.title,
    icon: t.icon,
    open: shownOn(t.id),
  }));
  const signature = JSON.stringify(entries.map((e) => [e.id, e.open]));
  const publish = useEffectEvent(() =>
    setEntries?.(
      entries.map((entry) => ({
        ...entry,
        toggle: () => currentToggle.current(entry.id),
      })),
    ),
  );
  useEffect(() => {
    publish();
  }, [signature]);
  useEffect(() => () => setEntries?.(null), [setEntries]);

  // Other screens open a tool by event (the capsule's now-playing part).
  const onOpenTool = useEffectEvent((request: ToolRequest) => {
    if (typeof request === 'string') open(request);
    else if (Array.isArray(request)) openAll(request);
    else open(request.id, request.side);
  });
  useEffect(() => {
    const on = (event: Event) =>
      onOpenTool((event as CustomEvent<ToolRequest>).detail);
    window.addEventListener(OPEN_TOOL_EVENT, on);
    return () => window.removeEventListener(OPEN_TOOL_EVENT, on);
  }, []);

  const inSheet = openTools(layout, ORDER).filter((id) =>
    offered(id as DockToolId),
  );
  const tabs = all.filter(
    (t) =>
      t.id === tab ||
      inSheet.includes(t.id) ||
      // With a track, the player, its stems and the sheet go together.
      (track && ['player', 'stems', 'sheet'].includes(t.id)),
  );
  const current = all.find((t) => t.id === tab) ?? all[0]!;
  // One tree at every width, so turning a phone or tablet keeps the page
  // (its drafts and open dialogs) as it is: a phone just shows no zones.
  return (
    <>
      <DockZones
        focus={focus}
        // Focus docks dim after 8 seconds alone; each dock's ⋯ menu can keep
        // it open or hide it until hovered instead.
        restAfter={focus ? 8000 : null}
        tools={all}
        layout={phone ? EMPTY : layout}
        onLayout={(next) => {
          if (!phone) onLayout(next);
        }}
      >
        {(parts) => (
          <DockPartsContext.Provider value={parts}>
            <div className="flex min-w-0 flex-1 flex-col">
              {children}
              {placeBottom && parts.bottom}
            </div>
          </DockPartsContext.Provider>
        )}
      </DockZones>
      {phone && (
        <DockSheet
          title={tab === 'player' && track ? track.title : current.title}
          open={sheetOpen}
          onOpenChange={(next) =>
            next ? setSheetOpen(true) : leaveTab(() => setSheetOpen(false))
          }
          active={tab}
          onActive={(id) => leaveTab(() => setTab(id as DockToolId))}
          tools={tabs}
        />
      )}
    </>
  );
}

/**
 * A phone's now-playing strip above the bottom tabs while a track is cued:
 * tap to open the Player in the dock sheet. Wider screens open the Player
 * from the capsule's now-playing part instead.
 * @see docs/interface.md
 */
export function PhoneMiniPlayer() {
  return useVerticalRig() ? <PlayerStrip /> : null;
}

/** The strip itself. Under a phone's chord sheet it has Stop, not Clear. */
function PlayerStrip({ inSheet = false }: { inSheet?: boolean }) {
  const media = useSessionMedia();
  const { at, length } = usePlayerPosition();
  const { player, shown, split, send, muted, notice, slow } = media;
  const track = player?.track;
  if (!media.ready || !track || shown === 'empty') return null;
  const playing = shown === 'playing' || shown === 'stalled';
  // Said in words whenever it is not simply playing (always on E-paper),
  // with why a running track is silent and why one cannot play.
  const note = [
    !playing || slow ? stateWord[shown] : null,
    shown === 'unavailable' ? player.reason : null,
    muted ? 'Output muted' : null,
    notice || null,
    split?.phase === 'running' ? `Splitting ${split.percent}%` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  // A cued track waits at its start; an ended one at its end.
  const place = shown === 'ready' ? 0 : shown === 'ended' ? length : at;
  return (
    <MiniPlayer
      title={track.title}
      position={formatTime(place)}
      duration={formatTime(length)}
      progress={length > 0 ? place / length : 0}
      playing={playing}
      onPlay={() => void send({ kind: 'play' })}
      onPause={() => void send({ kind: 'pause' })}
      {...(inSheet
        ? {
            onStop: () => void send({ kind: 'stop' }),
            className: 'sticky bottom-0 rounded-lg border px-3',
          }
        : { onClear: () => void send({ kind: 'clear' }) })}
      onOpen={() => requestTool('player')}
      note={note || undefined}
      status={
        <TimelineSaveStatus
          compact
          asset={track.id}
          track={media.tracks.find((item) => item.id === track.id)}
        />
      }
    />
  );
}

/** The playing track's place, keeping its own time so the page around it does not redraw. */
export function PlayerTime() {
  const { at } = usePlayerPosition();
  return <>{formatTime(at)}</>;
}
