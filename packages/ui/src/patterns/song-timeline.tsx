// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  ArrowsHorizontal,
  ArrowUUpLeft,
  Faders,
  Gradient,
  Guitar,
  HandPalm,
  MagnifyingGlassMinus,
  MagnifyingGlassPlus,
  Minus,
  Pause,
  Play,
  Plus,
  Scissors,
  Trash,
  X,
} from '@phosphor-icons/react';
import * as React from 'react';

import { Button } from '../components/ui/button';
import { Segment, SegmentedControl } from '../components/ui/segmented';
import { Switch } from '../components/ui/switch';
import { Caption, Label } from '../components/ui/text';
import { cn } from '../lib/cn';
import {
  APART,
  changeAt,
  changePart,
  fineTime,
  inOrder,
  quieter,
  readTime,
  removeClip,
  type SongChange,
  splitAt,
  stepFor,
  toMs,
  whoPlays,
} from '../lib/song-changes';
import { formatTime } from '../lib/time';

export type TimelinePreset = {
  id: string;
  name: string;
  scenes: { id: string; name: string }[];
  /** Kept loaded, so that switching leaves no gap. */
  loaded: boolean;
};
export type Peaks = (from: number, to: number, count: number) => number[];
type Part = { from: number; to: number };
type Tool = 'trim' | 'sound' | 'track' | 'fade';

/** One nudge with a button or an arrow key. */
const NUDGE = 0.01;
const FADES = [0, 1, 2, 4];
const QUIETER = [-6, -12, -18];
/** Room for the lanes and the settings beside each other. */
const WIDE = 720;
/** Pixels for one second on a small screen, before zooming. */
const SMALL_SCALE = 5;
/** Enough to see single milliseconds. */
const MOST_ZOOM = 512;
const zoomBy = (zoom: number, by: number) =>
  Math.max(1, Math.min(MOST_ZOOM, zoom * by));

/**
 * The song as clips. On a small screen the song slides under a fixed line: tap
 * a clip, then a tool. With more room, every part of the track has a lane, clip
 * edges are dragged, and all settings stay beside the lanes.
 */
