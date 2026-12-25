// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
import type { ReactNode } from 'react';

import { cn } from '../lib/cn';
import type { SetupStepId } from './setup-steps';

export type SetupScene = SetupStepId | 'welcome' | 'end';

/** A solid object with the hard shadow used across the setup drawings. */
function Body({
  x,
  y,
  w,
  h,
  r = 8,
  brand = false,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  r?: number;
  brand?: boolean;
}) {
  return (
    <>
      <rect x={x} y={y + 5} width={w} height={h} rx={r} fill="currentColor" />
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx={r}
        className={brand ? 'fill-brand' : 'fill-background'}
      />
    </>
  );
}

function Knob({
  x,
  y,
  r = 7,
  turn = 0,
}: Record<'x' | 'y', number> & { r?: number; turn?: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${turn})`}>
      <circle r={r} />
      <path d={`M0 0V${-r}`} />
    </g>
  );
}

function Light({ x, y, on }: { x: number; y: number; on: boolean }) {
  return (
    <circle cx={x} cy={y} r="4" className={on ? 'fill-brand' : 'fill-none'} />
  );
}

const WAVES = [
  'M17 47H27L32 37L40 54L45 47H55',
  'M16 46Q21 32 26 46T36 46T46 46T56 46',
  'M18 50V40H28V50H38V40H48V50H56',
];

function Pedal({
  x,
  y,
  index,
  brand = false,
  on = false,
}: {
  x: number;
  y: number;
  index: number;
  brand?: boolean;
  on?: boolean;
}) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <Body x={0} y={0} w={72} h={99} brand={brand} />
      <g stroke="currentColor" className={brand ? 'text-brand-foreground' : ''}>
        {[16, 36, 56].map((cx, j) => (
          <Knob key={cx} x={cx} y={18} r={6} turn={(j - index) * 40} />
        ))}
        <path d={WAVES[index]} strokeLinejoin="round" />
        <circle cx="36" cy="78" r="9" />
        <circle cx="36" cy="78" r="5" />
        <circle
          cx="57"
          cy="78"
          r="3"
          className={
            brand ? 'fill-brand-foreground' : on ? 'fill-brand' : 'fill-none'
          }
        />
      </g>
    </g>
  );
}

function board(on: boolean): ReactNode {
  return (
    <>
      <path d="M-300 104H24 M96 104C116 104 104 122 124 122 M196 122C216 122 204 100 224 100 M296 100H620" />
      <Pedal x={24} y={52} index={0} on={on} />
      <Pedal x={124} y={62} index={1} brand on={on} />
      <Pedal x={224} y={48} index={2} on={on} />
    </>
  );
}

const SCENES: Record<SetupScene, (done: boolean) => ReactNode> = {
  welcome: () => board(false),
  end: () => board(true),
  wifi: (done) => (
    <>
      <path d="M-300 158H52 M188 158C214 158 208 172 236 172H620" />
      <Body x={52} y={122} w={136} h={52} />
      <Light x={72} y={148} on={done} />
      <path d="M92 142H166 M92 154H140" />
      <g className="text-brand" stroke="currentColor" strokeWidth="5">
        <path d="M104 98A24 24 0 0 1 136 98" />
        <path d="M88 80A48 48 0 0 1 152 80" />
        <path d="M72 62A72 72 0 0 1 168 62" />
      </g>
      <circle cx="120" cy="110" r="4" className="fill-brand" stroke="none" />
      <Body x={222} y={58} w={60} h={110} r={12} />
      <path d="M244 68H260" />
      <path
        d={
          done
            ? 'M240 114L249 123L265 104'
            : 'M240 104H264 M240 116H264 M240 128H254'
        }
        strokeWidth={done ? 4 : undefined}
        strokeLinejoin="round"
      />
    </>
  ),
  effects: (done) => (
    <>
      <path d="M-300 122H24 M96 122H124 M196 122H224 M296 122H620" />
      <Pedal x={24} y={52} index={0} on={done} />
      <Pedal x={124} y={52} index={1} brand on />
      {done ? (
        <Pedal x={224} y={52} index={2} on />
      ) : (
        <>
          <rect
            x="224"
            y="52"
            width="72"
            height="99"
            rx="8"
            strokeDasharray="6 6"
          />
          <path
            d="M260 84V118 M247 106L260 119L273 106"
            strokeWidth="3"
            strokeLinejoin="round"
          />
        </>
      )}
    </>
  ),
  audio: (done) => (
    <>
      <path d="M-300 128H28 M172 128C198 128 188 168 214 168S228 150 228 138" />
      <Body x={28} y={88} w={144} h={72} brand />
      <g className="text-brand-foreground" stroke="currentColor">
        <circle cx="56" cy="124" r="13" />
        <circle cx="56" cy="124" r="5" />
        <circle cx="94" cy="124" r="13" />
        <circle cx="94" cy="124" r="5" />
        <Knob x={138} y={124} r={18} turn={35} />
      </g>
      <path d="M216 108V94A40 40 0 0 1 296 94V108" strokeWidth="6" />
      <Body x={206} y={98} w={22} h={42} r={9} />
      <Body x={284} y={98} w={22} h={42} r={9} />
      {done && (
        <g className="text-brand" stroke="currentColor" strokeWidth="4">
          <path d="M243 110V128 M256 102V136 M269 110V128" />
        </g>
      )}
    </>
  ),
  level: (done) => (
    <>
      <path d="M-300 132H72 M248 132H620" />
      <Body x={72} y={40} w={176} h={124} r={12} />
      <path d="M96 108A72 72 0 0 1 204 68" strokeWidth="4" />
      <path
        d="M204 68A72 72 0 0 1 224 108"
        strokeWidth="4"
        className="text-brand"
        stroke="currentColor"
      />
      <path
        d="M160 122V62"
        strokeWidth="3"
        transform={`rotate(${done ? 14 : -42} 160 122)`}
        className="motion-safe:transition-transform motion-safe:duration-500"
      />
      <circle cx="160" cy="122" r="6" fill="currentColor" />
      <path d="M88 138H232" />
      <Light x={160} y={151} on={done} />
    </>
  ),
  tone: (done) => (
    <>
      <path d="M-300 58H74" />
      <Body x={66} y={84} w={188} h={92} />
      <Body x={74} y={28} w={172} h={52} brand />
      <g className="text-brand-foreground" stroke="currentColor">
        {[100, 124, 148, 172].map((x, i) => (
          <Knob key={x} x={x} y={54} r={8} turn={i * 45 - 70} />
        ))}
        <circle
          cx="222"
          cy="54"
          r="5"
          className={done ? 'fill-brand-foreground' : 'fill-none'}
        />
      </g>
      {[114, 206].map((x) => (
        <g key={x}>
          <circle cx={x} cy="130" r="34" />
          <circle cx={x} cy="130" r="24" />
          <circle cx={x} cy="130" r="9" fill="currentColor" />
        </g>
      ))}
      {done && (
        <g className="text-brand" stroke="currentColor" strokeWidth="4">
          <path d="M44 108Q32 130 44 152 M276 108Q288 130 276 152 M26 98Q8 130 26 162 M294 98Q312 130 294 162" />
        </g>
      )}
    </>
  ),
  controller: (done) => (
    <>
      <path d="M160 74C160 40 210 62 210 28V-200" />
      <Body x={28} y={74} w={264} h={88} r={12} />
      <rect x="130" y="86" width="60" height="22" rx="4" />
      <path d="M140 97H180" />
      {[64, 128, 192, 256].map((x, i) => (
        <g key={x}>
          {i !== 1 && i !== 2 && <Light x={x} y={97} on={done && i === 0} />}
          <circle
            cx={x}
            cy="134"
            r="16"
            className={i === 0 ? 'fill-brand' : 'fill-none'}
          />
          <circle
            cx={x}
            cy="134"
            r="9"
            className={i === 0 ? 'text-brand-foreground' : ''}
            stroke="currentColor"
          />
        </g>
      ))}
    </>
  ),
};

/** Oxidal's own line drawing for a setup step; `done` switches it on. */
export function SetupArt({
  scene,
  done = false,
  className,
}: {
  scene: SetupScene;
  done?: boolean;
  className?: string;
}) {
  return (
    <div
      aria-hidden="true"
      data-slot="setup-art"
      className={cn(
        'flex items-center justify-center overflow-hidden rounded-xl bg-brand/12',
        className,
      )}
    >
      <svg
        viewBox="0 0 320 200"
        className="block size-full max-h-80 min-h-0 overflow-visible"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      >
        {SCENES[scene](done)}
      </svg>
    </div>
  );
}
