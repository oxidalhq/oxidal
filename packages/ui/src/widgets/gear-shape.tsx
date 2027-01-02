// SPDX-FileCopyrightText: 2027 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { memo, type ReactNode, useId } from 'react';

import {
  type Gear,
  type GearLook,
  type Maker,
  type Metal,
  SIZE,
} from '../lib/gear';

type Paint = {
  look: GearLook;
  id: string;
  body: string;
  edge: string;
  line: number;
  metal: string;
  mark: string;
  cloth: string;
  /** The picture whose colours the gear wears. */
  wear?: string;
  /** TONE3000's full logo, until the player has seen it once. */
  fullLogo?: boolean;
};

const MATERIAL = {
  real: {
    body: '#25231f',
    edge: '#100f0d',
    metal: '#cfc8ba',
    mark: '#1a1916',
    cloth: '#4b443a',
  },
  ink: {
    body: 'var(--background)',
    edge: 'var(--foreground)',
    metal: 'var(--background)',
    mark: 'var(--foreground)',
    cloth: 'var(--background)',
  },
  oxide: {
    body: '#57534d',
    edge: '#2b2825',
    metal: '#8b857b',
    mark: '#1f1c19',
    cloth: '#37332e',
  },
  plain: {
    body: '#a6abac',
    edge: '#3c4144',
    metal: '#cfd2d0',
    mark: '#25292b',
    cloth: '#8b9193',
  },
} satisfies Record<GearLook, Omit<Paint, 'look' | 'id' | 'line'>>;

/**
 * Bare metal, its panel, and the two colours it oxidises to, as the red, green
 * and blue a filter wants.
 */
const METALS: Record<
  Metal,
  { body: string; metal: string; rust: string[]; dark: string[] }
> = {
  // Iron rusts.
  iron: {
    body: '#57534d',
    metal: '#8b857b',
    rust: ['.71', '.30', '.13'],
    dark: ['.33', '.13', '.07'],
  },
  // Copper turns green.
  copper: {
    body: '#87513a',
    metal: '#b98a6b',
    rust: ['.33', '.62', '.54'],
    dark: ['.13', '.36', '.33'],
  },
  // Brass darkens to olive and gold.
  brass: {
    body: '#7d6a3c',
    metal: '#b9a46c',
    rust: ['.70', '.58', '.30'],
    dark: ['.40', '.34', '.18'],
  },
  // Heated steel goes blue and violet.
  steel: {
    body: '#54606b',
    metal: '#8f9aa3',
    rust: ['.29', '.42', '.68'],
    dark: ['.40', '.25', '.48'],
  },
  // Aluminium goes chalky.
  aluminium: {
    body: '#8d9190',
    metal: '#b9bcba',
    rust: ['.84', '.85', '.82'],
    dark: ['.45', '.48', '.49'],
  },
};
const KIND_METAL: Record<Gear['kind'], Metal> = {
  amp: 'iron',
  rig: 'iron',
  cab: 'brass',
  pedal: 'copper',
  treadle: 'brass',
  rack: 'aluminium',
  room: 'copper',
  experiment: 'steel',
};
const metalOf = (gear: Pick<Gear, 'kind' | 'metal'>) =>
  gear.metal ?? KIND_METAL[gear.kind];

/** On a picture, an ink lamp needs a light ring to be seen. */
const lampEdge = (p: Paint, gear: Gear) =>
  p.look === 'ink' && gear.art && gear.kind !== 'amp' && gear.kind !== 'room'
    ? p.metal
    : p.edge;

/** What a mark sits on. TONE3000's keeps its own colours, so it needs light. */
function plate(p: Paint, maker?: Maker) {
  if (p.look === 'ink' || p.look === 'plain') return p.body;
  return maker === 'tone3000' ? '#ece5d6' : '#2c2925';
}

/** The maker's mark, as today's blocks carry it. */
function Mark({
  p,
  maker,
  x,
  y,
  size,
}: {
  p: Paint;
  maker?: Maker;
  /** The middle of the mark. */
  x: number;
  y: number;
  size: number;
}) {
  if (!maker) return null;
  const ink = p.look === 'ink' || p.look === 'plain' ? p.mark : '#e9dfcb';
  if (maker === 'tone3000')
    return (
      <image
        href={
          p.fullLogo ? '/brand/credits/tone3000.svg' : '/brand/credits/t3k.svg'
        }
        x={x - size}
        y={y - size / 2}
        width={size * 2}
        height={size}
      />
    );
  if (maker === 'lv2')
    return (
      <text
        x={x}
        y={y}
        dominantBaseline="central"
        textAnchor="middle"
        fontSize={size * 0.8}
        fontWeight={700}
        fontFamily="var(--font-mono, monospace)"
        fill={ink}
      >
        LV2
      </text>
    );
  return (
    <g
      transform={`translate(${x} ${y})`}
      fill="none"
      stroke="var(--brand)"
      strokeWidth={Math.max(2, size * 0.15)}
    >
      <circle r={size * 0.45} />
      <path
        d={`M${-size * 0.5} ${size * 0.57}L${size * 0.5} ${-size * 0.57}`}
      />
    </g>
  );
}