export function SongTimeline(props: {
  duration: number;
  position: number;
  /** Heights from 0 to 1 for one stretch of the song, as fine as asked for. */
  peaks: Peaks;
  changes: SongChange[];
  presets: TimelinePreset[];
  /** Parts of the split song, empty before splitting. */
  parts: string[];
  /** Off keeps the clips but leaves the rig and the mix alone. */
  following: boolean;
  onFollowing: (on: boolean) => void;
  onChanges: (changes: SongChange[]) => void;
  onSeek: (time: number) => void;
  playing: boolean;
  onPlaying: (on: boolean) => void;
  /** Keep the recovery actions by the playhead, above a tall clip editor. */
  recovery?: React.ReactNode;
  status?: React.ReactNode;
  /** A report from the player takes priority over the planned clip. */
  playbackWarning?: string;
  /** Unsaved clip settings can differ from what the player follows. */
  draft?: boolean;
  /** Preset and scene in the rig now; the first clip starts with these. */
  rig: { preset: string; scene: string };
}) {
  const { duration, position, changes, presets, parts, onSeek } = props;
  const root = React.useRef<HTMLElement>(null);
  const [width, setWidth] = React.useState(0);
  const [zoom, setZoom] = React.useState(1);
  const [picked, setPicked] = React.useState<string | null>(null);
  const [tool, setTool] = React.useState<Tool | null>(null);
  const [part, setPart] = React.useState<Part | null>(null);
  const [past, setPast] = React.useState<SongChange[][]>([]);
  // One drag or a run of nudges on the same edge is one Undo step.
  const last = React.useRef('');
  React.useLayoutEffect(() => {
    const box = root.current!;
    const measure = () => setWidth(box.clientWidth);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(box);
    return () => watch.disconnect();
  }, []);
  // Pinch on a touch screen or a trackpad. The browser would zoom the page.
  React.useEffect(() => {
    const box = root.current!;
    let apart = 0;
    const gap = ({ touches: [a, b] }: TouchEvent) =>
      Math.hypot(a!.clientX - b!.clientX, a!.clientY - b!.clientY);
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      setZoom((z) => zoomBy(z, Math.exp(-event.deltaY / 100)));
    };
    const start = (event: TouchEvent) => {
      if (event.touches.length === 2) apart = gap(event);
    };
    const pinch = (event: TouchEvent) => {
      if (event.touches.length !== 2 || !apart) return;
      event.preventDefault();
      const next = gap(event);
      const by = next / apart;
      apart = next;
      setZoom((z) => zoomBy(z, by));
    };
    box.addEventListener('wheel', wheel, { passive: false });
    box.addEventListener('touchstart', start, { passive: true });
    box.addEventListener('touchmove', pinch, { passive: false });
    return () => {
      box.removeEventListener('wheel', wheel);
      box.removeEventListener('touchstart', start);
      box.removeEventListener('touchmove', pinch);
    };
  }, []);

  const wide = width >= WIDE;
  const clips: SongChange[] = changes.length
    ? inOrder(changes)
    : [{ ...props.rig, id: 'start', at: 0, room: {}, rest: false, fade: 0 }];
  const active = changeAt(clips, position);
  const now = active ?? clips[0]!;
  const next = clips.find((clip) => clip.at > position);
  const clip = clips.find((c) => c.id === picked) ?? now;
  const index = clips.indexOf(clip);
  const after = clips[index + 1];
  const nameOf = (id: string) =>
    presets.find((preset) => preset.id === id)?.name ?? 'Missing preset';
  const sceneOf = (c: SongChange) => {
    const scenes = presets.find((preset) => preset.id === c.preset)?.scenes;
    const base = scenes?.find((scene) => scene.id === c.scene)?.name;
    if (!c.morphTarget) return base;
    const target = scenes?.find((scene) => scene.id === c.morphTarget)?.name;
    return `${base ?? c.scene} → ${target ?? c.morphTarget}`;
  };
  const sound = (c: SongChange) =>
    c.rest
      ? 'Rest'
      : [nameOf(c.preset), sceneOf(c)].filter(Boolean).join(' · ');

  function save(to: SongChange[], step = '') {
    if (!step || step !== last.current) setPast((all) => [...all, changes]);
    last.current = step;
    props.onChanges(inOrder(to));
  }
  const edit = (id: string, patch: Partial<SongChange>, step?: string) =>
    save(
      clips.map((c) => {
        if (c.id !== id) return c;
        const next = { ...c, ...patch };
        if (next.preset !== c.preset) delete next.savedPreset;
        if (
          next.rest ||
          next.scene !== c.scene ||
          next.preset !== c.preset ||
          !next.morphTarget
        )
          delete next.morphTarget;
        return next;
      }),
      step,
    );
  const snap = (time: number) => Math.max(0, Math.min(duration, toMs(time)));
  function move(id: string, at: number) {
    const i = clips.findIndex((c) => c.id === id);
    if (i < 1) return;
    const from = clips[i - 1]!.at + APART;
    const to = (clips[i + 1]?.at ?? duration) - APART;
    edit(id, { at: Math.max(from, Math.min(to, snap(at))) }, 'move ' + id);
  }
  const cut = crypto.randomUUID();
  const halves =
    snap(position) <= duration - APART
      ? splitAt(clips, snap(position), cut)
      : null;
  function split() {
    if (!halves) return;
    save(halves);
    setPicked(cut);
  }
  function remove() {
    if (!changes.length) return;
    save(removeClip(clips, clip.id));
    setPicked(null);
    setTool(null);
  }
  function undo() {
    if (!past.length) return;
    props.onChanges(past.at(-1)!);
    setPast(past.slice(0, -1));
    last.current = '';
  }
  function changeRange() {
    if (!part) return;
    const made = changePart(clips, part, duration, props.rig, () =>
      crypto.randomUUID(),
    );
    save(made.changes);
    setPicked(made.id);
    setPart(null);
  }

  const missing = clips.filter(
    (c) => !c.rest && !presets.find((p) => p.id === c.preset)?.loaded,
  );
  const current = () => {
    if (props.playbackWarning)
      return ['Playback warning', props.playbackWarning];
    if (props.draft)
      return ['Unsaved draft', props.following ? sound(now) : 'Follow off'];
    if (!props.following) return ['Follow off', 'Play manually'];
    if (!active) return ['Before the first clip', 'Play manually'];
    if (missing.includes(active))
      return ['Previous sound', nameOf(active.preset) + ' is not loaded'];
    return [
      sound(now),
      parts.length || now.rest ? whoPlays(now) : 'Not split into stems',
    ];
  };
  const [headline, detail] = current();
  const lanes = wide
    ? parts
    : parts.filter((p) => clips.some((c) => !c.rest && p in c.room));
  const edges = (
    <>
      <Edge
        label="From"
        at={clip.at}
        fixed={!index}
        onMove={(at) => move(clip.id, at)}
      />
      <Edge
        label="To"
        at={after?.at ?? duration}
        fixed={!after}
        onMove={(at) => move(after!.id, at)}
      />
    </>
  );
  const settings = { clip, after, presets, parts, edit };
  const lanesProps = {
    ...props,
    clips,
    lanes,
    clip,
    now,
    nameOf,
    sceneOf,
    move,
    onPick: (id: string) => {
      setPicked(id);
      setPart(null);
    },
  };

  return (
    <section
      ref={root}
      aria-label="Song timeline"
      className="flex min-h-0 w-full min-w-0 flex-1 flex-col gap-3 outline-none"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (
          (event.target as Element).closest(
            'input, select, textarea, [role=radiogroup], [role=combobox]',
          )
        )
          return;
        const key = event.key.toLowerCase();
        const command = event.metaKey || event.ctrlKey;
        if (command && key === 'z') undo();
        else if (command || event.altKey) return;
        else if (key === 's') split();
        else if (key === 'delete' || key === 'backspace') remove();
        else if (
          key === ' ' &&
          !(event.target as Element).closest('button, [role=switch]')
        )
          props.onPlaying(!props.playing);
        else return;
        event.preventDefault();
      }}
    >
      <header className="flex items-center justify-between gap-3">
        <div
          role="group"
          className="grid min-w-0"
          aria-label="Timeline at playhead"
          aria-live={props.playbackWarning ? undefined : 'polite'}
        >
          <strong className="truncate text-lg font-semibold">{headline}</strong>
          <span
            role={props.playbackWarning ? 'alert' : undefined}
            className="text-sm wrap-anywhere text-muted-foreground"
          >
            {detail}
          </span>
        </div>
        <label className="flex shrink-0 items-center gap-2 text-sm font-medium">
          Follow
          <Switch
            aria-label="Follow the timeline"
            checked={props.following}
            onCheckedChange={props.onFollowing}
          />
        </label>
      </header>
      {props.recovery}

      <div className="flex items-center gap-1">
        <Button
          size="icon"
          aria-label={props.playing ? 'Pause' : 'Play'}
          onClick={() => props.onPlaying(!props.playing)}
        >
          {props.playing ? <Pause aria-hidden /> : <Play aria-hidden />}
        </Button>
        <span className="px-2 font-mono text-sm tabular-nums">
          {fineTime(position, zoom > 1)}
          <span className="text-muted-foreground">
            {' '}
            / {formatTime(duration)}
          </span>
        </span>
        {wide && (
          <>
            <Button variant="ghost" disabled={!halves} onClick={split}>
              <Scissors aria-hidden />
              Split
            </Button>
            {part && (
              <div
                role="group"
                aria-label="Selected part"
                className="flex items-center gap-2"
              >
                <Button onClick={changeRange}>
                  Change {fineTime(part.from)} – {fineTime(part.to)}
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Clear selection"
                  onClick={() => setPart(null)}
                >
                  <X aria-hidden />
                </Button>
              </div>
            )}
          </>
        )}
        <span className="flex-1" />
        <Button
          variant="ghost"
          size="icon"
          aria-label="Undo"
          disabled={!past.length}
          onClick={undo}
        >
          <ArrowUUpLeft aria-hidden />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Zoom out"
          disabled={zoom === 1}
          onClick={() => setZoom(zoomBy(zoom, 0.5))}
        >
          <MagnifyingGlassMinus aria-hidden />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Zoom in"
          disabled={zoom === MOST_ZOOM}
          onClick={() => setZoom(zoomBy(zoom, 2))}
        >
          <MagnifyingGlassPlus aria-hidden />
        </Button>
      </div>

      {wide ? (
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_18.5rem] items-start gap-6">
          <div className="grid min-w-0 gap-3">
            <WideLanes
              {...lanesProps}
              zoom={zoom}
              part={part}
              onPart={setPart}
            />
            <Caption>
              Drag across the waveform to select a part. Zoom in for finer cuts.
              Space plays, S splits, Delete removes the clip.
            </Caption>
          </div>
          <aside
            aria-label="Clip settings"
            className="grid gap-5 rounded-lg bg-card p-4"
          >
            <h2 className="truncate font-semibold">{sound(clip)}</h2>
            <div className="grid gap-2">{edges}</div>
            <RestChoice {...settings} />
            {!clip.rest && <SoundTool {...settings} />}
            {!clip.rest && <TrackTool {...settings} />}
            <FadeTool {...settings} />
            <div className="flex flex-wrap gap-2">
              {index > 0 && (
                <Button
                  variant="outline"
                  onClick={() => onSeek(Math.max(0, clip.at - 4))}
                >
                  Hear the switch
                </Button>
              )}
              <Button
                variant="ghost"
                disabled={!changes.length}
                onClick={remove}
              >
                <Trash aria-hidden />
                Delete
              </Button>
            </div>
          </aside>
        </div>
      ) : (
        <SmallLanes
          {...lanesProps}
          scale={SMALL_SCALE * zoom}
          onSlide={() => {
            if (!tool) setPicked(null);
          }}
        />
      )}

      {props.following && next && (
        <p className="text-sm" data-testid="next-change">
          <span className="text-muted-foreground">
            Next in {formatTime(Math.ceil(next.at - position))}:
          </span>{' '}
          <strong className="font-semibold">{sound(next)}</strong>
          {parts.length > 0 && <> · {whoPlays(next)}</>}
        </p>
      )}
      {props.status}
      {props.following && missing.length > 0 && (
        <p role="status" className="text-sm">
          Not loaded:{' '}
          {[...new Set(missing.map((c) => nameOf(c.preset)))].join(', ')}. Load
          missing presets in the Rig or the previous sound will continue.
        </p>
      )}

      {!wide && (
        <div className="sticky bottom-0 mt-auto grid gap-3 bg-background pt-2 pb-3">
          {tool && (
            <div
              role="group"
              aria-label={TOOLS[tool].label}
              className="grid max-h-[50dvh] gap-3 overflow-y-auto rounded-lg bg-card p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <strong className="min-w-0 truncate font-semibold">
                  {TOOLS[tool].label} · {fineTime(clip.at)} –{' '}
                  {fineTime(after?.at ?? duration)}
                </strong>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setTool(null)}
                >
                  Done
                </Button>
              </div>
              {tool === 'trim' ? (
                <div className="grid grid-cols-2 gap-2">{edges}</div>
              ) : clip.rest && tool !== 'fade' ? (
                <Caption>
                  You rest here, so your guitar is silent and the track plays
                  every part. Tap Rest to play again.
                </Caption>
              ) : tool === 'sound' ? (
                <SoundTool {...settings} />
              ) : tool === 'track' ? (
                <TrackTool {...settings} />
              ) : (
                <FadeTool {...settings} />
              )}
            </div>
          )}
          <div
            role="toolbar"
            aria-label="Clip tools"
            className="grid grid-cols-7"
          >
            <ToolButton
              icon={<Scissors />}
              label="Split"
              disabled={!halves}
              onClick={split}
            />
            {(['trim', 'sound', 'track', 'fade'] as const).map((key) => (
              <ToolButton
                key={key}
                icon={TOOLS[key].icon}
                label={TOOLS[key].label}
                on={tool === key}
                onClick={() => {
                  setPicked(clip.id);
                  setTool(tool === key ? null : key);
                }}
              />
            ))}
            <ToolButton
              icon={<HandPalm />}
              label="Rest"
              on={clip.rest}
              setting
              onClick={() => {
                setPicked(clip.id);
                edit(clip.id, { rest: !clip.rest });
              }}
            />
            <ToolButton
              icon={<Trash />}
              label="Delete"
              disabled={!changes.length}
              onClick={remove}
            />
          </div>
        </div>
      )}
    </section>
  );
}

