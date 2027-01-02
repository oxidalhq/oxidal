// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  CornersOut,
  Crosshair,
  DotsSix,
  GitFork,
  ListBullets,
  MagnifyingGlassMinus,
  MagnifyingGlassPlus,
  MapTrifold,
  Plus,
  Power,
  Trash,
} from '@phosphor-icons/react';
import {
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from 'react';

import { Led } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { List, ListRow } from '../components/ui/list-row';
import { Switch } from '../components/ui/switch';
import { Eyebrow } from '../components/ui/text';
import type { GlyphKey } from '../lib/block-glyphs';
import type { BlockReading } from '../lib/block-readings';
import type { ChainCanvasControl } from '../lib/chain-canvas-control';
import {
  CARD_W,
  type ChainGraph,
  dropEdge,
  edgeMid,
  edgeShape,
  frameSelection,
  graphBounds,
  type GraphEdge,
  type GraphNode,
  layoutGraph,
  nearestEdge,
  nodeX,
  nodeY,
  pathEmptiedBy,
} from '../lib/chain-graph';
import { cn } from '../lib/cn';
import { fitClearOf, READABLE } from '../lib/fit-docks';
import { NOTE_WIDTH, noteScale, withNotes } from '../lib/note-space';
import { useMedia } from '../lib/use-media';
import { useRemembered } from '../lib/use-remembered';
import { wheelZoom } from '../lib/wheel-zoom';
import { BlockGlyph } from './block-glyph';
import { BlockReadings } from './block-readings';
import { CanvasNote, type CanvasNoteData } from './canvas-note';
import { DragGrip } from './chain';

/**
 * The signal chain drawn as a map. It fits and centres when it can; when the
 * chain is bigger than the space the player pans, zooms and uses a minimap.
 * Connections are faint dashed curves with arrows. A + on each connection
 * adds a block or a parallel path, and a block can be dragged onto another
 * connection. The widget draws and reports what the player did; the owner
 * applies it (the product through its route operations). Leave out the edit
 * callbacks and the chain is view-only.
 * @see docs/interface.md
 */

export type CanvasChoice = { glyph: GlyphKey; name: string };

type View = { x: number; y: number; s: number };

// Focus docks float over the drawing. Measure only when fitting so moving
// or folding a tool never changes the player's zoom or limits panning.
function visibleSides(canvas: HTMLElement, side: number, right: number) {
  const zones = canvas.closest('[data-slot="dock-zones"]');
  const bounds = canvas.getBoundingClientRect();
  let leftEdge = side;
  let rightEdge = side + right;
  for (const zone of zones?.querySelectorAll(
    '[data-slot="dock-zone"][data-glass]:not([hidden])',
  ) ?? []) {
    const r = zone.getBoundingClientRect();
    if (!r.width || r.bottom <= bounds.top || r.top >= bounds.bottom) continue;
    if (zone.getAttribute('data-zone') === 'left')
      leftEdge = Math.max(leftEdge, r.right - bounds.left);
    if (zone.getAttribute('data-zone') === 'right')
      rightEdge = Math.max(rightEdge, bounds.right - r.left);
  }
  if (leftEdge + rightEdge + 120 > bounds.width) return { left: 0, right: 0 };
  return { left: leftEdge - side, right: rightEdge - side - right };
}

/** Height of the toolbar along the top of the drawing, with its margin. */
/** Least height Fit rig fits the chain into, however short the window. */
const MIN_FIT_HEIGHT = 140;
const TOOLBAR_H = 56;
const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, v));
/** Keep at least a little of the chain in view so it cannot be flung away. */
const keepInView = (v: View, w: number, h: number, cw: number, ch: number) => ({
  ...v,
  x: clamp(v.x, 120 - cw * v.s, w - 120),
  y: clamp(v.y, 120 - ch * v.s, h - 120),
});

type ListSection =
  | { kind: 'main'; nodes: GraphNode[] }
  | { kind: 'split'; lanes: { lane: number; nodes: GraphNode[] }[] };

/**
 * The blocks in signal order for the list view: runs of the main line, and
 * between them the parallel paths, each in its own order.
 */
function listSections(
  nodes: GraphNode[],
  col: Record<string, number>,
): ListSection[] {
  const sections: ListSection[] = [];
  const ordered = nodes
    .filter((n) => n.kind !== 'cap')
    .sort((a, b) => col[a.id]! - col[b.id]! || a.row - b.row);
  for (const n of ordered) {
    const last = sections.at(-1);
    if (n.lane === undefined) {
      if (last?.kind === 'main') last.nodes.push(n);
      else sections.push({ kind: 'main', nodes: [n] });
      continue;
    }
    const split =
      last?.kind === 'split'
        ? last
        : (sections[sections.push({ kind: 'split', lanes: [] }) - 1] as Extract<
            ListSection,
            { kind: 'split' }
          >);
    const path = split.lanes.find((l) => l.lane === n.lane);
    if (path) path.nodes.push(n);
    else split.lanes.push({ lane: n.lane, nodes: [n] });
  }
  for (const section of sections)
    if (section.kind === 'split') section.lanes.sort((a, b) => a.lane - b.lane);
  return sections;
}

function Choices({
  choices,
  onPick,
}: {
  choices: CanvasChoice[];
  onPick: (c: CanvasChoice) => void;
}) {
  const [q, setQ] = useState('');
  return (
    <div className="grid gap-2">
      <input
        autoFocus
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search blocks"
        aria-label="Search blocks"
        className="rounded-md border border-input bg-transparent px-2 py-1.5 text-sm outline-none"
      />
      <div className="grid max-h-48 grid-cols-4 gap-1 overflow-y-auto">
        {choices
          .filter((c) => c.name.toLowerCase().includes(q.toLowerCase()))
          .map((c) => (
            <button
              key={c.name}
              onClick={() => onPick(c)}
              className="grid place-items-center gap-1 rounded-lg p-1.5 text-[11px] hover:bg-accent"
            >
              <BlockGlyph glyph={c.glyph} className="size-6" />
              {c.name}
            </button>
          ))}
      </div>
    </div>
  );
}

type Menu = { edge: GraphEdge; mode: 'menu' | 'insert' | 'branch' };

/** What a block card shows: its kind, values and state. */
export type CanvasCard = {
  /** The category or engine, in small caps. */
  caption?: string;
  /** One line of the main values, such as "380 ms · 35 %". */
  preview?: string;
  readings?: BlockReading[];
  /** Colours the small light on the card. */
  kind?: 'amp' | 'cab' | 'pedal' | 'time' | 'mod' | 'lv2' | 'other';
  on?: boolean;
  /** Edited and not saved yet. */
  unsaved?: boolean;
  /** Its model is still loading, or could not be loaded. */
  load?: 'loading' | 'failed';
  /** The playing scene changes this block. */
  sceneMark?: boolean;
};