/**
 * Oxidal's or LV2's logo cut straight into the gear, without a plate: a dark
 * groove with light on its lower edge, so it reads on rust and on bare metal.
 */
function Engraving({
  p,
  maker,
  x,
  y,
  size,
}: {
  p: Paint;
  maker: Maker;
  /** The middle of the logo. */
  x: number;
  y: number;
  size: number;
}) {
  const cut = (colour: string, down = 0) =>
    maker === 'lv2' ? (
      <text
        x={x}
        y={y + down}
        dominantBaseline="central"
        textAnchor="middle"
        fontSize={size * 0.72}
        fontWeight={700}
        fontFamily="var(--font-mono, monospace)"
        fill={colour}
      >
        LV2
      </text>
    ) : (
      <g
        transform={`translate(${x} ${y + down})`}
        fill="none"
        stroke={colour}
        strokeWidth={size * 0.15}
      >
        <circle r={size * 0.38} />
        <path
          d={`M${-size * 0.42} ${size * 0.48}L${size * 0.42} ${-size * 0.48}`}
        />
      </g>
    );
  if (p.look === 'ink') return cut(p.mark);
  return (
    <>
      {cut('rgb(255 255 255 / 0.45)', 1)}
      {cut('#1b1815')}
    </>
  );
}

/** Knobs in a row, each turned to its value. */
function Knobs({
  p,
  values,
  x,
  y,
  w,
  r,
}: {
  p: Paint;
  values: number[];
  x: number;
  y: number;
  w: number;
  r: number;
}) {
  const step = w / values.length;
  return values.map((value, i) => (
    <g
      key={i}
      transform={`translate(${x + step * (i + 0.5)} ${y}) rotate(${-135 + value * 270})`}
    >
      <circle
        r={r}
        fill={p.look === 'real' ? '#171512' : p.metal}
        stroke={p.look === 'real' ? '#8d867a' : p.edge}
        strokeWidth={p.line}
      />
      <path
        d={`M0 ${-r * 0.25}V${-r * 0.9}`}
        stroke={p.look === 'real' ? '#f0e9da' : p.mark}
        strokeWidth={1.8}
        strokeLinecap="round"
      />
    </g>
  ));
}

/** The mark on a small plate, where a picture or speakers fill the front. */
function Nameplate({
  p,
  maker,
  x,
  y,
  w = 34,
}: {
  p: Paint;
  maker?: Maker;
  x: number;
  y: number;
  w?: number;
}) {
  if (!maker) return null;
  const h = w * 0.4;
  return (
    <>
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx={2}
        fill={plate(p, maker)}
        stroke={p.edge}
        strokeWidth={0.8}
      />
      <Mark p={p} maker={maker} x={x + w / 2} y={y + h / 2} size={w * 0.3} />
    </>
  );
}

/** The picture, or the maker's mark when there is none. */
function Front({
  p,
  art,
  maker,
  x,
  y,
  w,
  h,
  r = 3,
  speakers = 0,
  clip,
  named = true,
}: {
  p: Paint;
  art?: string;
  maker?: Maker;
  x: number;
  y: number;
  w: number;
  h: number;
  r?: number;
  speakers?: 0 | 1 | 4;
  clip: string;
  /** Carries the maker's mark. A full rig's cab leaves that to its head. */
  named?: boolean;
}) {
  const box = { x, y, width: w, height: h, rx: r };
  const across = speakers === 4 ? 2 : 1;
  const size = Math.min(w, h) / across;
  return (
    <>
      <clipPath id={p.id + clip}>
        <rect {...box} />
      </clipPath>
      {/* The picture fades into the gear instead of ending at an edge. */}
      <mask id={p.id + clip + 'fade'}>
        <rect
          x={x + 5}
          y={y + 5}
          width={w - 10}
          height={h - 10}
          rx={6}
          fill="#fff"
          filter={`url(#${p.id}soft)`}
        />
      </mask>
      <rect {...box} fill={art || speakers > 0 ? p.cloth : plate(p, maker)} />
      <g clipPath={`url(#${p.id + clip})`}>
        {art ? (
          <image
            href={art}
            x={x}
            y={y}
            width={w}
            height={h}
            preserveAspectRatio="xMidYMid slice"
            mask={p.look === 'real' ? undefined : `url(#${p.id + clip}fade)`}
            filter={p.look === 'real' ? undefined : `url(#${p.id}print)`}
          />
        ) : (
          <>
            {speakers > 0 &&
              Array.from({ length: across * across }, (_, i) => (
                <g
                  key={i}
                  transform={`translate(${x + w / 2 + ((i % across) - (across - 1) / 2) * size} ${
                    y +
                    h / 2 +
                    (Math.floor(i / across) - (across - 1) / 2) * size
                  })`}
                  fill="none"
                  stroke={p.look === 'ink' ? p.mark : '#00000066'}
                  strokeWidth={p.look === 'ink' ? 1.5 : 3}
                >
                  <circle r={size * 0.42} />
                  <circle r={size * 0.16} />
                </g>
              ))}
            {!speakers && (
              <Mark
                p={p}
                maker={maker}
                x={x + w / 2}
                y={y + h / 2}
                size={Math.min(h * 0.62, w * 0.42)}
              />
            )}
          </>
        )}
        {/* Grille cloth over the picture, so it sits in the gear, not on it. */}
        {p.look === 'real' && speakers > 0 && !art && (
          <rect {...box} fill={`url(#${p.id}weave)`} />
        )}
        {p.look === 'real' && speakers > 0 && (
          <rect {...box} fill={`url(#${p.id}shade)`} />
        )}
      </g>
      {named && (art || speakers > 0) && (
        <Nameplate p={p} maker={maker} x={x + w - 38} y={y + h - 17} />
      )}
      <rect
        {...box}
        fill="none"
        stroke={p.look !== 'real' ? p.edge : speakers > 0 ? '#b99c61' : 'none'}
        strokeWidth={p.look === 'real' ? 1.5 : p.line}
      />
    </>
  );
}