const TOOLS: Record<Tool, { label: string; icon: React.ReactNode }> = {
  trim: { label: 'Trim', icon: <ArrowsHorizontal /> },
  sound: { label: 'Sound', icon: <Guitar /> },
  track: { label: 'Track', icon: <Faders /> },
  fade: { label: 'Fade', icon: <Gradient /> },
};

function ToolButton({
  icon,
  label,
  on,
  setting,
  ...props
}: {
  icon: React.ReactNode;
  label: string;
  on?: boolean;
  /** Turns something on for the clip, rather than opening a tool. */
  setting?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      className={cn(
        'grid min-h-14 min-w-0 content-center justify-items-center gap-1 rounded-lg text-xs font-medium focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-40 [&>svg]:size-6',
        on && (setting ? 'text-primary' : 'bg-foreground text-background'),
      )}
      {...props}
    >
      {icon}
      {label}
    </button>
  );
}

type LanesProps = {
  duration: number;
  position: number;
  peaks: Peaks;
  clips: SongChange[];
  lanes: string[];
  clip: SongChange;
  now: SongChange;
  following: boolean;
  nameOf: (preset: string) => string;
  sceneOf: (clip: SongChange) => string | undefined;
  move: (id: string, at: number) => void;
  onPick: (id: string) => void;
  onSeek: (time: number) => void;
};

