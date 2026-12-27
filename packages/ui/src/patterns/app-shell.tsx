// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  ChartLine,
  Gear,
  Guitar,
  Stack,
  Waveform,
} from '@phosphor-icons/react';
import * as React from 'react';

import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { NoticeTray } from '../components/ui/notice-tray';
import { Caption, Eyebrow, Title } from '../components/ui/text';
import { cn } from '../lib/cn';
import { HealthStatus } from '../widgets/health-status';
import {
  type ResourceReadings,
  type ResourceState,
  ResourceStrip,
} from '../widgets/resource-strip';
import { type BarLevels, type BarTempo, DisplayBar } from './display-bar';
import {
  BarSlotContext,
  type LauncherEntry,
  LauncherSlotContext,
  ToolLauncherContext,
} from './dock-context';
import { type CapsuleMenuItem, FloatingCapsule } from './floating-capsule';
import { FocusNavigation } from './focus-navigation';

export type Destination = 'rig' | 'guitars' | 'library' | 'levels' | 'settings';

/** What the floating capsule needs from the app (`bar="capsule"`). */
export type CapsuleShell = {
  /** One word for the device, and whether something needs attention. */
  status: { word: string; problem?: boolean };
  muted: boolean;
  onMute: (muted: boolean) => void;
  muteDisabled?: boolean;
  /** The ☰ menu; the tool dock's tools join it as their own group. */
  menu: CapsuleMenuItem[][];
  /** Audio is running, and the guitar's input level: the capsule squeezes only while a guitar plays. */
  playing: boolean;
  inputLevel: number | null;
  /** Settings › Display › Keep the menu open while playing. */
  keepOpen: boolean;
  /** The Rig: the playing preset and its picker sit in the capsule. */
  rig: boolean;
  /** The preset's name, for the bubble and while the Rig shows Perform. */
  presetName?: string | null;
  menuNote?: string;
  media?: React.ComponentProps<typeof FloatingCapsule>['media'];
  midi?: { name: string; connected: boolean };
  wordmark?: string;
  /** The version and author, beside the Focus logo where the screen has room. */
  credit?: React.ReactNode;
  /** The wordmark goes home (the Rig) when pressed. */
  onHome?: () => void;
};

export function PlayingPreset({ name }: { name?: string | null }) {
  return name ? (
    <span className="inline-flex max-w-full min-w-0 items-center gap-2 align-middle">
      <Badge tone="live" size="sm">
        Live
      </Badge>
      <span className="truncate">{name}</span>
    </span>
  ) : (
    <span>No preset playing</span>
  );
}

const DESTINATIONS: {
  id: Destination;
  label: string;
  icon: React.ReactNode;
}[] = [
  { id: 'rig', label: 'Rig', icon: <Waveform /> },
  { id: 'guitars', label: 'Guitars', icon: <Guitar /> },
  { id: 'library', label: 'Library', icon: <Stack /> },
  { id: 'levels', label: 'Levels', icon: <ChartLine /> },
  { id: 'settings', label: 'Settings', icon: <Gear /> },
];

/** True from tablet width up. Read once on first render so the bar does not flash. */
function useWide() {
  const query = '(min-width: 768px)';
  const [wide, setWide] = React.useState(
    () => typeof window !== 'undefined' && !!window.matchMedia?.(query).matches,
  );
  React.useEffect(() => {
    if (!window.matchMedia) return;
    const list = window.matchMedia(query);
    const update = () => setWide(list.matches);
    update();
    list.addEventListener('change', update);
    return () => list.removeEventListener('change', update);
  }, []);
  return wide;
}

/**
 * The frame every screen sits in (D-3): the ink masthead with the wordmark,
 * what is playing, and the five destinations as ghost buttons on `md+`;
 * below `md` the destinations move to a bottom bar with icon and label,
 * the masthead keeps the wordmark and the now-playing line. By default the
 * full resource strip sits below the masthead. The Simple display preference
 * puts a compact health indicator in the masthead. The notice tray
 * floats under it.
 */