/** The finish on one shape: rust, brushed metal, or the artwork's colours. */
function Finish({ p, shape }: { p: Paint; shape: ReactNode }) {
  const clip = useId().replace(/[^a-z0-9]/gi, '');
  if (p.look === 'oxide') return <g filter={`url(#${p.id}rust)`}>{shape}</g>;
  if (p.look === 'plain') return <g fill={`url(#${p.id}brushed)`}>{shape}</g>;
  if (p.look !== 'real') return null;
  return (
    <>
      {p.wear && (
        <>
          <clipPath id={clip}>{shape}</clipPath>
          <g clipPath={`url(#${clip})`}>
            <image
              href={p.wear}
              x={-20}
              y={-20}
              width={250}
              height={230}
              preserveAspectRatio="xMidYMid slice"
              filter={`url(#${p.id}wear)`}
            />
          </g>
        </>
      )}
      <g fill={`url(#${p.id}shade)`}>{shape}</g>
    </>
  );
}

function Head({
  p,
  gear,
  w,
  h,
}: {
  p: Paint;
  gear: Gear;
  w: number;
  h: number;
}) {
  const top = 12;
  const panel = headPanel(h);
  const shell = (
    <rect x={1} y={top} width={w - 2} height={h - top - 5} rx={7} />
  );
  return (
    <>
      <path
        d={`M${w * 0.36} ${top + 2}C${w * 0.38} 0 ${w * 0.62} 0 ${w * 0.64} ${top + 2}`}
        fill="none"
        stroke={p.edge}
        strokeWidth={p.look === 'ink' ? 2.5 : 5}
        strokeLinecap="round"
      />
      {[0.1, 0.84].map((at) => (
        <rect
          key={at}
          x={w * at}
          y={h - 7}
          width={w * 0.06}
          height={6}
          rx={2}
          fill={p.edge}
        />
      ))}
      <g fill={p.body} stroke={p.edge} strokeWidth={p.line}>
        {shell}
      </g>
      <Finish p={p} shape={shell} />
      {gear.art ? (
        <>
          <Cover
            p={p}
            art={gear.art}
            shape={shell}
            shade="none"
            y={top}
            w={w}
            h={h - top - 5}
          />
          <Nameplate
            p={p}
            maker={gear.maker}
            x={w - 44}
            y={h - panel - 28}
            w={32}
          />
        </>
      ) : null}
      {/* Without a picture, the mark and the knobs share one flat plate. */}
      <rect
        x={9}
        y={gear.art ? h - panel - 11 : top + 7}
        width={w - 18}
        height={gear.art ? panel : h - top - 18}
        rx={3}
        fill={p.metal}
        stroke={p.look === 'real' ? 'none' : p.edge}
        strokeWidth={p.line}
      />
      {!gear.art && (
        <Mark
          p={p}
          maker={gear.maker}
          x={w / 2}
          y={(top + h - panel - 4) / 2}
          size={Math.min(15, (h - top - panel - 21) * 0.5)}
        />
      )}
      <circle
        cx={w - 19}
        cy={h - 11 - panel / 2}
        r={4}
        fill={gear.on === false ? 'transparent' : 'var(--brand)'}
        stroke={lampEdge(p, gear)}
        strokeWidth={lampEdge(p, gear) === p.edge ? 1 : 2}
      />
    </>
  );
}