/** The song slides under a line that stays in the middle. */
function SmallLanes({
  scale,
  onSlide,
  ...props
}: LanesProps & { scale: number; onSlide: () => void }) {
  const { position, duration, onSeek } = props;
  const scroller = React.useRef<HTMLDivElement>(null);
  const placed = React.useRef(0);
  React.useLayoutEffect(() => {
    const box = scroller.current!;
    const x = position * scale;
    if (Math.abs(box.scrollLeft - x) > 1) box.scrollLeft = x;
    placed.current = box.scrollLeft;
  }, [position, scale]);
  return (
    <div className="relative -mx-4">
      <div
        ref={scroller}
        data-slot="scroll-area"
        className="[scrollbar-width:none] overflow-x-auto overscroll-x-contain"
        onScroll={(event) => {
          const x = event.currentTarget.scrollLeft;
          // The song itself moved the view, not the player's finger.
          if (Math.abs(x - placed.current) <= 1) return;
          placed.current = x;
          onSlide();
          onSeek(Math.max(0, Math.min(duration, x / scale)));
        }}
      >
        <div className="w-max px-[50%]">
          <Lanes
            {...props}
            scale={scale}
            from={position - 1000 / scale}
            to={position + 1000 / scale}
          />
        </div>
      </div>
      <span
        role="slider"
        tabIndex={0}
        aria-label="Song position"
        aria-valuemin={0}
        aria-valuemax={duration}
        aria-valuenow={Math.round(position)}
        aria-valuetext={formatTime(position)}
        onKeyDown={(event) => {
          const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
          if (!by) return;
          event.preventDefault();
          onSeek(Math.max(0, Math.min(duration, position + by)));
        }}
        className="pointer-events-none absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 rounded-full bg-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      />
    </div>
  );
}

