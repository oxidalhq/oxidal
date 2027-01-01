// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

// Draws the pictures of effects that have no photo. Oxidal's own are a plain
// graphite pedal with rust spreading over it in the shape of the sound. Other
// LV2 plug-ins share a bare metal pedal, and the app stamps the effect's symbol
// on it. A capture without a photo, such as a NAM bought outside TONE3000,
// shows plain unbranded gear of its kind. The textures are too slow to draw live on a phone, so the app ships
// the finished images. Run this after changing a drawing:
// node scripts/effect-art.mjs
/* global Image, document -- used inside the page that paints the pictures */
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const { chromium } = createRequire(
  new URL('../apps/web/package.json', import.meta.url),
)('@playwright/test');
const out = new URL('../apps/web/public/brand/effects/', import.meta.url);

const ring = (x, y, r, width, extra = '') =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="#fff" stroke-width="${width}" ${extra}/>`;
const line = (d, width) =>
  `<path d="${d}" fill="none" stroke="#fff" stroke-width="${width}"/>`;

// The main knobs each effect's settings show first. Most have four.
const KNOBS = { pitch: 3 };

// Shapes made of straight lines are drawn full height, then set below the knobs.
const low = (shape) =>
  `<g transform="translate(0 41) scale(1 .6)">${shape}</g>`;

// Where the rust is, on a 224 by 136 drawing. The pedal covers 44 to 180
// across and 8 to 102 down. Its knobs sit along the top, 16 to 38 down.
const RUST = {
  // Rings that get weaker as they repeat.
  echo: `<circle cx="50" cy="102" r="19"/>${ring(50, 102, 34, 7)}${ring(50, 102, 50, 5.5)}${ring(50, 102, 64, 4)}`,
  // Petals opening from the middle.
  bloom:
    [0, 45, 90, 135, 180, 225, 270, 315]
      .map(
        (turn) =>
          `<ellipse cx="86" cy="54" rx="6" ry="14" transform="rotate(${turn} 86 73)"/>`,
      )
      .join('') + '<circle cx="86" cy="73" r="5"/>',
  // Waves moving across.
  motion: [52, 72, 92]
    .map((y, i) =>
      line(`M30 ${y}q14-15 28 0t28 0t28 0t28 0t28 0t28 0`, 9 - i * 1.5),
    )
    .join(''),
  // Notes that run on and do not fade.
  sustain:
    line('M30 52H200', 9) + line('M30 71H200', 9) + line('M30 90H200', 9),
  // A loop in short pieces.
  moment:
    ring(86, 72, 22, 11, 'stroke-dasharray="17 6"') +
    '<circle cx="86" cy="72" r="6"/>',
  // The middle of the foot pedal, where it wears.
  wah: '<path d="M36 110 72 0H136L94 110Z"/>',
  // A torn edge.
  fuzz: low(
    '<path d="M30 116V60l14 14 8-30 14 36 10-46 14 54 12-32 12 34 14-18 10 26 16-14 30 24v8z"/>',
  ),
  // Full on the left, then cut away.
  filter: low('<path d="M30 116V10H82C112 10 112 74 146 116Z"/>'),
  // Two bars, held.
  hold: '<path d="M62 47H78V95H62zM92 47H108V95H92z"/>',
  // Rising from nothing.
  swell: low('<path d="M40 100C96 98 118 66 132 0H196V116H40Z"/>'),
  // Steps going up.
  pitch: low('<path d="M30 116V84H70V62H98V40H126V18H156V0H196V116Z"/>'),
  // Open while the note lasts, then shut: only a thin line is left.
  gate: '<path d="M30 46H104V90H196V96H30Z"/>',
  // Peaks of different heights, pressed to one level.
  compressor:
    '<path d="M30 52H132V60H30zM50 66H62V96H50zM72 66H84V96H72zM94 66H106V96H94zM116 66H128V96H116z"/>',
  // A curve with one dip and one rise.
  eq: line('M30 72H52C66 72 64 92 78 92S94 52 108 52 122 72 136 72H196', 10),
  // A wave with its tops rounded off.
  overdrive: line(
    'M34 72C38 52 42 50 52 50S66 52 70 72 76 94 86 94 100 92 104 72 110 50 120 50 132 52 136 72',
    10,
  ),
  // A steady wave that is cut out of the middle.
  hum:
    line('M30 72q7-24 14 0t14 0', 8) +
    line('M58 72H112', 3) +
    line('M112 72q7-24 14 0t14 0', 8),
};

const pedalKnob = (x, y, r) =>
  `<circle cx="${x + 0.4}" cy="${y + 2}" r="${r + 0.5}" fill="#000" opacity=".45"/>
   <circle cx="${x}" cy="${y}" r="${r}" fill="#0c0c0d"/>
   <circle cx="${x}" cy="${y}" r="${r - 1}" fill="none" stroke="#efeeec" stroke-opacity=".8" stroke-width="1.5"/>
   <path d="M${x} ${y - r * 0.15}V${y - r * 0.7}" stroke="#efeeec" stroke-width="2.6" stroke-linecap="round"/>`;

function drawing(id, index, square) {
  const wah = id === 'wah';
  const body = wah
    ? '<rect x="32" y="18" width="160" height="74" rx="15"/>'
    : '<rect x="44" y="8" width="136" height="94" rx="9"/>';
  const count = KNOBS[id] ?? 4;
  // A foot pedal keeps its knobs beside the tread. The rest have a row of
  // them, and the ø is the footswitch.
  const parts = wah
    ? `<g stroke-linecap="round" fill="none">${Array.from({ length: 7 }, (_, i) => `<path d="M${49 + i * 13} 33V77" stroke="#0b0b0c" stroke-opacity=".75" stroke-width="3.4"/>`).join('')}</g>
       ${Array.from({ length: count }, (_, i) => pedalKnob(150 + (i % 2) * 24, 42 + Math.floor(i / 2) * 26, 9)).join('')}`
    : `${Array.from({ length: count }, (_, i) => pedalKnob(62 + (i * 100) / (count - 1), 27, 10.5)).join('')}
       <circle cx="152.5" cy="80" r="14.5" fill="#000" opacity=".45"/>
       <circle cx="152" cy="77" r="14" fill="#0c0c0d"/>
       <g fill="none" stroke="#efeeec" stroke-width="2.7"><circle cx="152" cy="77" r="8.8"/><path d="M142 87l20-20"/></g>`;
  return `<defs>
    <filter id="rust" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency=".07 .09" numOctaves="7" seed="${index * 7 + 3}"/>
      <feColorMatrix values="1.25 0 0 0 -.13 1.25 0 0 0 -.13 1.25 0 0 0 -.13 0 0 0 0 1"/>
      <feComponentTransfer>
        <feFuncR type="table" tableValues=".32 .54 .70 .80 .90"/>
        <feFuncG type="table" tableValues=".13 .23 .32 .40 .55"/>
        <feFuncB type="table" tableValues=".08 .11 .14 .19 .30"/>
      </feComponentTransfer>
      <feComposite in2="SourceGraphic" operator="in"/>
    </filter>
    <filter id="edge" x="-.2" y="-.2" width="1.4" height="1.4">
      <feTurbulence type="fractalNoise" baseFrequency=".09" numOctaves="5" seed="${index + 8}"/>
      <feDisplacementMap in="SourceGraphic" scale="14" xChannelSelector="R" yChannelSelector="G"/>
    </filter>
    <filter id="blur" x="-.2" y="-.2" width="1.4" height="1.6"><feGaussianBlur stdDeviation="4"/></filter>
    <radialGradient id="floor" cx=".5" cy=".4" r=".7"><stop stop-color="#5d6063"/><stop offset="1" stop-color="#1c1d1f"/></radialGradient>
    <linearGradient id="metal" x1="0" y1="0" x2=".4" y2="1"><stop stop-color="#3a3c3f"/><stop offset="1" stop-color="#232426"/></linearGradient>
    <mask id="where"><g fill="#fff" filter="url(#edge)">${RUST[id]}</g></mask>
    <clipPath id="body">${body}</clipPath>
  </defs>
  <rect x="-100" y="-100" width="424" height="336" fill="url(#floor)"/>
  <g transform="translate(112 55) scale(${wah && square ? 0.86 : 1}) translate(-112 -55)">
  <g opacity=".8" transform="translate(0 7)" filter="url(#blur)">${body}</g>
  <g fill="#0f1011" transform="translate(0 3)">${body}</g>
  <g fill="url(#metal)">${body}</g>
  <g clip-path="url(#body)"><g mask="url(#where)"><rect x="20" y="0" width="190" height="120" fill="#fff" filter="url(#rust)"/></g></g>
  <g fill="none" stroke="#d8642c" stroke-width="3.5">${body}</g>
  ${parts}</g>`;
}

// The pedal other plug-ins share: bare brushed aluminium with LV2 stamped in.
// The app stamps the effect's own symbol above the letters.
function lv2Pedal() {
  const body = '<rect x="44" y="8" width="136" height="94" rx="9"/>';
  const letters = (fill, y) =>
    `<text x="58" y="${y}" font-family="Helvetica Neue, Arial, sans-serif" font-weight="800" font-size="19" letter-spacing=".5" fill="${fill}">LV2</text>`;
  return `<defs>
    <filter id="brushed" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency=".006 1.1" numOctaves="3" seed="3"/>
      <feColorMatrix values="1.3 0 0 0 -.15 1.3 0 0 0 -.15 1.3 0 0 0 -.15 0 0 0 0 1"/>
      <feComponentTransfer>
        <feFuncR type="table" tableValues=".60 .72 .80 .90"/>
        <feFuncG type="table" tableValues=".61 .73 .81 .91"/>
        <feFuncB type="table" tableValues=".62 .75 .83 .93"/>
      </feComponentTransfer>
      <feComposite in2="SourceGraphic" operator="in"/>
    </filter>
    <filter id="blur" x="-.2" y="-.2" width="1.4" height="1.6"><feGaussianBlur stdDeviation="4"/></filter>
    <radialGradient id="floor" cx=".5" cy=".4" r=".7"><stop stop-color="#5d6063"/><stop offset="1" stop-color="#1c1d1f"/></radialGradient>
    <linearGradient id="light" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#fff" stop-opacity=".5"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".3"/></linearGradient>
  </defs>
  <rect x="-100" y="-100" width="424" height="336" fill="url(#floor)"/>
  <g opacity=".8" transform="translate(0 7)" filter="url(#blur)">${body}</g>
  <g fill="#5d6063" transform="translate(0 3)">${body}</g>
  <g fill="#fff" filter="url(#brushed)">${body}</g>
  <g fill="url(#light)">${body}</g>
  <g fill="none" stroke="#fff" stroke-opacity=".6" stroke-width=".8">${body}</g>
  ${letters('#fff', 92)}${letters('#2b2d2f', 91)}
  <circle cx="148.5" cy="42" r="17" fill="#000" opacity=".25"/>
  <circle cx="148" cy="39" r="16" fill="#1c1d1f"/>
  <path d="M148 36V26" stroke="#fff" stroke-width="3" stroke-linecap="round"/>
  <circle cx="148.4" cy="83.5" r="8.5" fill="#000" opacity=".35"/>
  <circle cx="148" cy="81" r="8" fill="#26282a"/><circle cx="148" cy="81" r="5" fill="#46494c"/>`;
}

// Gear for a capture that has no photo. It copies no real product and carries
// no maker's name.
function gear(kind, square) {
  const box = (x, y, w, h, r = 5) =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"/>`;
  const cloth = (x, y, w, h) =>
    `<g>${box(x, y, w, h, 2)}</g><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="url(#weave)"/><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="none" stroke="#e9dfc6" stroke-width="1.4"/>`;
  const knob = (x, y, r) =>
    `<circle cx="${x + 0.4}" cy="${y + 1.4}" r="${r}" fill="#000" opacity=".4"/><circle cx="${x}" cy="${y}" r="${r}" fill="#17181a"/><circle cx="${x}" cy="${y}" r="${r * 0.62}" fill="#2c2e31"/><path d="M${x} ${y - r * 0.25}V${y - r * 0.9}" stroke="#f3ead2" stroke-width="${r * 0.24}" stroke-linecap="round"/>`;
  const knobs = (from, y, r, count, gap) =>
    Array.from({ length: count }, (_, i) => knob(from + i * gap, y, r)).join(
      '',
    );
  const lamp = (x, y) =>
    `<circle cx="${x}" cy="${y}" r="5.5" fill="#ffb04a" opacity=".28"/><circle cx="${x}" cy="${y}" r="2.6" fill="#ffc46b"/>`;
  const plate = (x, y, w, h) =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="1.5" fill="url(#plate)"/>`;
  const speaker = (x, y, r) =>
    `<circle cx="${x}" cy="${y}" r="${r}" fill="#000" opacity=".2"/><circle cx="${x}" cy="${y}" r="${r * 0.36}" fill="#000" opacity=".2"/>`;
  const handle = (y) =>
    `<path d="M96 ${y}q16-7 32 0" fill="none" stroke="#0c0c0d" stroke-width="4" stroke-linecap="round"/>`;
  const parts = {
    amp: {
      body: box(34, 26, 156, 70, 7),
      face: `${handle(25)}<g fill="#b9ab88">${cloth(42, 34, 140, 27)}</g>${plate(42, 66, 140, 22)}${knobs(58, 77, 6.4, 6, 17)}${lamp(167, 77)}`,
    },
    rig: {
      body: box(56, 3, 112, 34, 5) + box(48, 39, 128, 66, 6),
      face: `<g fill="#b9ab88">${cloth(62, 8, 100, 9)}</g>${plate(62, 20, 100, 12)}${knobs(72, 26, 4, 6, 13)}${lamp(152, 26)}<g fill="#b9ab88">${cloth(55, 46, 114, 52)}</g>${speaker(84, 72, 22)}${speaker(140, 72, 22)}`,
    },
    cab: {
      body: box(52, 3, 120, 102, 7),
      face: `<g fill="#b9ab88">${cloth(60, 11, 104, 86)}</g>${speaker(87, 33, 18)}${speaker(137, 33, 18)}${speaker(87, 76, 18)}${speaker(137, 76, 18)}`,
    },
    pedal: {
      body: box(73, 3, 78, 102, 8),
      face: `<rect x="79" y="9" width="66" height="44" rx="4" fill="url(#plate)"/>${knobs(94, 27, 8.5, 2, 36)}${lamp(112, 43)}<circle cx="112.5" cy="80" r="14" fill="#000" opacity=".4"/><circle cx="112" cy="78" r="13" fill="#a7a9ab"/><circle cx="112" cy="78" r="8.5" fill="#d9dadb"/>`,
    },
    rack: {
      body: box(18, 28, 188, 56, 4),
      face: `${plate(24, 33, 176, 46)}<g fill="#17181a">${[30, 194].map((x) => `<circle cx="${x}" cy="40" r="2.2"/><circle cx="${x}" cy="72" r="2.2"/>`).join('')}</g><rect x="42" y="40" width="46" height="32" rx="3" fill="#f6e7bd"/><path d="M48 62a22 22 0 0 1 34 0" fill="none" stroke="#5b4a2a" stroke-width="1.6"/><path d="M65 69 75 50" stroke="#8e2f12" stroke-width="2" stroke-linecap="round"/>${knobs(108, 56, 10, 3, 27)}${lamp(183, 56)}`,
    },
  };
  // A sampled space is a place, not a box: an empty hall and its far wall.
  if (kind === 'space')
    return `<defs>
      <linearGradient id="hall" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#232427"/><stop offset=".62" stop-color="#4a463f"/><stop offset="1" stop-color="#1b1b1d"/></linearGradient>
      <radialGradient id="far" cx=".5" cy=".5" r=".6"><stop stop-color="#ffe2ac"/><stop offset=".5" stop-color="#d79a4c"/><stop offset="1" stop-color="#6c4a26"/></radialGradient>
      <filter id="glow" x="-1" y="-1" width="3" height="3"><feGaussianBlur stdDeviation="9"/></filter>
    </defs>
    <rect x="-100" y="-100" width="424" height="336" fill="url(#hall)"/>
    ${[96, 70, 49, 33]
      .map((r, i) => {
        const w = r * 0.86;
        const base = 62 + r * 0.42;
        return `<path d="M${112 - w} ${base}V${62 - r * 0.2}a${w} ${w} 0 0 1 ${w * 2} 0V${base}" fill="none" stroke="#e8d3a6" stroke-opacity="${0.2 + i * 0.13}" stroke-width="${7 - i * 1.4}"/>`;
      })
      .join('')}
    <path d="M-20 150 92 72H132L244 150Z" fill="#e3b46a" opacity=".16"/>
    <path d="M94 74V52a18 18 0 0 1 36 0V74Z" fill="#ffcf85" opacity=".75" filter="url(#glow)"/>
    <path d="M97 74V54a15 15 0 0 1 30 0V74Z" fill="url(#far)"/>`;
  const { body, face } = parts[kind];
  // The square crop is narrower than an amp head or a rack unit.
  const size = square ? ({ amp: 0.84, rack: 0.72 }[kind] ?? 1) : 1;
  return `<defs>
    <filter id="hide" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency=".55" numOctaves="3" seed="4"/>
      <feColorMatrix values=".42 0 0 0 -.05 .42 0 0 0 -.045 .42 0 0 0 -.035 0 0 0 0 1"/>
      <feComposite in2="SourceGraphic" operator="in"/>
    </filter>
    <filter id="blur" x="-.2" y="-.2" width="1.4" height="1.6"><feGaussianBlur stdDeviation="4"/></filter>
    <radialGradient id="floor" cx=".5" cy=".36" r=".72"><stop stop-color="#8b7f6c"/><stop offset=".55" stop-color="#4b443a"/><stop offset="1" stop-color="#1d1a17"/></radialGradient>
    <linearGradient id="plate" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#d9c9a0"/><stop offset="1" stop-color="#a8946a"/></linearGradient>
    <linearGradient id="shade" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#fff" stop-opacity=".16"/><stop offset=".3" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".35"/></linearGradient>
    <pattern id="weave" width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 .8H3" stroke="#6b5c3b" stroke-width=".9"/><path d="M.8 0V3" stroke="#efe4c4" stroke-width=".5"/></pattern>
  </defs>
  <rect x="-100" y="-100" width="424" height="336" fill="url(#floor)"/>
  <g transform="translate(112 55) scale(${size}) translate(-112 -55)">
  <g opacity=".8" transform="translate(0 7)" filter="url(#blur)">${body}</g>
  <g fill="#0b0b0c" transform="translate(0 3)">${body}</g>
  <g fill="#fff" filter="url(#hide)">${body}</g>
  <g fill="url(#shade)">${body}</g>
  <g fill="none" stroke="#000" stroke-opacity=".6" stroke-width="1">${body}</g>
  ${face}</g>`;
}
const GEAR = ['amp', 'rig', 'cab', 'pedal', 'rack', 'space'];

const SIZES = [
  // The lower third of a block is left for its name.
  { name: '', box: '-18 -3 260 157.86', width: 672, height: 408 },
  { name: '-square', box: '32 -25 160 160', width: 336, height: 336 },
];
const notice = `SPDX-FileCopyrightText: 2026 Richard Sentino
SPDX-License-Identifier: AGPL-3.0-only
Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
`;

await mkdir(out, { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const drawings = [
    ...Object.keys(RUST).map((id, index) => [
      id,
      (square) => drawing(id, index, square),
    ]),
    ['lv2', lv2Pedal],
    ...GEAR.map((kind) => ['capture-' + kind, (square) => gear(kind, square)]),
  ];
  for (const [id, art] of drawings)
    for (const { name, box, width, height } of SIZES) {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${box}">${art(name === '-square')}</svg>`;
      const data = await page.evaluate(
        async ([source, w, h]) => {
          const image = new Image();
          image.src = 'data:image/svg+xml,' + encodeURIComponent(source);
          await image.decode();
          const canvas = document.createElement('canvas');
          [canvas.width, canvas.height] = [w, h];
          canvas.getContext('2d').drawImage(image, 0, 0, w, h);
          return canvas.toDataURL('image/webp', 0.86).split(',')[1];
        },
        [svg, width, height],
      );
      const file = `${id}${name}.webp`;
      await writeFile(new URL(file, out), Buffer.from(data, 'base64'));
      await writeFile(new URL(file + '.license', out), notice);
    }
} finally {
  await browser.close();
}