function Cabinet({
  p,
  gear,
  w,
  h,
  art,
}: {
  p: Paint;
  gear: Gear;
  w: number;
  h: number;
  art?: string;
}) {
  const shell = <rect x={1} y={1} width={w - 2} height={h - 6} rx={6} />;
  return (
    <>
      <g fill={p.body} stroke={p.edge} strokeWidth={p.line}>
        {shell}
      </g>
      <Finish p={p} shape={shell} />
      {art ? (
        <>
          <Cover p={p} art={art} shape={shell} shade="none" w={w} h={h} />
          {/* The grille's trim, so it still reads as a cabinet. */}
          <rect
            x={7}
            y={7}
            width={w - 14}
            height={h - 18}
            rx={3}
            fill="none"
            stroke={p.look === 'ink' ? p.metal : '#d2b67a'}
            strokeWidth={1.5}
          />
          {gear.kind === 'cab' && (
            <Nameplate p={p} maker={gear.maker} x={w - 46} y={h - 29} w={34} />
          )}
        </>
      ) : (
        <Front
          p={p}
          maker={gear.maker}
          x={10}
          y={10}
          w={w - 20}
          h={h - 24}
          speakers={4}
          clip="cab"
          named={gear.kind === 'cab'}
        />
      )}
      {/* Ink needs its black corners. Elsewhere they look like gaps. */}
      {p.look === 'ink' &&
        !art &&
        [
          [1, 1, 0],
          [w - 1, 1, 90],
          [w - 1, h - 5, 180],
          [1, h - 5, 270],
        ].map(([x, y, turn]) => (
          <path
            key={turn}
            d="M0 14V5Q0 0 5 0H14Q8 7 0 14Z"
            transform={`translate(${x} ${y}) rotate(${turn})`}
            fill={p.edge}
            stroke={p.edge}
            strokeWidth={0.8}
          />
        ))}
    </>
  );
}

/** Where a cover is shaded, as [offset, darkness], so controls stay clear. */
const SHADE = {
  ends: [
    [0, 0.55],
    [0.3, 0],
    [0.66, 0],
    [1, 0.6],
  ],
  right: [
    [0.3, 0],
    [0.55, 0.6],
    [1, 0.7],
  ],
  foot: [
    [0.7, 0],
    [0.78, 0.6],
    [1, 0.75],
  ],
  none: [],
} as const;

/** A picture over the whole piece of gear. */
function Cover({
  p,
  art,
  shape,
  shade,
  y = 0,
  w,
  h,
}: {
  p: Paint;
  art: string;
  shape: ReactNode;
  shade: keyof typeof SHADE;
  /** Where the picture starts, below a handle. */
  y?: number;
  w: number;
  h: number;
}) {
  return (
    <>
      <clipPath id={p.id + 'cover'}>{shape}</clipPath>
      <linearGradient
        id={p.id + 'scrim'}
        x2={shade === 'right' ? 1 : 0}
        y2={shade === 'right' ? 0 : 1}
      >
        {SHADE[shade].map(([at, dark]) => (
          <stop key={at} offset={at} stopColor="#000" stopOpacity={dark} />
        ))}
      </linearGradient>
      <g clipPath={`url(#${p.id}cover)`}>
        <image
          href={art}
          y={y}
          width={w}
          height={h}
          preserveAspectRatio="xMidYMid slice"
          filter={p.look === 'ink' ? `url(#${p.id}print)` : undefined}
        />
        {p.look !== 'ink' && shade !== 'none' && (
          <rect width={w} height={h} fill={`url(#${p.id}scrim)`} />
        )}
      </g>
      <g fill="none" stroke={p.edge} strokeWidth={p.line}>
        {shape}
      </g>
    </>
  );
}

function Stomp({
  p,
  gear,
  w,
  h,
}: {
  p: Paint;
  gear: Gear;
  w: number;
  h: number;
}) {
  const shell = (
    <path
      d={`M10 1H${w - 10}Q${w - 2} 1 ${w - 2} 9L${w - 1} ${h - 12}Q${w - 1} ${h - 2} ${w - 11} ${h - 2}H11Q1 ${h - 2} 1 ${h - 12}L2 9Q2 1 10 1Z`}
    />
  );
  const coat =
    gear.maker === 'oxidal' && p.look === 'real' ? '#a8492a' : p.body;
  const rows = knobRows(gear);
  return (
    <>
      <g fill={coat} stroke={p.edge} strokeWidth={p.line}>
        {shell}
      </g>
      <Finish p={p} shape={shell} />
      {gear.art ? (
        <Cover p={p} art={gear.art} shape={shell} shade="ends" w={w} h={h} />
      ) : gear.maker && gear.maker !== 'tone3000' ? (
        <Engraving
          p={p}
          maker={gear.maker}
          x={w / 2}
          y={rows > 1 ? 74 : 65}
          size={42}
        />
      ) : (
        <Front
          p={p}
          art={gear.art}
          maker={gear.maker}
          x={11}
          y={rows > 1 ? 54 : 35}
          w={w - 22}
          h={rows > 1 ? 42 : 60}
          clip="pedal"
          named={false}
        />
      )}
      {gear.art && (
        <Nameplate p={p} maker={gear.maker} x={7} y={h - 29} w={25} />
      )}
      <circle
        cx={w / 2}
        cy={h - 24}
        r={11}
        fill={p.metal}
        stroke={p.edge}
        strokeWidth={p.line}
      />
      <circle
        cx={w / 2}
        cy={h - 24}
        r={6.5}
        fill="none"
        stroke={p.edge}
        strokeWidth={1}
      />
      <circle
        cx={w - 17}
        cy={h - 24}
        r={4}
        fill={gear.on === false ? 'transparent' : 'var(--brand)'}
        stroke={lampEdge(p, gear)}
        strokeWidth={lampEdge(p, gear) === p.edge ? 1 : 2}
      />
    </>
  );
}