/** The whole song fits; the line moves. Lane names stay on the left. */
function WideLanes({
  zoom,
  part,
  onPart,
  ...props
}: LanesProps & {
  zoom: number;
  part: Part | null;
  onPart: (part: Part | null) => void;
}) {
  const { position, duration, lanes, onSeek } = props;
  const scroller = React.useRef<HTMLDivElement>(null);
  const press = React.useRef<{ x: number; at: number } | null>(null);
  const [width, setWidth] = React.useState(400);
  React.useLayoutEffect(() => {
    const box = scroller.current!;
    const measure = () => setWidth(box.clientWidth);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(box);
    return () => watch.disconnect();
  }, []);
  const scale = (width / duration) * zoom;
  const x = position * scale;
  const [left, setLeft] = React.useState(0);
  // Zooming keeps the line where it is on the screen.
  const zoomed = React.useRef({ scale, x });
  React.useLayoutEffect(() => {
    const before = zoomed.current;
    if (before.scale !== scale) scroller.current!.scrollLeft += x - before.x;
    zoomed.current = { scale, x };
  }, [scale, x]);
  React.useEffect(() => {
    const box = scroller.current!;
    if (x < box.scrollLeft || x > box.scrollLeft + box.clientWidth)
      box.scrollLeft = x - box.clientWidth / 4;
  }, [x]);
  const timeAt = (clientX: number) => {
    const box = scroller.current!;
    const time =
      (clientX - box.getBoundingClientRect().left + box.scrollLeft) / scale;
    const step = stepFor(scale);
    return Math.max(
      0,
      Math.min(duration, toMs(Math.round(time / step) * step)),
    );
  };
  return (
    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-2">
      <div className="grid content-start gap-1 text-xs text-muted-foreground">
        <span className="h-5" />
        <span className="flex h-16 items-center">Song</span>
        <span className="flex h-14 items-center font-semibold text-foreground">
          You
        </span>
        {lanes.map((lane) => (
          <span key={lane} className="flex h-7 items-center">
            {lane}
          </span>
        ))}
      </div>
      <div
        ref={scroller}
        className={cn(
          'min-w-0',
          zoom > 1 ? 'overflow-x-auto' : 'overflow-x-clip',
        )}
        onScroll={(event) => setLeft(event.currentTarget.scrollLeft)}
      >
        <div className="relative" style={{ width: duration * scale }}>
          <Lanes
            {...props}
            scale={scale}
            from={left / scale}
            to={(left + width) / scale}
            waveform={{
              role: 'slider',
              tabIndex: 0,
              'aria-label': 'Song position',
              'aria-valuemin': 0,
              'aria-valuemax': duration,
              'aria-valuenow': Math.round(position),
              'aria-valuetext': formatTime(position),
              className:
                'cursor-crosshair touch-pan-y focus-visible:outline-2 focus-visible:outline-ring',
              onKeyDown: (event) => {
                const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
                if (!by) return;
                event.preventDefault();
                onSeek(Math.max(0, Math.min(duration, position + by)));
              },
              onPointerDown: (event) => {
                press.current = {
                  x: event.clientX,
                  at: timeAt(event.clientX),
                };
                event.currentTarget.setPointerCapture(event.pointerId);
              },
              onPointerMove: (event) => {
                const from = press.current;
                if (!from || Math.abs(event.clientX - from.x) < 6) return;
                const to = timeAt(event.clientX);
                const start = Math.min(from.at, to, duration - APART);
                onPart({
                  from: start,
                  to: Math.max(from.at, to, start + APART),
                });
              },
              onPointerUp: (event) => {
                const from = press.current;
                press.current = null;
                if (!from || Math.abs(event.clientX - from.x) >= 6) return;
                onPart(null);
                onSeek(from.at);
              },
              onPointerCancel: () => {
                press.current = null;
              },
            }}
          />
          {part && (
            <span
              aria-hidden
              style={{
                left: part.from * scale,
                width: (part.to - part.from) * scale,
              }}
              className="pointer-events-none absolute top-6 h-16 rounded-sm border-2 border-foreground bg-foreground/15"
            />
          )}
          <span
            aria-hidden
            style={{ left: x }}
            className="pointer-events-none absolute inset-y-0 z-20 w-0.5 -translate-x-1/2 rounded-full bg-foreground"
          />
        </div>
      </div>
    </div>
  );
}