export function ChainCanvas({
  graph,
  selected,
  onSelect,
  choices = [],
  onInsert,
  onBranch,
  onMove,
  onToggle,
  onRemove: onRemoveBlock,
  actions,
  muted = {},
  solo = {},
  onToggleMute,
  onToggleSolo,
  onPlus,
  plusLabel,
  plusDropKey,
  laneLabel,
  tint,
  tintWires = false,
  wire = tint,
  silent,
  off,
  movable,
  onKeyMove,
  face,
  plusAllowed,
  plusAlways,
  card,
  disabled,
  readOnlyNote,
  toolbarExtra,
  toolbar = 'float',
  insetTop = 0,
  insetSide = 0,
  control,
  flowing = false,
  beat = null,
  freePan = false,
  frame,
  nodeContent,
  onPosition,
  onEndpoint,
  onJunction,
  notes,
  onNotes,
  noteRestAfter,
  className,
}: {
  graph: ChainGraph;
  selected: string | null;
  onSelect: (id: string | null) => void;
  /** Blocks that can be added on a connection. */
  choices?: CanvasChoice[];
  onInsert?: (edge: GraphEdge, choice: CanvasChoice) => void;
  onBranch?: (edge: GraphEdge, choice: CanvasChoice) => void;
  onMove?: (id: string, edge: GraphEdge) => void;
  /** With onRemove: On/Off and Delete beside the drag grip, shown on hover. */
  onToggle?: (id: string) => void;
  onRemove?: (id: string) => void;
  /** Which of the two a block offers; both, unless this says otherwise. */
  actions?: (id: string) => { toggle: boolean; remove: boolean };
  /** Audition state per parallel path (not saved). */
  muted?: Record<number, boolean>;
  solo?: Record<number, boolean>;
  onToggleMute?: (lane: number) => void;
  onToggleSolo?: (lane: number) => void;
  /** Extra controls at the start of the toolbar, such as a switch of view. */
  toolbarExtra?: ReactNode;
  /** Said once when the chain cannot be edited here. */
  readOnlyNote?: string;
  /** Used instead of the built-in menu: the owner opens its own chooser for a connection. */
  onPlus?: (edge: GraphEdge) => void;
  /** Words for the + on a connection, for screen readers. */
  plusDropKey?: (edge: GraphEdge) => string | undefined;
  plusLabel?: (edge: GraphEdge) => string;
  /** Words above a parallel path, such as its level. */
  laneLabel?: (lane: number) => string;
  /** A colour for a block's outline, such as the sounding scene's. */
  tint?: (id: string) => string | undefined;
  /** Extend the sounding scene colour to the connected dashed lines. */
  tintWires?: boolean;
  /** The colour for a block's cables. Without it, the block's own. */
  wire?: (id: string) => string | undefined;
  /**
   * The playing scene sends no sound through this block: it and its cables are
   * drawn quiet. A bypassed block still passes sound on.
   */
  silent?: (id: string) => boolean;
  /** A bypassed block is drawn faded. */
  off?: (id: string) => boolean;
  /** Which blocks can be dragged. */
  movable?: (id: string) => boolean;
  /** Alt and an arrow key: the keyboard path for dragging a block. */
  onKeyMove?: (id: string, key: 'left' | 'right' | 'up' | 'down') => void;
  /** What to draw inside a block's tile instead of its glyph, such as model artwork. */
  face?: (id: string) => ReactNode | undefined;
  /** Whether a connection can take a new block; no + without it. */
  plusAllowed?: (edge: GraphEdge) => boolean;
  /** Connections whose + stays when zoomed out, such as a path with nothing on it. */
  plusAlways?: (edge: GraphEdge) => boolean;
  /** What a block's card shows under its name; a block without one shows its name only. */
  card?: (id: string) => CanvasCard | undefined;
  /** Locked: draw and select, but no adding or moving. */
  disabled?: boolean;
  /**
   * `float` draws the map tools in the top corner and a hint at the bottom.
   * `none` leaves both out, for a chain bar that holds the tools instead.
   */
  toolbar?: 'float' | 'none';
  /** With `toolbar="none"`: room kept clear along the top when fitting, such as under a header. */
  insetTop?: number;
  /** With `toolbar="none"`: room kept clear at each side when fitting, such as for edge readouts. */
  insetSide?: number;
  /** Zoom, fit, centre, list, minimap and Follow driven from outside, such as by the chain bar. */
  control?: ChainCanvasControl;
  /** Audio is running: the dashes move along the lines the sound takes. */
  flowing?: boolean;
  /** The metronome's beat: wires flow one dash per beat and IN and OUT
   * send out a soft ring, oxide on beat 1. Nothing moves with reduced motion
   * or on e-paper. */
  beat?: { count: number; strong: boolean; periodMs: number } | null;
  /** Allow the drawing to leave the viewport when Fit and Centre remain available. */
  freePan?: boolean;
  /** Account for floating controls when framing, without shrinking the pan area. */
  frame?: {
    right: number;
    bottom: number;
    editorBottom?: number;
    /** Where the bar above ends once an editor is open, if that changes it. */
    editorTop?: number;
    /** Centring a block keeps every path in view, zooming out if needed. */
    showPaths?: boolean;
    zoom?: number;
    preserveZoom?: boolean;
    fitRows?: boolean;
    fitOnOpen?: boolean;
  };
  /** Optional contents for a node. The canvas still owns movement and selection. */
  nodeContent?: (node: GraphNode) => ReactNode;
  onEndpoint?: (side: 'in' | 'out') => void;
  /** A click on a split or merge junction, with its node id. */
  onJunction?: (id: string) => void;
  /** A position-only drag arranges a node. The grip uses onMove for signal order. */
  onPosition?: (
    id: string,
    offset: { x: number; y: number },
    phase: 'move' | 'end' | 'cancel',
  ) => void;
  /** Notes on the canvas: saved with the preset, silent. */
  notes?: CanvasNoteData[];
  /** Edit, move, pin and remove notes; without it they are read-only. */
  onNotes?: (notes: CanvasNoteData[]) => void;
  /** Milliseconds before a note left alone rests. */
  noteRestAfter?: number;
  className?: string;
}) {
  const { nodes, edges } = graph;
  const lay = useMemo(() => layoutGraph(graph), [graph]);
  // Notes are measured from IN, which stays put as the chain grows.
  const inCap =
    nodes.find((n) => n.kind === 'cap' && n.id.toLowerCase() === 'in') ??
    nodes.find((n) => n.kind === 'cap');
  const noteOrigin = inCap
    ? { x: nodeX(inCap, lay), y: nodeY(inCap) }
    : { x: 0, y: 0 };
  // What changed since the drawing before: a block that arrived or moved
  // settles, and a line that is new or redrawn fades in where it now runs,
  // while the other blocks glide to their places. Nothing is drawn afresh.
  const shape = useMemo(() => {
    const at = (id: string) => nodes.find((n) => n.id === id)!;
    return {
      blocks: new Map(nodes.map((n) => [n.id, `${nodeX(n, lay)},${nodeY(n)}`])),
      lines: new Map(
        edges.map(([a, b]) => [`${a}>${b}`, edgeShape(at(a), at(b), lay).d]),
      ),
    };
  }, [nodes, edges, lay]);
  const before = useRef<typeof shape | null>(null);
  /** The block just dropped somewhere new: it settles where it lands. */
  const dropped = useRef<string | null>(null);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [arrived, setArrived] = useState<{
    blocks: Set<string>;
    lines: Set<string>;
  }>({ blocks: new Set(), lines: new Set() });
  useEffect(() => {
    const prev = before.current;
    before.current = shape;
    if (!prev) return;
    const blocks = new Set(
      [...shape.blocks]
        .filter(
          ([id, at]) =>
            !prev.blocks.has(id) ||
            (id === dropped.current && prev.blocks.get(id) !== at),
        )
        .map(([id]) => id),
    );
    if (dropped.current && blocks.has(dropped.current)) dropped.current = null;
    const lines = new Set(
      [...shape.lines]
        .filter(([key, d]) => prev.lines.get(key) !== d)
        .map(([key]) => key),
    );
    if (!blocks.size && !lines.size) return;
    setArrived({ blocks, lines });
    if (settleTimer.current) clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(
      () => setArrived({ blocks: new Set(), lines: new Set() }),
      600,
    );
  }, [shape]);
  useEffect(
    () => () => {
      if (settleTimer.current) clearTimeout(settleTimer.current);
    },
    [],
  );
  const editable = !disabled && !!(onInsert || onBranch || onMove || onPlus);
  const byId = (id: string) => nodes.find((n) => n.id === id)!;

  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<View>({ x: 0, y: 0, s: 1 });
  // Notes never draw smaller than three quarters of their size.
  // Notes stay readable when the canvas zooms out, except in a very short
  // window, where they shrink with the chain so they never cover it.
  const short = useMedia('(max-height: 560px)');
  const noteReadable = noteScale(view.s, short);
  const [smooth, setSmooth] = useState(true);
  const manualZoom = useRef(false);
  const [ownFollow, setOwnFollow] = useState(true);
  // The minimap is off until asked for; this browser remembers the choice.
  const [ownMinimap, setOwnMinimap] = useRemembered(
    'oxidal.canvas.minimap',
    false,
  );
  const [ownList, setOwnList] = useState(false);
  // A control from outside (the chain bar) holds these instead.
  const follow = control ? control.follow : ownFollow;
  const setFollow = control ? control.setFollow : setOwnFollow;
  const minimap = control ? control.minimap : ownMinimap;
  const setMinimap = control ? control.setMinimap : setOwnMinimap;
  const listView = control ? control.list : ownList;
  const setListView = control ? control.setList : setOwnList;
  const floating = toolbar === 'float';
  const [menu, setMenu] = useState<Menu | null>(null);
  const [moving, setMoving] = useState<{
    id: string;
    x: number;
    y: number;
    over: GraphEdge | null;
    reorder: boolean;
  } | null>(null);
  const didMove = useRef(false);
  const viewRef = useRef(view);
  const bounds = useMemo(() => graphBounds(nodes, lay), [nodes, lay]);
  const dims = useRef(bounds);
  const notesRef = useRef(notes);
  const originRef = useRef(noteOrigin);
  useEffect(() => {
    notesRef.current = notes;
    originRef.current = noteOrigin;
  });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef<{
    x: number;
    y: number;
    vx: number;
    vy: number;
    moved: boolean;
  } | null>(null);
  const pinch = useRef(0);
  useEffect(() => {
    viewRef.current = view;
    dims.current = bounds;
  });

  // Fitting the whole chain can leave blocks too small to read on a narrow
  // screen. On opening (not when asked to fit) the chain then starts at a
  // readable size from its left end, and the player pans along it.
  const openingTarget = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const n = nodes.find((n) => n.id === selected);
    openingTarget.current = n ? { x: nodeX(n, lay), y: nodeY(n) } : null;
  }, [nodes, selected, lay]);
  const fitRows = frame?.fitRows;
  const fitOnOpen = frame?.fitOnOpen ?? false;
  const initialZoom = frame?.zoom;
  const right = frame?.right ?? 0;
  const bottom = frame?.bottom ?? 0;
  // Selection opens the editor after the pointer event. Frame the paths
  // for that panel immediately, while Fit still uses the visible canvas.
  const editorBottom = frame?.editorBottom ?? bottom;
  const editorTop = frame?.editorTop ?? insetTop;
  const padding = frame ? 88 : 64;
  const minZoom = freePan ? (frame ? 0.02 : 0.1) : 0.3;
  const fit = useCallback(
    (
      w: number,
      h: number,
      whole = true,
      selection = openingTarget.current,
      reserve = bottom,
      above = insetTop,
      opening = false,
    ) => {
      if (!w) return;
      // Fit rig takes in every note too; opening a block frames the chain.
      const d = whole
        ? withNotes(
            dims.current,
            notesRef.current,
            originRef.current,
            NOTE_WIDTH,
          )
        : dims.current;
      w = Math.max(1, w - right);
      h = Math.max(1, h - reserve);
      // The toolbar sits along the top; the chain is centred in the space below it.
      const top = floating ? TOOLBAR_H : above;
      const side = floating ? 0 : insetSide;
      const scaleIn = (width: number) =>
        clamp(
          Math.min(
            (width - padding - 2 * side) / d.w,
            // A very short window leaves almost no room between the bars:
            // fit to a usable height and let the bars overlap, never to a speck.
            Math.max(MIN_FIT_HEIGHT, h - top - 32) / d.h,
          ),
          minZoom,
          1.5,
        );
      const beside =
        (whole || initialZoom !== undefined) && freePan && box.current
          ? visibleSides(box.current, side, right)
          : { left: 0, right: 0 };
      const docks = fitClearOf(w, beside, scaleIn);
      w -= docks.left + docks.right;
      const all = scaleIn(w);
      // Keep the current scale when switching views. Fit is always explicit
      // for long Focus rigs so that card labels are readable on opening.
      const target = freePan && !whole ? selection : null;
      // Keep adjacent paths tappable above the phone editor. On taller
      // rigs keep a readable scale and let the player pan to other rows.
      const rowHeight = Math.max(1, d.h - 80);
      const reading = fitRows
        ? clamp((h - top) / rowHeight, 0.5, 0.72)
        : graph.cardSize?.width
          ? 0.72
          : 0.85;
      // A phone opening with nothing selected starts readable at the IN end
      // and pans along the chain; Fit rig still shows all of it.
      // A long desktop rig does the same: shown whole, no name can be read.
      const phoneStart =
        freePan && !target && (whole ? opening && all < READABLE : fitRows);
      const s = whole
        ? phoneStart
          ? READABLE
          : all
        : freePan
          ? (initialZoom ??
            (target || phoneStart ? Math.max(all, reading) : all))
          : Math.max(all, 0.6);
      let x = docks.left + (w - d.w * s) / 2 - d.x * s;
      // At a zoom kept from the preset before, a longer chain starts at IN.
      const long = initialZoom !== undefined && d.w * s > w - 2 * side;
      if ((phoneStart && s > all) || (!whole && long))
        x = docks.left + side + 16 - d.x * s;
      const y = top + (h - top - d.h * s) / 2 - d.y * s;
      if (!freePan && s > all) x = 24 + side;
      setSmooth(!freePan || whole);
      if (!target) {
        setView({ s, x, y });
        return;
      }
      const card = {
        width: graph.cardSize?.width ?? CARD_W,
        height: (graph.cardSize?.height ?? 114) + (graph.cardSize?.below ?? 0),
      };
      const framed = frameSelection(
        { x, y, s },
        fitRows && rowHeight * s <= h - top + 24
          ? { x: target.x, y: d.y + d.h / 2 }
          : target,
        card,
        { w, h, top, side },
      );
      // Showing every row may push the last one under the editor: the block
      // itself stays clear of it.
      const under = framed.y + (target.y + card.height / 2) * s - (h - 12);
      setView(
        fitRows ? { ...framed, y: framed.y - Math.max(0, under) } : framed,
      );
    },
    [
      floating,
      minZoom,
      padding,
      insetTop,
      insetSide,
      right,
      bottom,
      freePan,
      initialZoom,
      fitRows,
      graph.cardSize?.width,
      graph.cardSize?.height,
      graph.cardSize?.below,
    ],
  );
  // React Activity reconnects observers when returning from Perform. Preserve
  // the player's view when the canvas has the same available space.
  const lastFrame = useRef<{ w: number; h: number } | null>(null);
  // Set when the layout switches; the next size report fits the chain.
  const refitPending = useRef(false);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const previous = lastFrame.current;
      const next = { w: r.width, h: r.height };
      lastFrame.current = next;
      if (freePan && previous) {
        const dx = next.w - previous.w;
        const dy = next.h - previous.h;
        if (!dx && !dy) return;
        setSize(next);
        if (refitPending.current) {
          refitPending.current = false;
          fit(next.w, next.h, true);
          return;
        }
        setView((v) => ({ ...v, x: v.x + dx / 2, y: v.y + dy / 2 }));
        return;
      }
      setSize(next);
      // A restored desktop selection must not zoom an endpoint off screen on
      // first paint. Keep the readable selection framing on narrow screens.
      fit(r.width, r.height, fitOnOpen, undefined, undefined, undefined, true);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [fit, fitOnOpen, freePan]);
  // Crossing between the phone and wider layouts (a rotation or a narrowed
  // window) changes the reserved header and editor space: fit again once the
  // canvas has its new size, so the chain is not left under the readings,
  // off screen or tiny.
  // A bar that grows, as a phone's now playing card does when a panel closes,
  // must not cover the blocks that were in view below it. When it shrinks again
  // the chain goes back, unless the player moved it, so it stays clear of the
  // panel that opens below.
  const barHeight = useRef(insetTop);
  const madeRoom = useRef<{ y: number; by: number } | null>(null);
  const makeRoom = useEffectEvent((grown: number) => {
    if (!nodes.length) return;
    const first =
      Math.min(...nodes.map((n) => nodeY(n))) -
      (graph.cardSize?.height ?? 114) / 2;
    const v = viewRef.current;
    const by = clamp(insetTop + 8 - (v.y + first * v.s), 0, grown);
    if (!by) return;
    madeRoom.current = { y: v.y + by, by };
    setView({ ...v, y: v.y + by });
  });
  const giveBack = useEffectEvent(() => {
    const made = madeRoom.current;
    madeRoom.current = null;
    const v = viewRef.current;
    if (made && v.y === made.y) setView({ ...v, y: v.y - made.by });
  });
  useEffect(() => {
    const grown = insetTop - barHeight.current;
    barHeight.current = insetTop;
    if (!freePan) return;
    if (grown > 0) makeRoom(grown);
    else if (grown < 0) giveBack();
  }, [insetTop, freePan]);
  // The same when a panel below closes: paths it pushed up under the bars come
  // back into the room it leaves.
  const panelHeight = useRef(bottom);
  useEffect(() => {
    const freed = panelHeight.current - bottom;
    panelHeight.current = bottom;
    if (!freePan) return;
    if (freed > 0) makeRoom(freed);
    else if (freed < 0) giveBack();
  }, [bottom, freePan]);
  const wasRows = useRef(fitRows);
  const refitLayout = useEffectEvent(() => {
    refitPending.current = false;
    const at = lastFrame.current;
    if (at) fit(at.w, at.h, true);
  });
  useEffect(() => {
    if (wasRows.current === fitRows) return;
    wasRows.current = fitRows;
    // Not shown yet, as when the app opens in Gig Mode: the first size report
    // opens the chain at reading size.
    if (!lastFrame.current) return;
    refitPending.current = true;
    // When the size does not change, the observer never reports; fit anyway.
    const fallback = window.setTimeout(() => {
      if (refitPending.current) refitLayout();
    }, 250);
    return () => window.clearTimeout(fallback);
  }, [fitRows]);

  const focus = (id: string, following = false) => {
    const n = nodes.find((x) => x.id === id);
    if (!n) return;
    const keepScale = freePan && (manualZoom.current || frame?.preserveZoom);
    if (fitRows && following && size.w && !keepScale) {
      fit(
        size.w,
        size.h,
        false,
        { x: nodeX(n, lay), y: nodeY(n) },
        editorBottom,
        editorTop,
      );
      return;
    }
    setSmooth(true);
    setView((v) => {
      const reserve = following ? editorBottom : bottom;
      const above = following ? editorTop : insetTop;
      const available = size.h - reserve - above;
      const height = Math.max(1, bounds.h - 80);
      const current = freePan && size.w >= 680 ? v.s : Math.max(v.s, 0.9);
      const showPaths =
        following && freePan && frame?.editorBottom !== undefined;
      const s = keepScale
        ? v.s
        : showPaths
          ? Math.min(current, Math.max(0.5, available / height))
          : current;
      const fits =
        following &&
        freePan &&
        frame &&
        (showPaths ? height : bounds.h) * s <= available + 1;
      const centreY = fits ? bounds.y + bounds.h / 2 : nodeY(n);
      return {
        s,
        x: (size.w - right) / 2 - nodeX(n, lay) * s,
        y: (size.h - reserve + (frame ? above : 0)) / 2 - centreY * s,
      };
    });
  };
  // Inserting a block selects it from outside the canvas. Give its editor
  // room without changing magnification or following position-only drags.
  const lastSelection = useRef(selected);
  // Frame a selected block. A click calls it directly; the effect below
  // reaches it through an Effect Event for selections made elsewhere.
  const reveal = (id: string) => {
    if (!freePan || !frame || !follow || !size.w || moving) return;
    const node = nodes.find((n) => n.id === id);
    if (!node) return;
    setSmooth(true);
    setView((v) =>
      frameSelection(
        v,
        { x: nodeX(node, lay), y: nodeY(node) },
        {
          width: lay.cardWidth + (graph.gap ?? 0),
          height: graph.cardSize?.height ?? 114,
        },
        {
          w: size.w - right,
          h: size.h - editorBottom,
          top: editorTop,
          side: insetSide,
        },
      ),
    );
  };
  const revealSelection = useEffectEvent(reveal);
  useEffect(() => {
    if (selected && selected !== lastSelection.current)
      revealSelection(selected);
    lastSelection.current = selected;
  }, [selected]);
  const pick = (id: string) => {
    lastSelection.current = id;
    setMenu(null);
    onSelect(id);
    if (!follow) return;
    // On a desktop Focus map move only when the editor would hide the block.
    if (freePan && frame && !fitRows) reveal(id);
    else focus(id, true);
  };
  const pan = useCallback(
    (v: View, w: number, h: number, cw: number, ch: number) =>
      freePan ? v : keepInView(v, w, h, cw, ch),
    [freePan],
  );
  const zoomAt = useCallback(
    (cx: number, cy: number, f: number, animate = false) => {
      if (freePan) manualZoom.current = true;
      setSmooth(animate);
      setView((v) => {
        const s = clamp(v.s * f, minZoom, 1.6);
        return {
          s,
          x: cx - (cx - v.x) * (s / v.s),
          y: cy - (cy - v.y) * (s / v.s),
        };
      });
    },
    [freePan, minZoom],
  );
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const factor = wheelZoom(e, freePan);
      if (factor !== null)
        zoomAt(e.clientX - r.left, e.clientY - r.top, factor);
      else {
        setSmooth(false);
        setView((v) =>
          pan(
            { ...v, x: v.x - e.deltaX, y: v.y - e.deltaY },
            r.width,
            r.height,
            dims.current.w,
            dims.current.h,
          ),
        );
      }
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [listView, freePan, pan, zoomAt]);

  // A control from outside reads the zoom and calls the same commands as the
  // floating toolbar's buttons.
  const zoom = view.s;
  const measured = size.w > 0;
  useEffect(() => {
    // Before its first size, the canvas has no zoom of its own to report.
    if (measured) control?.reportZoom(zoom);
  }, [control, zoom, measured]);
  // The highest thing drawn: a block's top edge, or the label above a path.
  const highest = Math.min(
    ...nodes.map((n) => nodeY(n) - (n.lane !== undefined ? 70 : 30)),
  );
  const drawingTop = Math.round(view.y + highest * view.s);
  useEffect(() => {
    control?.reportTop(drawingTop);
  }, [control, drawingTop]);
  useEffect(() => {
    if (!control) return;
    control.attach({
      zoomIn: () => zoomAt(size.w / 2, size.h / 2, 1.25, true),
      zoomOut: () => zoomAt(size.w / 2, size.h / 2, 0.8, true),
      fit: () => fit(size.w, size.h),
      centre: () => {
        if (selected) focus(selected, !!frame?.showPaths);
      },
      panBy: (dx, dy) => {
        setSmooth(true);
        setView((v) =>
          pan({ ...v, x: v.x + dx, y: v.y + dy }, size.w, size.h, lay.w, lay.h),
        );
      },
    });
    return () => control.attach(null);
  });

  const step = (dir: 'left' | 'right' | 'up' | 'down') => {
    const cur =
      nodes.find((n) => n.id === selected) ??
      nodes.find((n) => n.kind === 'block');
    if (!cur) return;
    let next: GraphNode | undefined;
    if (dir === 'right')
      next = nodes.find(
        (n) => n.id === edges.find((e) => e[0] === cur.id)?.[1],
      );
    if (dir === 'left')
      next = nodes.find(
        (n) => n.id === edges.find((e) => e[1] === cur.id)?.[0],
      );
    if (dir === 'up' || dir === 'down') {
      const same = nodes
        .filter((n) => lay.col[n.id] === lay.col[cur.id] && n.kind === 'block')
        .sort((a, b) => a.row - b.row);
      const i = same.findIndex((n) => n.id === cur.id);
      next = same[dir === 'up' ? i - 1 : i + 1];
    }
    if (freePan && (dir === 'left' || dir === 'right')) {
      while (next?.kind === 'cap') {
        const id: string | undefined =
          dir === 'right'
            ? edges.find((e) => e[0] === next?.id)?.[1]
            : edges.find((e) => e[1] === next?.id)?.[0];
        next = nodes.find((n) => n.id === id);
      }
    }
    if (next?.kind === 'block') {
      pick(next.id);
      if (freePan)
        Array.from(
          box.current?.querySelectorAll<HTMLElement>('[data-block]') ?? [],
        )
          .find((el) => el.dataset.block === next?.id)
          ?.querySelector('button')
          ?.focus({ preventScroll: true });
    }
  };

  const toContent = (cx: number, cy: number) => {
    const rect = box.current?.getBoundingClientRect();
    const v = viewRef.current;
    return rect
      ? { x: (cx - rect.left - v.x) / v.s, y: (cy - rect.top - v.y) / v.s }
      : { x: 0, y: 0 };
  };
  // Endpoints stretch the chain. Junctions and card faces move in two dimensions.
  const endpoint = (n: GraphNode) =>
    !!onEndpoint && n.kind === 'cap' && (n.id === 'in' || n.id === 'out');
  const canPositionJunction = (n: GraphNode) =>
    freePan && !!onPosition && !disabled && !!n.junction;
  const canMove = (n: GraphNode) =>
    !!onMove && !disabled && n.kind === 'block' && (!movable || movable(n.id));
  // A block with nothing to move or delete has only On/Off, as a round button.
  const actionsOf = (n: GraphNode) => {
    if (n.kind !== 'block' || disabled || !onToggle || !onRemoveBlock)
      return null;
    const can = actions?.(n.id) ?? { toggle: true, remove: true };
    const alone = !can.remove && !canMove(n);
    return alone && !can.toggle ? null : { ...can, alone };
  };
  // With a mouse the grip is part of the bar. A finger gets it on the block.
  const hovers = useMedia('(hover: hover)');
  const gripInBar = (n: GraphNode) => hovers && canMove(n) && !!actionsOf(n);
  const choose = (n: GraphNode) => {
    if (didMove.current) {
      didMove.current = false;
      return;
    }
    if (endpoint(n)) onEndpoint?.(n.id === 'in' ? 'in' : 'out');
    else if (n.junction && onJunction) onJunction(n.id);
    else if (n.kind !== 'cap') pick(n.id);
  };
  // Zoomed out, the bar shrinks less than its block, so it stays pressable.
  const actionScale = Math.min(1.5, Math.max(1, 1 / view.s));
  const plusScale = Math.min(1.4, actionScale);
  const startMove = (e: ReactPointerEvent, n: GraphNode) => {
    if (
      disabled ||
      e.button !== 0 ||
      (!canMove(n) &&
        !(
          onPosition &&
          (endpoint(n) || n.kind === 'block' || canPositionJunction(n))
        ))
    )
      return;
    e.stopPropagation();
    // Keep the release on the dragged button even if Escape restores it
    // under a different pointer location. A canvas click would close the editor.
    if (onPosition) e.currentTarget.setPointerCapture?.(e.pointerId);
    didMove.current = false;
    // Decide once, on press. Crossing a cable while arranging the drawing
    // must never turn a position drag into an edit of the signal path.
    const reorder =
      !onPosition || !!(e.target as Element).closest('[data-reorder]');
    const sx = e.clientX;
    const sy = e.clientY;
    let active = false;
    const over = (x: number, y: number) =>
      !reorder || !canMove(n) || endpoint(n)
        ? null
        : onPosition
          ? dropEdge(graph, lay, toContent(x, y), n.id, viewRef.current.s)
          : nearestEdge(graph, lay, toContent(x, y), n.id);
    const offset = (ev: PointerEvent) => ({
      x: (n.offset?.x ?? 0) + (ev.clientX - sx) / view.s,
      y: (n.offset?.y ?? 0) + (ev.clientY - sy) / view.s,
    });
    const mv = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      if (!active && Math.hypot(ev.clientX - sx, ev.clientY - sy) > 6) {
        active = true;
        didMove.current = true;
        setMenu(null);
      }
      if (!active) return;
      const target = over(ev.clientX, ev.clientY);
      if (!reorder) onPosition?.(n.id, offset(ev), 'move');
      const frame = onPosition && box.current?.getBoundingClientRect();
      setMoving({
        id: n.id,
        x: ev.clientX - (frame ? frame.left : 0),
        y: ev.clientY - (frame ? frame.top : 0),
        over: target,
        reorder,
      });
    };
    function clear() {
      window.removeEventListener('pointermove', mv);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      window.removeEventListener('keydown', escape, true);
      window.removeEventListener('blur', cancel);
    }
    function cancel() {
      clear();
      if (!active) return;
      if (!reorder) onPosition?.(n.id, n.offset ?? { x: 0, y: 0 }, 'cancel');
      setMoving(null);
    }
    function escape(ev: KeyboardEvent) {
      if (ev.key !== 'Escape' || !active) return;
      ev.preventDefault();
      ev.stopPropagation();
      cancel();
    }
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      if (ev.type === 'pointercancel') return cancel();
      clear();
      if (!active) return;
      const target = over(ev.clientX, ev.clientY);
      if (!reorder) onPosition?.(n.id, offset(ev), 'end');
      setMoving(null);
      if (target) {
        dropped.current = n.id;
        onMove?.(n.id, target);
        if (follow && !onPosition) setTimeout(() => focus(n.id), 0);
      }
    };
    if (onPosition) {
      window.addEventListener('keydown', escape, true);
      window.addEventListener('blur', cancel);
    }
    window.addEventListener('pointermove', mv);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  // A block moved by its buttons or keys, or by an edit elsewhere, can leave
  // the visible part of the map; Follow brings it back into view.
  const selectedAt = (() => {
    const n = nodes.find((x) => x.id === selected);
    if (!n) return '';
    // A card dragged on the map keeps its place in the chain.
    const placed = onPosition ? { ...n, offset: undefined } : n;
    return `${nodeX(placed, lay)},${nodeY(placed)}`;
  })();
  const lastAt = useRef(selectedAt);
  const followMoved = useEffectEvent((before: string) => {
    if (
      follow &&
      !moving &&
      selected &&
      before &&
      selectedAt &&
      before !== selectedAt
    ) {
      // A free map moves only when the block would be hidden.
      if (onPosition && !fitRows) reveal(selected);
      else focus(selected, true);
    }
  });
  useEffect(() => {
    const before = lastAt.current;
    lastAt.current = selectedAt;
    followMoved(before);
  }, [selectedAt]);

  const far = view.s < 0.55;
  const mini = 200 / bounds.w;
  const lanes = Array.from(
    new Set(nodes.filter((n) => n.lane !== undefined).map((n) => n.lane!)),
  ).sort((a, b) => a - b);
  const anySolo = Object.values(solo).some(Boolean);
  const dim = (n: GraphNode) =>
    n.lane !== undefined && (muted[n.lane] || (anySolo && !solo[n.lane]));
  const overflow = bounds.w * view.s > size.w || bounds.h * view.s > size.h;

  // One row of the list: a block as the map's card shows it, or a free slot.
  const row = (n: GraphNode) => {
    if (n.kind === 'slot')
      return (
        <ListRow
          key={n.id}
          leading={
            <span className="grid size-9 place-items-center rounded-full border border-dashed border-wire text-muted-foreground">
              <Plus className="size-3.5" aria-hidden="true" />
            </span>
          }
          title="Add a block here"
          caption={n.name !== 'Add a block here' ? n.name : undefined}
          onClick={() => onSelect(n.id)}
        />
      );
    const info = card?.(n.id);
    const on = info?.on ?? true;
    return (
      <ListRow
        key={n.id}
        selected={selected === n.id}
        className={cn(!on && 'opacity-60')}
        leading={
          <span className="grid size-9 place-items-center rounded-md border border-border bg-muted text-foreground">
            {n.glyph && <BlockGlyph glyph={n.glyph} className="size-4" />}
          </span>
        }
        title={n.name}
        caption={
          [info?.caption, info?.preview, !on && 'Off']
            .filter(Boolean)
            .join(' · ') || undefined
        }
        onClick={() => onSelect(n.id)}
      />
    );
  };

  if (listView)
    return (
      // The list keeps clear of what sits over the map (a header along the
      // top, meters down the sides), as the map does when it fits.
      <div
        className={cn('relative h-full overflow-y-auto p-4', className)}
        style={
          floating
            ? undefined
            : {
                paddingTop: Math.max(16, insetTop),
                paddingLeft: Math.max(16, insetSide),
                paddingRight: Math.max(16, insetSide),
              }
        }
      >
        <div className="mx-auto max-w-3xl">
          <div className="mb-3 flex items-center justify-between">
            <Eyebrow>Signal chain as a list</Eyebrow>
            {/* With the chain bar in charge, its own list button goes back. */}
            {floating && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setListView(false)}
              >
                Show the map
              </Button>
            )}
          </div>
          {/* The chain in signal order: the main line's blocks, each
              parallel path under its name, then what follows the join. */}
          <div className="grid gap-4">
            {listSections(nodes, lay.col).map((section, i) =>
              section.kind === 'main' ? (
                <List
                  key={i}
                  aria-label={i ? 'After the paths join' : 'Main line'}
                >
                  {section.nodes.map(row)}
                </List>
              ) : (
                <section
                  key={i}
                  aria-label={`Split into ${section.lanes.length} paths`}
                  className="grid gap-3"
                >
                  <Eyebrow>
                    Split into {section.lanes.length} paths, joined after
                  </Eyebrow>
                  {section.lanes.map(({ lane, nodes: path }) => (
                    <div
                      key={lane}
                      className="grid gap-1 border-l border-dashed border-wire pl-3"
                    >
                      <span className="font-mono text-2xs font-medium text-muted-foreground">
                        {laneLabel ? laneLabel(lane) : `Path ${lane + 1}`}
                      </span>
                      <List
                        aria-label={
                          laneLabel ? laneLabel(lane) : `Path ${lane + 1}`
                        }
                      >
                        {path.map(row)}
                      </List>
                    </div>
                  ))}
                </section>
              ),
            )}
          </div>
        </div>
      </div>
    );

  return (
    <div
      ref={box}
      tabIndex={0}
      role="application"
      aria-label="Signal chain. Drag to pan, pinch or press plus and minus to zoom, arrow keys to move between blocks."
      data-slot="chain-canvas"
      data-beat={beat ? true : undefined}
      style={
        beat
          ? ({ '--chain-beat': `${beat.periodMs}ms` } as CSSProperties)
          : undefined
      }
      data-positioning={onPosition && moving ? true : undefined}
      data-reordering={onPosition && moving?.over ? true : undefined}
      // Its own bottom layer: blocks, wires and notes keep their order among
      // themselves but never rise above readings, editors, docks or the header.
      className={cn(
        'relative isolate z-0 h-full min-h-0 cursor-grab touch-none overflow-clip outline-none select-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing',
        className,
      )}
      onKeyDown={(e) => {
        // Typing in a note or using its menu keeps every key: "0" is a
        // digit there, and the arrows move the text cursor.
        if (
          (e.target as HTMLElement).closest(
            'textarea, input, [contenteditable="true"], [role="menu"]',
          )
        )
          return;
        const m: Record<string, () => void> = {
          ArrowRight: () => step('right'),
          ArrowLeft: () => step('left'),
          ArrowUp: () => step('up'),
          ArrowDown: () => step('down'),
          '+': () => zoomAt(size.w / 2, size.h / 2, 1.25, true),
          '-': () => zoomAt(size.w / 2, size.h / 2, 0.8, true),
          '0': () => fit(size.w, size.h),
          Escape: () => {
            if (freePan && !menu) onSelect(null);
            setMenu(null);
          },
        };
        const f = m[e.key];
        if (f) {
          e.preventDefault();
          f();
        }
      }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        if (freePan && (e.target as HTMLElement).closest('button')) return;
        if (freePan) e.currentTarget.setPointerCapture?.(e.pointerId);
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        drag.current = {
          x: e.clientX,
          y: e.clientY,
          vx: view.x,
          vy: view.y,
          moved: false,
        };
        if (pointers.current.size === 2) {
          const [a, b] = [...pointers.current.values()];
          pinch.current = Math.hypot(a!.x - b!.x, a!.y - b!.y);
        }
      }}
      onPointerMove={(e) => {
        if (!pointers.current.has(e.pointerId)) return;
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pointers.current.size === 2) {
          const [a, b] = [...pointers.current.values()];
          const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
          const rect = box.current!.getBoundingClientRect();
          if (pinch.current)
            zoomAt(
              (a!.x + b!.x) / 2 - rect.left,
              (a!.y + b!.y) / 2 - rect.top,
              d / pinch.current,
            );
          pinch.current = d;
          if (drag.current) drag.current.moved = true;
          return;
        }
        const d = drag.current;
        if (!d) return;
        const dx = e.clientX - d.x;
        const dy = e.clientY - d.y;
        if (!d.moved && Math.hypot(dx, dy) > 4) {
          d.moved = true;
          box.current?.setPointerCapture(e.pointerId);
        }
        if (d.moved) {
          setSmooth(false);
          setView((v) =>
            pan(
              { ...v, x: d.vx + dx, y: d.vy + dy },
              size.w,
              size.h,
              lay.w,
              lay.h,
            ),
          );
        }
      }}
      onPointerUp={(e) => {
        pointers.current.delete(e.pointerId);
        if (freePan && pinch.current) drag.current = null;
        pinch.current = 0;
      }}
      onPointerCancel={(e) => {
        pointers.current.delete(e.pointerId);
        if (freePan) {
          drag.current = null;
          pinch.current = 0;
        }
      }}
      onClick={
        freePan
          ? (e) => {
              if (!(e.target as Element).closest('button')) onSelect(null);
            }
          : undefined
      }
      onClickCapture={(e) => {
        if (
          drag.current?.moved &&
          (!freePan || !(e.target as HTMLElement).closest('button'))
        ) {
          e.stopPropagation();
          drag.current.moved = false;
        }
      }}
    >
      {/* A screen may end the drawing below its own bars. The canvas around it
          still takes every press and drag there. */}
      <div data-slot="canvas-drawing" className="absolute inset-0">
        {notes && (
          <div
            aria-label="Canvas notes"
            role="group"
            data-slot="canvas-notes"
            data-scale={view.s}
            className={cn(
              'pointer-events-none absolute top-0 left-0 z-[15] origin-top-left',
              smooth &&
                'transition-transform duration-300 ease-out motion-reduce:transition-none',
            )}
            // Notes are measured from IN, which stays put as the chain grows.
            style={{
              transform: `translate(${view.x + noteOrigin.x * view.s}px, ${
                view.y + noteOrigin.y * view.s
              }px) scale(${view.s})`,
            }}
          >
            {notes.map((note) => (
              <div
                key={note.id}
                className="pointer-events-auto absolute origin-top-left"
                // Zoomed out, a note keeps a readable size at its place.
                style={{
                  left: note.x,
                  top: note.y,
                  transform:
                    noteReadable > 1 ? `scale(${noteReadable})` : undefined,
                }}
              >
                <CanvasNote
                  note={note}
                  scale={view.s}
                  readable={noteReadable}
                  editable={!!onNotes}
                  restAfter={noteRestAfter}
                  onChange={(next) =>
                    onNotes?.(notes.map((n) => (n.id === next.id ? next : n)))
                  }
                  onRemove={() =>
                    onNotes?.(notes.filter((n) => n.id !== note.id))
                  }
                />
              </div>
            ))}
          </div>
        )}
        <div
          className={cn(
            'absolute top-0 left-0 origin-top-left',
            smooth &&
              'transition-transform duration-300 ease-out motion-reduce:transition-none',
          )}
          style={{
            width: lay.w,
            height: lay.h,
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})`,
            // Small labels undo some of the zoom, so a finger can read them.
            ['--label-scale' as string]: actionScale,
            ['--canvas-scale' as string]: view.s,
          }}
        >
          <svg
            className="absolute inset-0"
            style={
              onPosition
                ? { overflow: 'visible', pointerEvents: 'none' }
                : undefined
            }
            width={lay.w}
            height={lay.h}
            aria-hidden
          >
            <defs>
              {[
                ['arrow', 'var(--color-muted-foreground)'],
                ['arrowHi', 'var(--color-foreground)'],
              ].map(([id, c]) => (
                <marker
                  key={id}
                  id={`chain-${id}`}
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  markerWidth={freePan ? 14 : 9}
                  markerHeight={freePan ? 14 : 9}
                  markerUnits="userSpaceOnUse"
                  orient="auto"
                >
                  <path
                    d="M1.5 1.5 L8.5 5 L1.5 8.5"
                    fill="none"
                    stroke={c}
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </marker>
              ))}
            </defs>
            {edges.map(([a, b]) => {
              const p = byId(a);
              const q = byId(b);
              const { d } = edgeShape(p, q, lay);
              const hi = selected === a || selected === b;
              const faded = dim(p) || dim(q) || !lay.reach.has(a);
              const stops = silent ?? off;
              const quiet = !!silent?.(a) || !!silent?.(b);
              const scene =
                tintWires &&
                !faded &&
                !stops?.(a) &&
                !stops?.(b) &&
                (wire?.(a) ?? wire?.(b));
              const ink = hi
                ? 'var(--color-foreground)'
                : 'var(--color-muted-foreground)';
              const dropTarget =
                !!onPosition && moving?.over?.[0] === a && moving.over[1] === b;
              return (
                <path
                  key={`${a}-${b}`}
                  d={d}
                  data-edge-from={a}
                  data-edge-to={b}
                  data-faded={faded || undefined}
                  data-resting={quiet || undefined}
                  data-flow={(flowing && !faded) || undefined}
                  data-in-scene={scene ? true : undefined}
                  data-drop-preview={dropTarget || undefined}
                  data-line-new={arrived.lines.has(`${a}>${b}`) || undefined}
                  fill="none"
                  strokeWidth={dropTarget ? 3 : scene ? 2 : hi ? 1.75 : 1.25}
                  strokeDasharray="5 5"
                  markerEnd={`url(#chain-${hi ? 'arrowHi' : 'arrow'})`}
                  style={{
                    stroke: dropTarget
                      ? 'var(--color-brand)'
                      : scene
                        ? scene
                        : ink,
                    opacity:
                      dropTarget || scene
                        ? 1
                        : faded
                          ? 0.2
                          : hi
                            ? 0.85
                            : quiet
                              ? 0.35
                              : 0.5,
                  }}
                />
              );
            })}
          </svg>

          {editable &&
            edges.map(([a, b]) => {
              if (far && !moving && !plusAlways?.([a, b])) return null;
              const p = byId(a);
              const q = byId(b);
              const { x, y } = edgeMid(p, q, lay);
              const open = menu?.edge[0] === a && menu.edge[1] === b;
              const target = moving?.over?.[0] === a && moving.over[1] === b;
              return (
                <div
                  key={`+${a}-${b}`}
                  data-slot="chain-plus"
                  data-pulse={target || undefined}
                  className="absolute z-10"
                  // Zoomed out, it shrinks less than the blocks, for a finger.
                  style={{ left: x, top: y, scale: freePan ? plusScale : 1 }}
                >
                  {(onInsert || onBranch || onPlus) &&
                    (plusAllowed?.([a, b]) ?? true) && (
                      <button
                        data-preset-gap={plusDropKey?.([a, b])}
                        aria-label={
                          plusLabel?.([a, b]) ??
                          `Add a block between ${p.name} and ${q.name}`
                        }
                        onClick={() =>
                          onPlus
                            ? onPlus([a, b])
                            : setMenu(
                                open ? null : { edge: [a, b], mode: 'menu' },
                              )
                        }
                        className={cn(
                          'absolute grid size-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-dashed border-border bg-background text-muted-foreground transition-opacity hover:border-foreground hover:text-foreground focus-visible:opacity-100',
                          target
                            ? 'scale-150 border-brand bg-brand/15 text-foreground opacity-100'
                            : moving
                              ? 'opacity-90'
                              : open
                                ? 'opacity-100'
                                : 'opacity-50 hover:opacity-100',
                        )}
                      >
                        <Plus className="size-3" />
                      </button>
                    )}
                  {!(onInsert || onBranch || onPlus) && moving && (
                    <span
                      className={cn(
                        'absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border border-dashed',
                        target
                          ? 'scale-150 border-brand bg-brand/15'
                          : 'border-border',
                      )}
                    />
                  )}
                  {open && menu && (
                    <div
                      role="dialog"
                      aria-label="On this connection"
                      className="shadow-xl absolute top-4 left-0 z-30 w-64 origin-top-left rounded-xl border border-border bg-popover p-2 text-popover-foreground"
                      style={{ transform: `scale(${1 / view.s})` }}
                      onPointerDown={(e) => e.stopPropagation()}
                    >
                      {menu.mode === 'menu' ? (
                        <div className="grid gap-0.5 text-sm">
                          <Eyebrow className="px-2 py-1">
                            {p.name} → {q.name}
                          </Eyebrow>
                          {onInsert && (
                            <button
                              className="flex items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-accent"
                              onClick={() =>
                                setMenu({ edge: [a, b], mode: 'insert' })
                              }
                            >
                              <Plus className="size-4" /> Add a block here
                            </button>
                          )}
                          {onBranch && (
                            <button
                              className="flex items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-accent"
                              onClick={() =>
                                setMenu({ edge: [a, b], mode: 'branch' })
                              }
                            >
                              <GitFork className="size-4" /> Branch a parallel
                              path here
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="grid gap-2">
                          <Eyebrow className="px-1">
                            {menu.mode === 'insert'
                              ? 'Add a block between'
                              : 'New parallel path with'}{' '}
                            {p.name} and {q.name}
                          </Eyebrow>
                          <Choices
                            choices={choices}
                            onPick={(c) => {
                              (menu.mode === 'insert' ? onInsert : onBranch)?.(
                                [a, b],
                                c,
                              );
                              setMenu(null);
                            }}
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

          {lanes.map((l) => {
            const laneNodes = nodes.filter((n) => n.lane === l);
            const first = laneNodes.reduce((m, n) =>
              lay.col[n.id]! < lay.col[m.id]! ? n : m,
            );
            return (
              <div
                key={l}
                className={cn(
                  'shadow-sm absolute flex items-center gap-1 rounded-full border border-border bg-card px-2 py-0.5 text-[11px]',
                  far && 'opacity-0',
                )}
                style={{
                  left: nodeX(first, lay) - (graph.cardSize ? 0 : 60),
                  top:
                    nodeY(first) -
                    (graph.cardSize ? graph.cardSize.height / 2 + 20 : 66),
                  transform: graph.cardSize
                    ? 'translate(-50%, -100%)'
                    : undefined,
                }}
              >
                <span className="font-semibold">
                  {laneLabel ? laneLabel(l) : `Path ${l + 1}`}
                </span>
                {onToggleSolo && (
                  <button
                    aria-pressed={!!solo[l]}
                    aria-label={`Solo path ${l + 1}`}
                    onClick={() => onToggleSolo(l)}
                    className={cn(
                      'rounded px-1 font-mono font-bold',
                      solo[l]
                        ? 'bg-brand text-brand-foreground'
                        : 'text-muted-foreground hover:bg-accent',
                    )}
                  >
                    S
                  </button>
                )}
                {onToggleMute && (
                  <button
                    aria-pressed={!!muted[l]}
                    aria-label={`Mute path ${l + 1}`}
                    onClick={() => onToggleMute(l)}
                    className={cn(
                      'rounded px-1 font-mono font-bold',
                      muted[l]
                        ? 'bg-foreground text-background'
                        : 'text-muted-foreground hover:bg-accent',
                    )}
                  >
                    M
                  </button>
                )}
              </div>
            );
          })}

          {nodes.map((n) => {
            const sel = selected === n.id;
            const cap = n.kind === 'cap';
            // A free slot is round like a joint, but it can be pressed.
            const slot = n.kind === 'slot';
            const round = cap || slot;
            const custom = endpoint(n) ? n.id.toUpperCase() : nodeContent?.(n);
            const info = round ? undefined : card?.(n.id);
            const on = info?.on ?? true;
            const mark = !cap && tint?.(n.id);
            return (
              <div
                key={n.id}
                className={cn(
                  'group/node absolute -translate-x-1/2 -translate-y-1/2',
                  round ? 'size-10' : 'h-14',
                  (dim(n) ||
                    (!freePan && off?.(n.id)) ||
                    (!onPosition && moving?.id === n.id)) &&
                    'opacity-30',
                )}
                data-slot="chain-node"
                data-actions={!!actionsOf(n) || undefined}
                data-block={custom && !round ? n.id : undefined}
                data-in-scene={mark ? true : undefined}
                data-resting={silent?.(n.id) || undefined}
                data-dragging={
                  onPosition && moving?.id === n.id
                    ? moving.reorder
                      ? 'order'
                      : 'position'
                    : undefined
                }
                data-settle={arrived.blocks.has(n.id) || undefined}
                style={{
                  left: nodeX(n, lay),
                  top: nodeY(n),
                  width: round ? undefined : lay.cardWidth,
                }}
              >
                {beat &&
                  cap &&
                  (n.id.toLowerCase() === 'in' ||
                    n.id.toLowerCase() === 'out') && (
                    <span
                      key={beat.count}
                      aria-hidden="true"
                      data-beat-ring
                      data-strong={beat.strong || undefined}
                      className="pointer-events-none absolute inset-0 rounded-full"
                    />
                  )}
                <button
                  data-endpoint={endpoint(n) ? n.id : undefined}
                  data-junction={freePan ? n.junction : undefined}
                  disabled={
                    freePan && cap && !endpoint(n) && !canPositionJunction(n)
                  }
                  aria-description={
                    [
                      custom && info?.preview,
                      endpoint(n)
                        ? 'Drag horizontally or use Alt and an arrow key to stretch the rig. Select to open levels.'
                        : canPositionJunction(n)
                          ? 'Drag or use Alt and an arrow key to position this junction.'
                          : onPosition && canMove(n)
                            ? 'Drag the card to position it. Drag the six dots or use Alt and an arrow key to change signal order.'
                            : onPosition && !disabled && n.kind === 'block'
                              ? 'Drag the card to position it.'
                              : undefined,
                    ]
                      .filter(Boolean)
                      .join(' · ') || undefined
                  }
                  onPointerDown={(e) => startMove(e, n)}
                  onKeyDown={(e) => {
                    if (
                      (!onKeyMove && !canPositionJunction(n)) ||
                      disabled ||
                      !e.altKey
                    )
                      return;
                    const directions = {
                      ArrowLeft: 'left',
                      ArrowRight: 'right',
                      ArrowUp: 'up',
                      ArrowDown: 'down',
                    } as const;
                    const key = directions[e.key as keyof typeof directions];
                    if (!key) return;
                    e.preventDefault();
                    e.stopPropagation();
                    if (canPositionJunction(n)) {
                      const dx =
                        key === 'left' ? -40 : key === 'right' ? 40 : 0;
                      const dy = key === 'up' ? -40 : key === 'down' ? 40 : 0;
                      onPosition?.(
                        n.id,
                        {
                          x: (n.offset?.x ?? 0) + dx,
                          y: (n.offset?.y ?? 0) + dy,
                        },
                        'end',
                      );
                    } else if (endpoint(n)) {
                      if (key === 'left' || key === 'right')
                        onPosition?.(
                          n.id,
                          {
                            x: (n.offset?.x ?? 0) + (key === 'left' ? -40 : 40),
                            y: 0,
                          },
                          'end',
                        );
                    } else onKeyMove?.(n.id, key);
                  }}
                  style={
                    // Keep the outer ends legible on a long fitted rig. Anchor the
                    // edge facing the wire so the adjacent insert stays usable.
                    endpoint(n) && view.s < 1
                      ? {
                          transformOrigin:
                            n.id === 'in' ? 'right center' : 'left center',
                          transform: 'scale(' + 1 / view.s + ')',
                        }
                      : mark
                        ? {
                            borderColor: mark,
                            backgroundColor: sel
                              ? undefined
                              : `color-mix(in oklab, ${mark} 12%, var(--color-card))`,
                          }
                        : undefined
                  }
                  onClick={() => choose(n)}
                  aria-pressed={sel}
                  aria-label={
                    endpoint(n)
                      ? n.id === 'in'
                        ? 'IN · Input levels'
                        : 'OUT · Output levels'
                      : canPositionJunction(n)
                        ? n.junction === 'split'
                          ? 'Split junction'
                          : 'Merge junction'
                        : custom
                          ? undefined
                          : round
                            ? n.name
                            : [
                                n.name,
                                info?.caption,
                                info?.preview,
                                !on && 'Off',
                                on && info?.unsaved && 'Unsaved',
                                info?.load === 'loading' && 'Loading',
                                info?.load === 'failed' && 'Failed to load',
                                info?.sceneMark && 'changed by this scene',
                              ]
                                .filter(Boolean)
                                .join(' ')
                  }
                  title={
                    endpoint(n)
                      ? 'Drag to stretch the chain · Click for levels'
                      : canPositionJunction(n)
                        ? onJunction
                          ? 'Drag to position · Click for paths'
                          : 'Drag to position this junction'
                        : canMove(n) && !actionsOf(n)
                          ? onPosition
                            ? [
                                n.name,
                                info?.caption,
                                info?.preview,
                                'Drag to position. Use the six dots to change signal order.',
                              ]
                                .filter(Boolean)
                                .join(' · ')
                            : 'Drag onto a line to move it'
                          : undefined
                  }
                  className={cn(
                    'group/block relative size-full outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    endpoint(n) &&
                      'cursor-ew-resize touch-none text-[13px]! after:absolute after:-inset-1 hover:border-brand hover:text-brand',
                    canPositionJunction(n) && 'cursor-move touch-none',
                    onPosition && !disabled && !round
                      ? moving?.id === n.id && moving.reorder
                        ? 'cursor-grabbing'
                        : 'cursor-move'
                      : canMove(n) && 'cursor-grab active:cursor-grabbing',
                    slot
                      ? 'grid place-items-center rounded-full border-2 border-dashed border-input bg-background text-muted-foreground hover:border-foreground hover:text-foreground'
                      : cap
                        ? cn(
                            'grid place-items-center rounded-full bg-background font-mono text-[11px] font-bold',
                            freePan && (endpoint(n) || n.junction)
                              ? 'border border-wire text-muted-foreground hover:border-brand hover:text-brand'
                              : 'border-2 border-foreground',
                          )
                        : cn(
                            'grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2.5 rounded-pad border px-2.5 text-left transition-[background-color,box-shadow] duration-[var(--duration-fast)]',
                            sel
                              ? 'border-foreground bg-foreground text-background shadow-raised'
                              : 'border-input bg-card hover:bg-accent',
                            (!on || (freePan && off?.(n.id))) &&
                              'border-dashed',
                            // Selected keeps its light ink on the dark card.
                            !on && !sel && 'text-muted-foreground',
                          ),
                  )}
                >
                  {canMove(n) && !gripInBar(n) && (
                    <DragGrip selected={sel} reorder={!!onPosition} />
                  )}
                  {custom ??
                    (slot ? (
                      <Plus aria-hidden="true" className="size-4" />
                    ) : cap ? (
                      n.name
                    ) : (
                      <>
                        <span
                          aria-hidden="true"
                          className={cn(
                            'relative grid size-9 place-items-center rounded-lg border [&_img]:size-full [&_img]:rounded-md [&_img]:object-cover [&_svg]:size-5',
                            sel
                              ? 'border-background/40 bg-background/10'
                              : 'border-border bg-background',
                            !on && 'border-dashed [&_svg]:opacity-60',
                          )}
                        >
                          {face?.(n.id) ?? (
                            <BlockGlyph glyph={n.glyph!} className="size-5" />
                          )}
                          <Led
                            kind={
                              !info?.kind || info.kind === 'other'
                                ? info
                                  ? 'lv2'
                                  : 'amp'
                                : info.kind
                            }
                            on={on}
                            className={cn(
                              'absolute -top-1 -right-1 size-2.5',
                              sel && 'border-background',
                            )}
                          />
                        </span>
                        <span className="grid min-w-0">
                          <span className="truncate text-sm font-semibold">
                            {n.name}
                          </span>
                          {/* Spaces between the lines (a grid draws none) keep the
                          visible words matching the block's spoken name. */}
                          {info?.caption && ' '}
                          {info?.caption && !info.readings?.length && (
                            <span
                              className={cn(
                                'truncate small-caps text-xs',
                                sel
                                  ? 'text-background/70'
                                  : 'text-muted-foreground',
                              )}
                            >
                              {info.caption}
                            </span>
                          )}
                          {info?.preview && ' '}
                          {info?.readings?.length ? (
                            <BlockReadings readings={info.readings} compact />
                          ) : (
                            info?.preview && (
                              <span
                                className={cn(
                                  'truncate font-mono text-xs tabular-nums',
                                  sel
                                    ? 'text-background/80'
                                    : 'text-foreground/80',
                                )}
                              >
                                {info.preview}
                              </span>
                            )
                          )}
                        </span>
                        {(!on || info?.unsaved || info?.load) && ' '}
                        {(!on || info?.unsaved || info?.load) && (
                          <span
                            aria-hidden="true"
                            className={cn(
                              'absolute -top-2 right-2 rounded-full border px-1.5 small-caps text-2xs leading-4 font-medium',
                              info?.load === 'failed'
                                ? 'border-destructive bg-background text-destructive'
                                : sel
                                  ? 'border-background/60 bg-foreground text-background'
                                  : !on || info?.load
                                    ? 'border-border bg-background text-muted-foreground'
                                    : 'border-brand bg-background text-foreground',
                              info?.load === 'loading' &&
                                'motion-safe:animate-pulse',
                            )}
                          >
                            {info?.load === 'failed'
                              ? 'Failed'
                              : info?.load === 'loading'
                                ? 'Loading'
                                : !on
                                  ? 'Off'
                                  : 'Unsaved'}
                          </span>
                        )}
                        {info?.sceneMark && (
                          <span
                            aria-hidden="true"
                            className={cn(
                              'absolute bottom-1 left-1 size-1.5 rotate-45',
                              sel ? 'bg-background' : 'bg-foreground',
                            )}
                          />
                        )}
                      </>
                    ))}
                </button>
                {actionsOf(n) && (
                  <span
                    data-slot="block-bar"
                    // One pill across the block's top edge, whatever border the
                    // block has.
                    style={{ scale: actionScale }}
                    className={cn(
                      'pointer-events-none absolute top-0 left-1/2 z-10 flex h-8 -translate-x-1/2 -translate-y-1/2 divide-x divide-border overflow-hidden rounded-full border border-input bg-card text-muted-foreground opacity-0 shadow-raised transition-opacity duration-[var(--duration-fast)] group-focus-within/node:pointer-events-auto group-focus-within/node:opacity-100 group-hover/node:pointer-events-auto group-hover/node:opacity-100 group-data-[dragging=order]/node:opacity-100 group-data-[dragging=position]/node:opacity-0! motion-reduce:transition-none [&>*]:grid [&>*]:w-9 [&>*]:place-items-center [&>*]:outline-none [&>*]:focus-visible:ring-2 [&>*]:focus-visible:ring-ring [&>*]:focus-visible:ring-inset',
                      // Too small for a finger; the open panel has both actions.
                      '[@media(hover:none)]:hidden',
                    )}
                  >
                    <button
                      type="button"
                      className="enabled:hover:bg-accent enabled:hover:text-foreground disabled:[&>svg]:opacity-40"
                      disabled={!actionsOf(n)!.toggle}
                      aria-label={
                        (off?.(n.id) ? 'Turn on ' : 'Bypass ') + n.name
                      }
                      title={off?.(n.id) ? 'Turn on' : 'Bypass'}
                      onClick={() => onToggle!(n.id)}
                    >
                      <Power
                        aria-hidden="true"
                        weight="bold"
                        className={cn('size-4', !off?.(n.id) && 'text-brand')}
                      />
                    </button>
                    {gripInBar(n) && (
                      // Alt and the arrow keys do the same from the block.
                      <span
                        aria-hidden="true"
                        data-slot="drag-grip"
                        data-reorder={!!onPosition || undefined}
                        title={
                          onPosition
                            ? 'Drag to change the signal order'
                            : 'Drag'
                        }
                        className="w-12! cursor-grab touch-none hover:bg-accent hover:text-foreground active:cursor-grabbing"
                        onPointerDown={(e) => startMove(e, n)}
                        onClick={() => choose(n)}
                      >
                        <DotsSix weight="bold" className="size-5" />
                      </span>
                    )}
                    {!actionsOf(n)!.alone && (
                      <button
                        type="button"
                        className="enabled:hover:bg-accent enabled:hover:text-destructive disabled:[&>svg]:opacity-40"
                        disabled={!actionsOf(n)!.remove}
                        aria-label={'Delete ' + n.name}
                        title="Delete"
                        onClick={() => onRemoveBlock!(n.id)}
                      >
                        <Trash aria-hidden="true" className="size-4" />
                      </button>
                    )}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {moving?.reorder && onPosition && (
        <div
          aria-hidden="true"
          data-slot="chain-drag-preview"
          className={cn(
            'pointer-events-none absolute z-20 grid w-44 -translate-x-1/2 gap-1 rounded-pad border bg-card px-3 py-2 text-foreground shadow-raised',
            moving.over ? 'border-brand' : 'border-wire',
          )}
          style={{ left: moving.x, top: moving.y + 12 }}
        >
          <strong className="line-clamp-2 text-sm">
            {byId(moving.id).name}
          </strong>
          <span className="text-xs text-muted-foreground">
            {moving.over ? 'Release to move here' : 'Drop on a connection'}
          </span>
        </div>
      )}
      {moving?.over && onPosition && (
        <span className="sr-only" role="status">
          Move {byId(moving.id).name} between{' '}
          {byId(moving.over[0])?.name ?? 'input'} and{' '}
          {byId(moving.over[1])?.name ?? 'output'}
        </span>
      )}
      {moving &&
        !onPosition &&
        (() => {
          const n = byId(moving.id);
          const over = moving.over;
          const emptied = pathEmptiedBy(graph, n.id);
          return (
            <div
              className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-1/2"
              style={{ left: moving.x, top: moving.y }}
            >
              <span className="shadow-xl mx-auto grid size-16 place-items-center rounded-xl border-2 border-foreground bg-card opacity-90">
                <BlockGlyph glyph={n.glyph!} className="size-8" />
              </span>
              <span
                role="status"
                className="shadow-lg absolute top-full left-1/2 mt-2 w-60 -translate-x-1/2 rounded-lg border border-border bg-popover px-3 py-2 text-center text-xs"
              >
                {over ? (
                  <>
                    Move <strong>{n.name}</strong> between{' '}
                    <strong>{byId(over[0]).name}</strong> and{' '}
                    <strong>{byId(over[1]).name}</strong>
                    {emptied !== null && (
                      <span className="mt-1 block text-muted-foreground">
                        Path {emptied + 1} will have no blocks, so it becomes a
                        dry path.
                      </span>
                    )}
                  </>
                ) : (
                  'Drop on a connection to move it. Drop anywhere else to cancel.'
                )}
              </span>
            </div>
          );
        })()}

      {floating && (
        <div
          className="shadow-md absolute top-3 right-3 flex max-w-[calc(100%-1.5rem)] items-center gap-1 rounded-lg border border-border bg-popover p-1"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <Button
            variant="ghost"
            size="icon-sm"
            className="max-sm:hidden"
            aria-label="Zoom out"
            onClick={() => zoomAt(size.w / 2, size.h / 2, 0.8, true)}
          >
            <MagnifyingGlassMinus />
          </Button>
          <span className="w-11 text-center font-mono text-xs max-sm:hidden">
            {Math.round(view.s * 100)}%
          </span>
          <Button
            variant="ghost"
            size="icon-sm"
            className="max-sm:hidden"
            aria-label="Zoom in"
            onClick={() => zoomAt(size.w / 2, size.h / 2, 1.25, true)}
          >
            <MagnifyingGlassPlus />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Fit the whole chain"
            onClick={() => fit(size.w, size.h)}
          >
            <CornersOut />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Centre on the selected block"
            disabled={!selected}
            onClick={() => selected && focus(selected)}
          >
            <Crosshair />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Show the chain as a list"
            onClick={() => setListView(true)}
          >
            <ListBullets />
          </Button>
          {toolbarExtra}
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Minimap"
            aria-pressed={minimap}
            title={minimap ? 'Hide the minimap' : 'Show the minimap'}
            className={cn('max-sm:hidden', minimap && 'bg-accent')}
            onClick={() => setMinimap(!minimap)}
          >
            <MapTrifold />
          </Button>
          <label className="flex items-center gap-1.5 pr-2 pl-1 text-xs">
            <span className="max-sm:sr-only">Follow</span>
            <Switch
              checked={follow}
              onCheckedChange={setFollow}
              aria-label="Follow the selected block"
            />
          </label>
        </div>
      )}
      {floating && (
        <p className="rounded pointer-events-none absolute bottom-3 left-4 max-w-[60%] bg-background/80 px-2 py-1 text-xs text-muted-foreground max-sm:hidden">
          {freePan
            ? 'Drag to pan · Scroll or pinch to zoom'
            : editable
              ? 'Drag to pan · pinch or ⌘-scroll to zoom · arrow keys move along the chain · + on a line adds a block · drag a block onto a line to move it'
              : (readOnlyNote ??
                'Drag to pan · pinch or ⌘-scroll to zoom · arrow keys move along the chain')}
        </p>
      )}
      {overflow && minimap && (
        <div
          role="group"
          aria-label="Chain overview map"
          className="shadow-md absolute right-3 bottom-3 overflow-hidden rounded-lg border border-border bg-popover/90"
          style={{ width: 200, height: bounds.h * mini }}
          onPointerDown={(e) => {
            e.stopPropagation();
            const rect = e.currentTarget.getBoundingClientRect();
            const cx = bounds.x + (e.clientX - rect.left) / mini;
            const cy = bounds.y + (e.clientY - rect.top) / mini;
            setSmooth(true);
            setView((v) => ({
              ...v,
              x: size.w / 2 - cx * v.s,
              y: size.h / 2 - cy * v.s,
            }));
          }}
        >
          {nodes.map((n) => (
            <span
              key={n.id}
              className={cn(
                'absolute size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-sm',
                selected === n.id ? 'bg-brand' : 'bg-foreground/60',
              )}
              style={{
                left: (nodeX(n, lay) - bounds.x) * mini,
                top: (nodeY(n) - bounds.y) * mini,
              }}
            />
          ))}
          <span
            className="absolute border border-brand bg-brand/10"
            style={{
              left: (-view.x / view.s - bounds.x) * mini,
              top: (-view.y / view.s - bounds.y) * mini,
              width: (size.w / view.s) * mini,
              height: (size.h / view.s) * mini,
            }}
          />
        </div>
      )}
    </div>
  );
}