/** The tread of a wah or volume pedal. It tilts with the first value. */
function Tread({
  p,
  gear,
  w,
  h,
}: {
  p: Paint;
  gear: Gear;
  w: number;
  h: number;
}) {
  const at = gear.knobs?.[0] ?? 0.5;
  const lean = (at - 0.5) * 10;
  const tread = (
    <path
      d={`M${14 + lean / 2} ${10 - lean}H${w - 14 - lean / 2}L${w - 9 + lean / 2} ${h - 14 - lean}H${9 - lean / 2}Z`}
    />
  );
  return (
    <>
      <g
        fill={p.look === 'ink' ? p.body : '#1d1b18'}
        stroke={p.edge}
        strokeWidth={p.line}
        strokeLinejoin="round"
      >
        {tread}
      </g>
      {Array.from({ length: 8 }, (_, i) => (
        <path
          key={i}
          d={`M18 ${26 + i * 13 - lean}H${w - 18}`}
          stroke={p.look === 'ink' ? p.mark : '#57514a'}
          strokeWidth={p.look === 'ink' ? 1.5 : 4}
          strokeLinecap="round"
        />
      ))}
      <circle
        cx={w / 2}
        cy={h / 2 - lean}
        r={11}
        fill={gear.on === false ? p.metal : 'var(--brand)'}
        stroke={p.edge}
        strokeWidth={p.line}
      />
    </>
  );
}

function TreadleBase({ p, w, h }: { p: Paint; w: number; h: number }) {
  const base = <rect x={4} y={6} width={w - 8} height={h - 10} rx={9} />;
  return (
    <>
      <g fill={p.metal} stroke={p.edge} strokeWidth={p.line}>
        {base}
      </g>
      <Finish p={p} shape={base} />
    </>
  );
}

/** Studio gear: a rack unit with ears, a window and a row of knobs. */
function Rack({
  p,
  gear,
  w,
  h,
}: {
  p: Paint;
  gear: Gear;
  w: number;
  h: number;
}) {
  const shell = <rect x={1} y={4} width={w - 2} height={h - 12} rx={3} />;
  return (
    <>
      <g fill={p.body} stroke={p.edge} strokeWidth={p.line}>
        {shell}
      </g>
      <Finish p={p} shape={shell} />
      {gear.art && (
        <Cover p={p} art={gear.art} shape={shell} shade="right" w={w} h={h} />
      )}
      {[16, w - 16].map((x) => (
        <g key={x} stroke={p.edge} strokeWidth={p.line}>
          <path d={`M${x === 16 ? 24 : w - 24} 4V${h - 8}`} />
          {[16, h - 20].map((y) => (
            <rect
              key={y}
              x={x - 9}
              y={y - 3}
              width={11}
              height={6}
              rx={3}
              fill={p.look === 'ink' ? p.edge : '#171512'}
              stroke="none"
            />
          ))}
        </g>
      ))}
      {!gear.art && gear.maker && gear.maker !== 'tone3000' && (
        <Engraving p={p} maker={gear.maker} x={58} y={h / 2 - 2} size={22} />
      )}
      {!gear.art && gear.maker === 'tone3000' && (
        <Front
          p={p}
          art={gear.art}
          maker={gear.maker}
          x={31}
          y={12}
          w={54}
          h={h - 28}
          clip="rack"
          named={false}
        />
      )}
      {gear.art && (
        <Nameplate p={p} maker={gear.maker} x={w - 53} y={h - 25} w={25} />
      )}
      <circle
        cx={w - 33}
        cy={h / 2 - 2}
        r={4}
        fill={gear.on === false ? 'transparent' : 'var(--brand)'}
        stroke={lampEdge(p, gear)}
        strokeWidth={lampEdge(p, gear) === p.edge ? 1 : 2}
      />
    </>
  );
}