function Lanes({
  duration,
  peaks,
  clips,
  lanes,
  clip,
  now,
  following,
  nameOf,
  sceneOf,
  move,
  onPick,
  scale,
  from,
  to,
  waveform,
}: LanesProps & {
  scale: number;
  /** The part of the song in view; times are written only there. */
  from: number;
  to: number;
  waveform?: React.ComponentProps<'div'>;
}) {
  const end = (i: number) => clips[i + 1]?.at ?? duration;
  const place = (i: number) => ({
    left: clips[i]!.at * scale,
    width: (end(i) - clips[i]!.at) * scale,
  });
  // Times about every 70 pixels, on a round number of seconds.
  const every =
    [0.01, 0.02, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120].find(
      (s) => s * scale >= (s < 1 ? 80 : 60),
    ) ?? 300;
  const first = Math.max(0, Math.floor(from / every));
  const count = Math.max(0, Math.ceil(Math.min(to, duration) / every) - first);
  const { className, ...wave } = waveform ?? {};
  // Only the part in view, at one bar for every four pixels.
  const seen = Math.max(0, from);
  const until = Math.min(duration, to);
  const barCount = Math.max(1, Math.round(((until - seen) * scale) / 4));
  const bars = React.useMemo(
    () => peaks(seen, until, barCount),
    [peaks, seen, until, barCount],
  );
  const picked = clips.indexOf(clip);
  return (
    <div
      className="relative grid gap-1 select-none"
      style={{ width: duration * scale }}
    >
      <div
        aria-hidden
        className="relative h-5 font-mono text-xs text-muted-foreground tabular-nums"
      >
        {Array.from({ length: count }, (_, n) => first + n).map((i) => (
          <span
            key={i}
            className="absolute"
            style={{ left: i * every * scale }}
          >
            {fineTime(i * every)}
          </span>
        ))}
      </div>
      <div
        className={cn('relative', waveform ? 'h-16' : 'h-24', className)}
        {...wave}
      >
        <svg
          aria-hidden
          viewBox={`0 0 ${bars.length} 2`}
          preserveAspectRatio="none"
          className="absolute inset-y-0 h-full text-muted-foreground"
          style={{ left: seen * scale, width: (until - seen) * scale }}
        >
          <path
            fill="currentColor"
            d={bars.map((h, i) => `M${i} ${1 - h}h.7v${2 * h}h-.7z`).join('')}
          />
        </svg>
      </div>
      <div
        role="group"
        aria-label="Clips"
        className={cn(
          'relative',
          waveform ? 'h-14' : 'h-20',
          !following && 'opacity-50',
        )}
      >
        {clips.map((c, i) => (
          <button
            key={c.id}
            type="button"
            aria-pressed={c === clip}
            onClick={() => onPick(c.id)}
            style={place(i)}
            className="absolute inset-y-0 pr-0.5 focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-ring"
          >
            <span
              className={cn(
                'relative flex h-full overflow-clip rounded-md border-2 text-left',
                c.rest
                  ? 'border-dashed border-border text-muted-foreground'
                  : c === now
                    ? 'border-transparent bg-brand text-primary-foreground'
                    : 'border-transparent bg-muted text-foreground',
                c === clip && 'border-solid border-foreground',
              )}
            >
              {c.fade > 0 && (
                <span
                  aria-hidden
                  style={{ width: Math.max(8, c.fade * scale) }}
                  className="absolute inset-y-0 left-0 bg-[linear-gradient(to_bottom_right,transparent_calc(50%-1px),currentColor,transparent_calc(50%+1px))] opacity-30"
                />
              )}
              <span className="sticky left-0 grid min-w-0 content-center px-3 text-sm">
                <span className="truncate font-semibold">
                  {c.rest ? 'Rest' : sceneOf(c) || nameOf(c.preset)}{' '}
                </span>
                {!c.rest && sceneOf(c) && (
                  <span className="truncate text-xs">{nameOf(c.preset)}</span>
                )}
                <span className="sr-only">
                  {` ${fineTime(c.at)} to ${fineTime(end(i))}. ${whoPlays(c)}`}
                </span>
              </span>
            </span>
          </button>
        ))}
        {[picked, picked + 1].map(
          (i) =>
            i > 0 &&
            clips[i] && (
              <Handle
                key={clips[i]!.id}
                label={i === picked ? 'Clip start' : 'Clip end'}
                at={clips[i]!.at}
                duration={duration}
                scale={scale}
                onMove={(at) => move(clips[i]!.id, at)}
              />
            ),
        )}
      </div>
      {lanes.map((lane) => (
        <div
          key={lane}
          className={cn('relative text-xs', waveform ? 'h-7' : 'h-9')}
        >
          {clips.map((c, i) => {
            const level = c.rest ? undefined : c.room[lane];
            const mine = level === 'mute';
            return (
              <span
                key={c.id}
                style={place(i)}
                className="absolute inset-y-0 pr-0.5"
              >
                <span
                  className={cn(
                    'relative flex h-full items-center overflow-clip rounded-sm border px-2',
                    mine
                      ? 'border-dashed border-foreground font-semibold'
                      : 'border-transparent text-muted-foreground',
                  )}
                >
                  {!mine && (
                    <span
                      aria-hidden
                      className={cn(
                        'absolute inset-x-0 bottom-0 bg-muted',
                        level === undefined ? 'h-full' : 'h-2/5',
                      )}
                    />
                  )}
                  <span className="sticky left-2 truncate">
                    {[
                      !waveform && lane,
                      mine ? 'You' : level !== undefined && quieter(level),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** An edge of the chosen clip: drag it, or focus it and use the arrow keys. */
function Handle({
  label,
  at,
  duration,
  scale,
  onMove,
}: {
  label: string;
  at: number;
  duration: number;
  scale: number;
  onMove: (at: number) => void;
}) {
  const press = React.useRef<{ x: number; at: number } | null>(null);
  return (
    <span
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={duration}
      aria-valuenow={at}
      aria-valuetext={fineTime(at)}
      style={{ left: at * scale }}
      className="group absolute inset-y-0 z-10 grid w-8 -translate-x-1/2 cursor-ew-resize touch-none place-items-center focus-visible:outline-none"
      onPointerDown={(event) => {
        press.current = { x: event.clientX, at };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const from = press.current;
        if (!from) return;
        const step = stepFor(scale);
        onMove(
          Math.round((from.at + (event.clientX - from.x) / scale) / step) *
            step,
        );
      }}
      onPointerUp={() => {
        press.current = null;
      }}
      onPointerCancel={() => {
        press.current = null;
      }}
      onKeyDown={(event) => {
        const size = event.shiftKey ? 1 : NUDGE;
        const by = { ArrowLeft: -size, ArrowRight: size }[event.key];
        if (!by) return;
        event.preventDefault();
        event.stopPropagation();
        onMove(at + by);
      }}
    >
      <span className="h-8 w-2 rounded-full border border-background bg-foreground group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-ring" />
    </span>
  );
}

type ToolProps = {
  clip: SongChange;
  after?: SongChange;
  presets: TimelinePreset[];
  parts: string[];
  edit: (id: string, patch: Partial<SongChange>) => void;
};

function RestChoice({ clip, edit }: ToolProps) {
  return (
    <SegmentedControl
      aria-label="In this clip"
      value={clip.rest ? 'rest' : 'play'}
      onValueChange={(value) => edit(clip.id, { rest: value === 'rest' })}
    >
      <Segment value="play">I play</Segment>
      <Segment value="rest">I rest</Segment>
    </SegmentedControl>
  );
}

function SoundTool({ clip, presets, edit }: ToolProps) {
  const preset = presets.find((p) => p.id === clip.preset);
  return (
    <div className="grid min-w-0 gap-4">
      <Choices
        label="Preset"
        value={clip.preset}
        options={presets.map((p) => [p.id, p.name])}
        onChange={(id) =>
          edit(clip.id, {
            preset: id,
            scene: presets.find((p) => p.id === id)!.scenes[0]?.id ?? '',
          })
        }
      />
      {!!preset?.scenes.length && (
        <Choices
          label="Scene"
          value={clip.scene}
          options={preset.scenes.map((scene) => [scene.id, scene.name])}
          onChange={(scene) => edit(clip.id, { scene })}
        />
      )}
      {!clip.rest &&
        clip.scene &&
        (clip.morphTarget || (preset?.scenes.length ?? 0) > 1) && (
          <div className="grid gap-1">
            <Choices
              label="Morph"
              value={clip.morphTarget ?? ''}
              options={[
                ['', 'No Morph'],
                ...(preset?.scenes ?? [])
                  .filter((s) => s.id !== clip.scene)
                  .map((s): [string, string] => [s.id, `Morph to ${s.name}`]),
              ]}
              onChange={(morphTarget) => edit(clip.id, { morphTarget })}
            />
            <p className="text-xs text-muted-foreground">
              Start on this scene before the cue. Only smooth controls move,
              over the fade time.
            </p>
          </div>
        )}
    </div>
  );
}

/** Show short lists in full. Keep long lists within the clip panel. */
function Choices({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: [id: string, name: string][];
  onChange: (id: string) => void;
}) {
  const group = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const box = group.current;
    const selected = box?.querySelector<HTMLElement>('[aria-pressed=true]');
    if (!box || !selected) return;
    const top = selected.offsetTop;
    const bottom = top + selected.offsetHeight;
    if (top < box.scrollTop) box.scrollTop = top;
    else if (bottom > box.scrollTop + box.clientHeight)
      box.scrollTop = bottom - box.clientHeight;
  }, [value, options.length]);
  return (
    <div className="grid min-w-0 gap-1">
      <Label>{label}</Label>
      <div
        role="group"
        aria-label={label}
        ref={group}
        className="relative flex max-h-40 flex-wrap gap-2 overflow-y-auto"
      >
        {options.map(([id, name]) => (
          <button
            key={id}
            type="button"
            aria-pressed={id === value}
            onClick={() => onChange(id)}
            className={cn(
              'min-h-touch max-w-full rounded-lg border px-3 text-sm font-medium wrap-anywhere focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
              id === value
                ? 'border-foreground bg-foreground text-background'
                : 'border-input',
            )}
          >
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}

function TrackTool({ clip, parts, edit }: ToolProps) {
  if (!parts.length)
    return (
      <Caption>Split the song into stems to make room for your part.</Caption>
    );
  return (
    <div className="grid gap-1">
      <Label className="sr-only sm:not-sr-only">Make room in the track</Label>
      {parts.map((part) => (
        <div
          key={part}
          className="grid grid-cols-[3.25rem_minmax(0,1fr)] items-center gap-2"
        >
          <span className="text-sm">{part}</span>
          <SegmentedControl
            size="sm"
            aria-label={part + ' in the track'}
            value={String(clip.room[part] ?? 'full')}
            onValueChange={(value) => {
              const room = { ...clip.room };
              if (value === 'full') delete room[part];
              else room[part] = value === 'mute' ? 'mute' : Number(value);
              edit(clip.id, { room });
            }}
          >
            <Segment value="full" className="px-1">
              Full
            </Segment>
            {QUIETER.map((db) => (
              <Segment
                key={db}
                value={String(db)}
                aria-label={quieter(db)}
                className="px-1"
              >
                {quieter(db).replace(' dB', '')}
              </Segment>
            ))}
            <Segment value="mute" className="px-1">
              Mute
            </Segment>
          </SegmentedControl>
        </div>
      ))}
    </div>
  );
}

/** The end of one clip blends into the start of the next, so they share it. */
function FadeTool({ clip, after, edit }: ToolProps) {
  const row = (label: string, of: SongChange) => (
    <div className="grid gap-1">
      <Label>{label}</Label>
      <SegmentedControl
        aria-label={label}
        value={String(of.fade)}
        onValueChange={(next) => edit(of.id, { fade: Number(next) })}
      >
        {FADES.map((seconds) => (
          <Segment key={seconds} value={String(seconds)}>
            {seconds ? seconds + ' s' : 'Quick'}
          </Segment>
        ))}
      </SegmentedControl>
    </div>
  );
  return (
    <div className="grid gap-3">
      {row('Fade in', clip)}
      {after && row('Fade out', after)}
    </div>
  );
}

function Edge({
  label,
  at,
  fixed,
  onMove,
}: {
  label: string;
  at: number;
  /** The start and the end of the song do not move. */
  fixed: boolean;
  onMove: (at: number) => void;
}) {
  return (
    <div role="group" aria-label={label} className="grid min-w-0 gap-1">
      <Label>{label}</Label>
      <div className="flex items-center">
        <Button
          variant="outline"
          size="icon"
          className="w-9"
          aria-label={label + ' 10 ms earlier'}
          disabled={fixed}
          onClick={() => onMove(at - NUDGE)}
        >
          <Minus aria-hidden />
        </Button>
        <input
          key={at}
          aria-label={label + ' time'}
          defaultValue={fineTime(at, true)}
          disabled={fixed}
          inputMode="text"
          className="min-h-touch w-0 min-w-0 flex-1 rounded-md bg-transparent text-center font-mono text-xs tabular-nums focus-visible:outline-2 focus-visible:outline-ring"
          onFocus={(event) => event.currentTarget.select()}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
          }}
          onBlur={(event) => {
            const time = readTime(event.currentTarget.value);
            if (time !== undefined && time !== at) onMove(time);
            else event.currentTarget.value = fineTime(at, true);
          }}
        />
        <Button
          variant="outline"
          size="icon"
          className="w-9"
          aria-label={label + ' 10 ms later'}
          disabled={fixed}
          onClick={() => onMove(at + NUDGE)}
        >
          <Plus aria-hidden />
        </Button>
      </div>
    </div>
  );
}