export function AppShell({
  destination,
  onNavigate,
  nowPlaying,
  bottomBar,
  readings,
  onRigHealth,
  resourceState = 'live',
  resourceConnected = resourceState !== 'disconnected',
  resourceLabel,
  status = 'detailed',
  bar = 'classic',
  capsule,
  tempo,
  levels,
  onSearch,
  children,
  className,
}: {
  destination: Destination;
  onNavigate: (destination: Destination) => void;
  nowPlaying?: React.ReactNode;
  /** Persistent tools above the phone navigation, using the same reserved area. */
  bottomBar?: React.ReactNode;
  readings: ResourceReadings;
  onRigHealth?: () => void;
  resourceState?: ResourceState;
  resourceConnected?: boolean;
  resourceLabel?: string;
  /** Simple shows one health word in the masthead; Detailed shows the full strip. */
  status?: 'simple' | 'detailed';
  /**
   * `display` replaces the masthead and the resource strip with the display
   * bar on tablet width and wider; narrower screens keep the classic masthead.
   */
  bar?: 'classic' | 'display' | 'capsule' | 'focus';
  /**
   * `capsule` replaces the masthead and the resource strip with the
   * wordmark and the floating capsule on every width; a phone keeps its
   * bottom tabs.
   */
  capsule?: CapsuleShell;
  /** Shown in the display bar. */
  tempo?: BarTempo;
  levels?: BarLevels | null;
  /** Opens the one search from the display bar. */
  onSearch?: () => void;
  children: React.ReactNode;
  className?: string;
}) {
  // The tool dock draws its buttons here, in the masthead.
  const [tools, setTools] = React.useState<HTMLElement | null>(null);
  const [identity, setIdentity] = React.useState<HTMLElement | null>(null);
  const [actions, setActions] = React.useState<HTMLElement | null>(null);
  const [extras, setExtras] = React.useState<HTMLElement | null>(null);
  const [toolEntries, setToolEntries] = React.useState<LauncherEntry[] | null>(
    null,
  );
  const wide = useWide();
  const focus = bar === 'focus' && !!capsule;
  const floating = focus || (bar === 'capsule' && !!capsule);
  const display = bar === 'display' && wide;
  const rigInCapsule = floating && !!capsule?.rig;
  const barSlots = React.useMemo(
    () =>
      rigInCapsule
        ? // A phone shows the extras in a tray under the opened capsule.
          { identity, actions, extras, capsule: true }
        : display
          ? { identity, actions }
          : null,
    [rigInCapsule, display, identity, actions, extras],
  );
  const toolMenu: CapsuleMenuItem[][] = toolEntries?.length
    ? [
        toolEntries.map((entry) => ({
          id: `tool-${entry.id}`,
          label: entry.title,
          icon: entry.icon,
          checked: entry.open,
          onSelect: entry.toggle,
        })),
      ]
    : [];
  const frame = React.useRef<HTMLDivElement>(null);
  const bottom = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const container = bottom.current;
    const shell = frame.current;
    if (!container || !shell) return;
    const measure = () =>
      shell.style.setProperty(
        '--app-bottom-height',
        `${container.getBoundingClientRect().height}px`,
      );
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);
  const health = (
    <aside
      aria-label="DSP and system resources"
      data-connected={resourceConnected}
    >
      {resourceLabel && (
        <span className="sr-only" data-testid="resource-state">
          {resourceLabel}
        </span>
      )}
      <HealthStatus
        onRigHealth={onRigHealth}
        readings={readings}
        state={resourceState}
        onDetails={() => onNavigate('levels')}
        className="h-control-xs border-transparent bg-transparent px-2 [@media(pointer:coarse)]:min-h-touch"
      />
    </aside>
  );
  return (
    <div
      ref={frame}
      data-slot="app-shell"
      data-destination={destination}
      className={cn(
        'grid min-h-dvh grid-cols-1 grid-rows-[auto_auto_minmax(0,1fr)] bg-background text-foreground',
        className,
      )}
    >
      {focus ? (
        <FocusNavigation
          identity={setIdentity}
          actions={setActions}
          extras={setExtras}
          health={health}
          onNavigate={onNavigate}
          onSearch={() => onSearch?.()}
          presetName={capsule.presetName}
          wordmark={capsule.wordmark}
          credit={capsule.credit}
          muted={capsule.muted}
          onMute={capsule.onMute}
          muteDisabled={capsule.muteDisabled}
          menu={[...toolMenu, ...capsule.menu]}
        />
      ) : floating && capsule ? (
        <div
          data-slot="capsule-header"
          className="pointer-events-none sticky top-0 z-strip h-16 pt-[var(--safe-top)]"
        >
          {/* A short fade keeps the capsule readable over the page. */}
          <div
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-20 bg-linear-to-b from-background via-background/80 to-transparent [[data-display=epaper]_&]:hidden"
          />
          <FloatingCapsule
            className="absolute inset-x-0 top-[calc(0.5rem+var(--safe-top))]"
            destination={destination}
            onNavigate={(to) => to !== 'tools' && onNavigate(to)}
            status={capsule.status}
            muted={capsule.muted}
            onMute={capsule.onMute}
            muteDisabled={capsule.muteDisabled}
            onSearch={() => onSearch?.()}
            statusDetails={health}
            menu={[...toolMenu, ...capsule.menu]}
            menuNote={capsule.menuNote}
            playing={capsule.playing}
            inputLevel={capsule.inputLevel}
            keepOpen={capsule.keepOpen}
            media={capsule.media}
            midi={capsule.midi}
            wordmark={capsule.wordmark}
            onHome={capsule.onHome}
            statusAlways={status === 'detailed'}
            preset={
              capsule.rig
                ? {
                    name: capsule.presetName ?? 'No preset playing',
                    picker: (
                      <>
                        <span
                          ref={setIdentity}
                          data-slot="capsule-preset"
                          className="peer contents"
                        />
                        {/* While the Rig shows Perform, the name alone. */}
                        <span className="hidden max-w-[16rem] truncate px-2 text-sm font-semibold peer-empty:inline">
                          {capsule.presetName ?? 'No preset playing'}
                        </span>
                      </>
                    ),
                  }
                : undefined
            }
            actions={
              capsule.rig ? (
                <span
                  ref={setActions}
                  data-slot="capsule-actions"
                  data-capsule-slot=""
                  // Whatever the screen puts here takes the capsule's height.
                  className="contents [&_button]:h-control-xs [&_button]:min-h-control-xs [&_button]:px-2 [&_button]:text-sm [&_button_svg]:size-4 [@media(pointer:coarse)]:[&_button]:h-auto [@media(pointer:coarse)]:[&_button]:min-h-touch"
                />
              ) : undefined
            }
            openExtras={
              capsule.rig ? (
                <span
                  ref={setExtras}
                  data-slot="capsule-extras"
                  data-capsule-slot=""
                  // Whatever the screen puts here takes the capsule's height.
                  className="contents [&_button]:h-control-xs [&_button]:min-h-control-xs [&_button]:px-2 [&_button]:text-sm [&_button_svg]:size-4 [@media(pointer:coarse)]:[&_button]:h-auto [@media(pointer:coarse)]:[&_button]:min-h-touch"
                />
              ) : undefined
            }
          />
        </div>
      ) : display ? (
        <DisplayBar
          destination={destination}
          onNavigate={onNavigate}
          nowPlaying={nowPlaying}
          tempo={tempo}
          levels={levels}
          onSearch={onSearch}
          readings={readings}
          state={resourceState}
          resourceLabel={resourceLabel}
          setIdentity={setIdentity}
          setActions={setActions}
          setTools={setTools}
        />
      ) : (
        <header className="sticky top-0 z-strip flex items-center gap-3 bg-enclosure px-page pt-[var(--safe-top)] text-enclosure-foreground">
          <a
            href="#rig"
            aria-label="Oxidal home"
            onClick={(event) => {
              if (
                event.button ||
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey ||
                event.altKey
              )
                return;
              event.preventDefault();
              onNavigate('rig');
            }}
            className="flex h-12 shrink-0 items-center"
          >
            <img
              src="/brand/wordmark-white.svg"
              alt=""
              className="h-5 w-auto"
            />
          </a>
          <div className="min-w-0 flex-1 truncate text-sm text-enclosure-foreground/80">
            {nowPlaying}
          </div>
          <nav
            aria-label="Instrument navigation"
            className="hidden items-center gap-1 md:flex [@media(pointer:coarse)]:gap-[max(8px,0.5rem)]"
          >
            {DESTINATIONS.map((item) => (
              <Button
                key={item.id}
                variant="ghost"
                size="sm"
                aria-current={destination === item.id ? 'page' : undefined}
                onClick={() => onNavigate(item.id)}
                // On a tablet the words stay and the icons make room.
                className="text-enclosure-foreground/70 hover:text-enclosure-foreground aria-[current=page]:bg-enclosure-border aria-[current=page]:text-enclosure-foreground max-lg:[&_svg]:hidden"
              >
                {item.icon}
                {item.label}
              </Button>
            ))}
          </nav>
          {/* What the device is doing and what you keep open sit together, last. */}
          <span
            aria-hidden="true"
            className="hidden h-6 w-px shrink-0 bg-enclosure-border md:block"
          />
          {status === 'simple' && (
            <aside
              aria-label="DSP and system resources"
              data-connected={resourceConnected}
            >
              {resourceLabel && (
                <span className="sr-only" data-testid="resource-state">
                  {resourceLabel}
                </span>
              )}
              <HealthStatus
                readings={readings}
                state={resourceState}
                onDetails={() => onNavigate('levels')}
                className="shrink-0 border-enclosure-border bg-enclosure text-enclosure-foreground hover:bg-enclosure-border"
              />
            </aside>
          )}
          <div ref={setTools} data-slot="shell-tools" className="contents" />
        </header>
      )}
      <div className="sticky top-[calc(3rem+var(--safe-top))] z-strip">
        {status === 'detailed' && !display && !floating && (
          <aside
            aria-label="DSP and system resources"
            data-connected={resourceConnected}
          >
            {resourceLabel && (
              <span className="sr-only" data-testid="resource-state">
                {resourceLabel}
              </span>
            )}
            <ResourceStrip readings={readings} state={resourceState} />
          </aside>
        )}
        <NoticeTray
          placement="inline"
          className="absolute top-full right-page z-tray mt-2 w-[calc(100%-2*var(--spacing-page))]"
        />
      </div>
      <main
        data-slot="app-content"
        className="m-0 w-full max-w-none min-w-0 p-0 pb-[calc(var(--app-bottom-height,4.5rem)+var(--spacing-page))]"
      >
        <ToolLauncherContext.Provider value={floating ? setToolEntries : null}>
          <LauncherSlotContext.Provider value={tools}>
            <BarSlotContext.Provider value={barSlots}>
              {children}
            </BarSlotContext.Provider>
          </LauncherSlotContext.Provider>
        </ToolLauncherContext.Provider>
      </main>
      <div
        ref={bottom}
        data-slot="app-bottom"
        className="fixed inset-x-0 bottom-0 z-strip bg-raised pb-[var(--safe-bottom)]"
      >
        {bottomBar}
        {!focus && (
          <nav
            aria-label="Instrument navigation"
            className="grid grid-cols-5 border-t border-border bg-raised md:hidden"
          >
            {DESTINATIONS.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-current={destination === item.id ? 'page' : undefined}
                onClick={() => onNavigate(item.id)}
                className="grid min-h-touch justify-items-center gap-0.5 py-1.5 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring aria-[current=page]:text-foreground [&_svg]:size-5"
              >
                {item.icon}
                <span className="small-caps text-xs font-medium">
                  {item.label}
                </span>
              </button>
            ))}
          </nav>
        )}
      </div>
    </div>
  );
}

/** Eyebrow, the name of the screen or thing, a caption, and the actions. */
export function PageHeading({
  eyebrow,
  title,
  caption,
  actions,
  size = 'md',
  className,
}: {
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  caption?: React.ReactNode;
  actions?: React.ReactNode;
  size?: 'md' | 'lg';
  className?: string;
}) {
  return (
    <header
      data-slot="page-heading"
      className={cn(
        'flex flex-wrap items-end justify-between gap-x-4 gap-y-2 px-page pt-4 pb-2',
        className,
      )}
    >
      <div className="grid min-w-0 gap-0.5">
        {eyebrow && <Eyebrow>{eyebrow}</Eyebrow>}
        <Title size={size} className="truncate">
          {title}
        </Title>
        {caption && <Caption>{caption}</Caption>}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      )}
    </header>
  );
}