/** A room: you look in through its open door. */
function Room({
  p,
  gear,
  w,
  h,
}: {
  p: Paint;
  gear: Gear;
  w: number;
  h: number;
}) {
  const shell = <rect x={1} y={1} width={w - 2} height={h - 6} rx={5} />;
  const line = p.look === 'ink' ? p.mark : '#8b857b';
  // A picture fills the whole room. A drawn room keeps its frame.
  const edge = gear.art ? 1 : 14;
  const [x, y, wide, tall] = [edge, edge, w - edge * 2, h - edge - 5];
  return (
    <>
      <g fill={p.body} stroke={p.edge} strokeWidth={p.line}>
        {shell}
      </g>
      <Finish p={p} shape={shell} />
      {gear.art ? (
        <Cover p={p} art={gear.art} shape={shell} shade="none" w={w} h={h} />
      ) : (
        <>
          <rect
            x={x}
            y={y}
            width={wide}
            height={tall}
            rx={2}
            fill={p.cloth}
            stroke={p.edge}
            strokeWidth={p.line}
          />
          {/* Back wall, its corners, and sound spreading across the floor. */}
          <g fill="none" stroke={line} strokeWidth={p.line}>
            <rect x={x + 32} y={y + 28} width={wide - 64} height={tall - 66} />
            <path
              d={`M${x} ${y}L${x + 32} ${y + 28}M${x + wide} ${y}L${x + wide - 32} ${y + 28}M${x} ${y + tall}L${x + 32} ${y + tall - 38}M${x + wide} ${y + tall}L${x + wide - 32} ${y + tall - 38}`}
            />
            {[10, 20, 30].map((r) => (
              <ellipse
                key={r}
                cx={x + wide / 2 - 8}
                cy={y + tall - 19}
                rx={r}
                ry={r * 0.36}
                stroke={r === 10 ? 'var(--brand)' : line}
                strokeOpacity={1.2 - r / 40}
              />
            ))}
          </g>
        </>
      )}
      <path
        d={`M${x + wide - 2} ${y + 3}L${x + wide - 24} ${y + 11}V${y + tall - 4}L${x + wide - 2} ${y + tall - 2}Z`}
        fill={p.metal}
        stroke={p.edge}
        strokeWidth={p.line}
        strokeLinejoin="round"
      />
      <Nameplate p={p} maker={gear.maker} x={x + 4} y={y + tall - 18} />
      <circle
        cx={x + wide - 18}
        cy={y + tall / 2 + 6}
        r={3}
        fill={gear.on === false ? 'transparent' : 'var(--brand)'}
        stroke={lampEdge(p, gear)}
        strokeWidth={lampEdge(p, gear) === p.edge ? 1 : 2}
      />
    </>
  );
}

/** An experiment: a specimen under a glass dome. */
function Specimen({
  p,
  gear,
  w,
  h,
}: {
  p: Paint;
  gear: Gear;
  w: number;
  h: number;
}) {
  const base = <rect x={1} y={h - 42} width={w - 2} height={36} rx={6} />;
  const dome = `M3 ${h - 42}V58C3 -8 ${w - 3} -8 ${w - 3} 58V${h - 42}Z`;
  const line = p.look === 'ink' ? p.mark : '#e9dfcb';
  const middle = h / 2 - 16;
  return (
    <>
      <clipPath id={p.id + 'dome'}>
        <path d={dome} />
      </clipPath>
      <path d={dome} fill={p.cloth} />
      <g clipPath={`url(#${p.id}dome)`}>
        {!gear.art && (
          <g
            transform={`translate(${w / 2} ${middle})`}
            fill="none"
            stroke={line}
            strokeWidth={2}
          >
            {[0, 60, 120].map((turn) => (
              <ellipse
                key={turn}
                rx={36}
                ry={13}
                transform={`rotate(${turn})`}
              />
            ))}
            <circle r={6} fill="var(--brand)" stroke="none" />
          </g>
        )}
        {/* Light on the glass. */}
        <path
          d={`M14 ${h - 56}V62C14 38 25 22 40 15`}
          fill="none"
          stroke={p.look === 'ink' ? p.mark : '#fff'}
          strokeOpacity={p.look === 'ink' ? 1 : 0.4}
          strokeWidth={p.look === 'ink' ? 1.5 : 4}
          strokeLinecap="round"
        />
      </g>
      <path d={dome} fill="none" stroke={p.edge} strokeWidth={p.line} />
      <g fill={p.body} stroke={p.edge} strokeWidth={p.line}>
        {base}
      </g>
      {gear.art ? (
        <Cover
          p={p}
          art={gear.art}
          shape={
            <>
              <path d={dome} />
              {base}
            </>
          }
          shade="foot"
          w={w}
          h={h}
        />
      ) : (
        <Finish p={p} shape={base} />
      )}
      {gear.art && (
        <Nameplate p={p} maker={gear.maker} x={w / 2 - 14} y={h - 58} w={28} />
      )}
      <circle
        cx={w - 16}
        cy={h - 24}
        r={4}
        fill={gear.on === false ? 'transparent' : 'var(--brand)'}
        stroke={lampEdge(p, gear)}
        strokeWidth={lampEdge(p, gear) === p.edge ? 1 : 2}
      />
    </>
  );
}

const headPanel = (h: number) => Math.max(18, h * 0.22);
const RIG_HEAD = 70;
const knobsOf = (gear: Gear) =>
  gear.knobs ??
  (gear.kind === 'amp' || gear.kind === 'rig'
    ? [0.5, 0.6, 0.4, 0.5, 0.7]
    : [0.4, 0.6, 0.5]);
const knobRows = (gear: Gear) => (knobsOf(gear).length > 3 ? 2 : 1);

/** Everything that moves when a value changes, and nothing else. */
function Controls({ p, gear }: { p: Paint; gear: Gear }) {
  const { w, h } = SIZE[gear.kind];
  const knobs = knobsOf(gear);
  if (gear.kind === 'cab' || gear.kind === 'room') return null;
  if (gear.kind === 'rack')
    return (
      <Knobs p={p} values={knobs} x={91} y={h / 2 - 2} w={w - 136} r={9} />
    );
  if (gear.kind === 'experiment')
    return <Knobs p={p} values={knobs} x={8} y={h - 24} w={w - 36} r={8.5} />;
  if (gear.kind === 'treadle') return <Tread p={p} gear={gear} w={w} h={h} />;
  if (gear.kind === 'pedal') {
    const rows = knobRows(gear);
    const half = Math.ceil(knobs.length / rows);
    return Array.from({ length: rows }, (_, row) => (
      <Knobs
        key={row}
        p={p}
        values={knobs.slice(row * half, (row + 1) * half)}
        x={8}
        y={18 + row * 22}
        w={w - 16}
        r={rows > 1 ? 8 : 9.5}
      />
    ));
  }
  const height = gear.kind === 'rig' ? RIG_HEAD : h;
  const panel = headPanel(height);
  return (
    <Knobs
      p={p}
      values={knobs}
      x={12}
      y={height - 11 - panel / 2}
      w={w - 40}
      r={panel * 0.34}
    />
  );
}

const paint = (look: GearLook, id: string, metal: Metal): Paint => ({
  look,
  id,
  line: look === 'ink' ? 2 : 1.25,
  ...MATERIAL[look],
  ...(look === 'oxide'
    ? { body: METALS[metal].body, metal: METALS[metal].metal }
    : {}),
});

// Off: faded, but solid, so the cable never shows through it.
const OFF = 'grayscale(1) contrast(0.4) brightness(1.45)';

/**
 * One piece of gear, drawn as the object it is. Its knobs sit on a layer of
 * their own, so turning one never draws the body, rust or picture again.
 */
export function GearShape({
  gear,
  look,
  selected = false,
  fullLogo = false,
}: {
  gear: Gear;
  look: GearLook;
  selected?: boolean;
  fullLogo?: boolean;
}) {
  const id = useId().replace(/[^a-z0-9]/gi, '');
  const { w, h } = SIZE[gear.kind];
  // Rust moves in steps, so a turning gain knob draws it a few times at most.
  const drive = Math.round((gear.drive ?? 0.3) * 10) / 10;
  return (
    <span
      aria-hidden="true"
      data-slot="gear-shape"
      data-selected={selected || undefined}
      className="relative block"
      style={{
        width: `calc(${w + 12}px * var(--rf-gear-scale, 1))`,
        aspectRatio: `${w + 12} / ${h + 10}`,
      }}
    >
      <Body
        id={id}
        look={look}
        fullLogo={fullLogo}
        kind={gear.kind}
        name={gear.name}
        art={gear.art}
        on={gear.on}
        maker={gear.maker}
        metal={metalOf(gear)}
        drive={drive}
        count={knobsOf(gear).length}
      />
      <svg
        viewBox={`-6 -4 ${w + 12} ${h + 10}`}
        className="absolute inset-0 size-full"
        style={gear.on === false ? { filter: OFF } : undefined}
      >
        <Controls p={paint(look, id, metalOf(gear))} gear={gear} />
      </svg>
    </span>
  );
}

const Body = memo(function Body({
  id,
  look,
  fullLogo,
  drive,
  count,
  ...rest
}: {
  id: string;
  look: GearLook;
  fullLogo: boolean;
  drive: number;
  /** How many knobs to leave room for. */
  count: number;
} & Pick<Gear, 'kind' | 'name' | 'art' | 'on' | 'maker' | 'metal'>) {
  const gear: Gear = { ...rest, knobs: Array.from({ length: count }, () => 0) };
  const { w, h } = SIZE[gear.kind];
  const metal = METALS[metalOf(gear)];
  const p: Paint = {
    ...paint(look, id, metalOf(gear)),
    // Only a full rig's head is not covered by the picture itself.
    wear: gear.kind === 'rig' ? gear.art : undefined,
    fullLogo,
  };
  const size = { p, gear, w, h };
  return (
    <svg
      viewBox={`-6 -4 ${w + 12} ${h + 10}`}
      className="size-full"
      aria-hidden="true"
      style={{
        overflow: 'visible',
        // The outline follows the gear, not a box around it.
        filter: [
          ...(gear.on === false ? [OFF] : []),
          look === 'ink'
            ? 'drop-shadow(0 5px 0 var(--foreground))'
            : 'drop-shadow(0 5px 5px rgb(0 0 0 / 0.32))',
          'var(--gear-selected,)',
        ].join(' '),
      }}
    >
      <defs>
        <linearGradient id={id + 'shade'} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.22" />
          <stop offset="0.25" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity="0.38" />
        </linearGradient>
        <pattern
          id={id + 'weave'}
          width="4"
          height="4"
          patternUnits="userSpaceOnUse"
        >
          <path
            d="M0 4L4 0M0 0L4 4"
            stroke="#000"
            strokeOpacity="0.3"
            strokeWidth="0.8"
          />
        </pattern>
        <filter id={id + 'soft'} x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="5" />
        </filter>
        {/* The picture's own colours, without its shapes, worn as the covering. */}
        <filter id={id + 'wear'} colorInterpolationFilters="sRGB">
          <feGaussianBlur stdDeviation="22" />
          <feComponentTransfer>
            <feFuncR type="linear" slope="0.72" />
            <feFuncG type="linear" slope="0.72" />
            <feFuncB type="linear" slope="0.72" />
          </feComponentTransfer>
        </filter>
        <pattern
          id={id + 'brushed'}
          width="60"
          height="5"
          patternUnits="userSpaceOnUse"
        >
          <path
            d="M0 .5H38M22 2H60M6 3.5H52"
            stroke="#fff"
            strokeOpacity="0.22"
            strokeWidth="0.7"
          />
        </pattern>
        {/* A picture printed on the gear: one ink, or etched into the metal. */}
        <filter id={id + 'print'} colorInterpolationFilters="sRGB">
          <feColorMatrix
            type="saturate"
            values={look === 'ink' ? '0' : '0.7'}
          />
          <feComponentTransfer>
            <feFuncR
              type="table"
              tableValues={look === 'ink' ? '0.1 0.96' : '0.07 0.92'}
            />
            <feFuncG
              type="table"
              tableValues={look === 'ink' ? '0.1 0.95' : '0.07 0.88'}
            />
            <feFuncB
              type="table"
              tableValues={look === 'ink' ? '0.09 0.92' : '0.06 0.8'}
            />
          </feComponentTransfer>
        </filter>
        {look === 'oxide' && (
          <filter
            id={id + 'rust'}
            x="0"
            y="0"
            width="100%"
            height="100%"
            colorInterpolationFilters="sRGB"
          >
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.035 0.05"
              numOctaves="5"
              seed={gear.name.length}
              result="noise"
            />
            {/* More drive lets more of the noise through as rust. */}
            <feColorMatrix
              in="noise"
              type="matrix"
              values={`0 0 0 0 ${metal.rust.join('  0 0 0 0 ')}  7 0 0 0 ${-4.9 + drive * 3.4}`}
              result="rust"
            />
            <feColorMatrix
              in="noise"
              type="matrix"
              values={`0 0 0 0 ${metal.dark.join('  0 0 0 0 ')}  0 9 0 0 ${-6.4 + drive * 3}`}
              result="dark"
            />
            <feMerge result="both">
              <feMergeNode in="rust" />
              <feMergeNode in="dark" />
            </feMerge>
            <feComposite in="both" in2="SourceAlpha" operator="in" />
          </filter>
        )}
      </defs>
      {/* The signal plugs in on both sides. */}
      {[-5, w - 1].map((x) => (
        <rect
          key={x}
          x={x}
          y={h / 2 - 6}
          width={6}
          height={12}
          rx={1.5}
          fill={look === 'ink' ? p.edge : p.metal}
          stroke={p.edge}
          strokeWidth={0.8}
        />
      ))}
      {gear.kind === 'amp' && <Head {...size} />}
      {gear.kind === 'cab' && <Cabinet {...size} art={gear.art} />}
      {gear.kind === 'rig' && (
        <>
          <g transform="translate(0 66)">
            <Cabinet {...size} h={h - 66} art={gear.art} />
          </g>
          <Head {...size} gear={{ ...gear, art: undefined }} h={RIG_HEAD} />
        </>
      )}
      {gear.kind === 'pedal' && <Stomp {...size} />}
      {gear.kind === 'rack' && <Rack {...size} />}
      {gear.kind === 'room' && <Room {...size} />}
      {gear.kind === 'experiment' && <Specimen {...size} />}
      {gear.kind === 'treadle' && <TreadleBase p={p} w={w} h={h} />}
    </svg>
  );
});
