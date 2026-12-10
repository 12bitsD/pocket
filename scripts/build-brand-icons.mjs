import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SLIP =
  'M35,28h35c3.59,0 6.5,2.91 6.5,6.5v36.5c0,3.59 -2.91,6.5 -6.5,6.5h-35' +
  'c-3.59,0 -6.5,-2.91 -6.5,-6.5v-36.5c0,-3.59 2.91,-6.5 6.5,-6.5z';
const RIBBON = 'M62.5,26.5h6v15.7l-3,-2.3 -3,2.3z';
const SEAL = { cx: 48.5, cy: 59.5 };

function roundRect({ x, y, w, h, r }) {
  const hw = w - 2 * r;
  const hh = h - 2 * r;
  return (
    `M${x + r},${y}h${hw}a${r},${r} 0 0 1 ${r},${r}v${hh}` +
    `a${r},${r} 0 0 1 -${r},${r}h-${hw}a${r},${r} 0 0 1 -${r},-${r}` +
    `v-${hh}a${r},${r} 0 0 1 ${r},-${r}z`
  );
}

const SHARED_LAYERS = [
  ['#121D1C19', roundRect({ x: 36, y: 31.5, w: 36.5, h: 37.5, r: 6.5 })],
  ['#181D1C19', roundRect({ x: 35.5, y: 30, w: 36.5, h: 37.5, r: 6.5 })],
  [
    '#DDD3C2',
    roundRect({ x: 38, y: 31.5, w: 35.5, h: 36.5, r: 6 }),
    '#C6BCA8',
    0.6
  ],
  ['url(#paper)', SLIP, '#CFC6B6', 0.85]
];

function circle(cx, cy, r) {
  const d = 2 * r;
  return `M${cx},${cy - r}a${r},${r} 0 1 1 0,${d}a${r},${r} 0 1 1 0,-${d}z`;
}

function bar(x, y, w, h) {
  return roundRect({ x, y, w, h, r: Math.min(w, h) / 2 });
}

const PAPERS_MOTIF = [
  ['#DED5C6', bar(36.6, 36.5, 0.9, 33.5)],
  ['url(#verm)', bar(35.5, 36.5, 12, 3.4)],
  ['#1D1C19', bar(35.5, 44.2, 30, 2.7)],
  ['#6E675C', bar(41.2, 51, 25.3, 2.1)],
  ['#6E675C', bar(41.2, 57, 25.3, 2.1)],
  ['#6E675C', bar(41.2, 63, 15.5, 2.1)],
  ['#A89F90', bar(33.4, 51.2, 1.8, 1.6)],
  ['#A89F90', bar(33.4, 57.2, 1.8, 1.6)],
  ['#24C44326', circle(64, 64.1, 4.9)],
  ['#C44326', circle(64, 64.1, 3.1)]
];

const CALENDAR_MOTIF = [
  ['url(#spine)', 'M28.5,34.5C28.5,30.91 31.41,28 35,28H70C73.59,28 76.5,30.91 76.5,34.5V42H28.5Z'],
  ['#181D1C19', bar(29.2, 42.4, 46.6, 0.6)],
  ['#0D0C0A', circle(39.5, 35, 2.45) + circle(54, 35, 2.45)],
  ['#F6F1E7', circle(39.5, 35, 1.85) + circle(54, 35, 1.85)],
  ['#E2DACB', bar(66.3, 49.5, 2.4, 20.5)],
  ['#C44326', bar(66.3, 56.5, 2.4, 6)],
  ['#22C44326', circle(SEAL.cx, SEAL.cy, 5.7)],
  ['#C44326', circle(SEAL.cx, SEAL.cy, 3.8)]
];

const CAL_DOTS = [
  [39, 50, '#BEB6A7'], [48.5, 50, '#BEB6A7'], [58, 50, '#BEB6A7'],
  [39, 59.5, '#8C8579'], [58, 59.5, '#1D1C19'],
  [39, 69, '#1D1C19'], [48.5, 69, '#BEB6A7'], [58, 69, '#BEB6A7']
];
for (const [cx, cy, fill] of CAL_DOTS) {
  CALENDAR_MOTIF.push([fill, circle(cx, cy, 1.95)]);
}

const RIBBON_LAYER = ['url(#verm)', RIBBON];

const SVG_DEFS = `<defs>
<radialGradient id="bg" cx="54" cy="28" r="88" gradientUnits="userSpaceOnUse">
<stop offset="0" stop-color="#FCF9F2"/><stop offset=".62" stop-color="#F1EBE0"/><stop offset="1" stop-color="#E3DACB"/>
</radialGradient>
<linearGradient id="paper" x1="52.5" y1="28" x2="52.5" y2="77.5" gradientUnits="userSpaceOnUse">
<stop offset="0" stop-color="#FFFEFC"/><stop offset="1" stop-color="#F4EFE4"/>
</linearGradient>
<linearGradient id="verm" x1="65.5" y1="26.5" x2="65.5" y2="42.2" gradientUnits="userSpaceOnUse">
<stop offset="0" stop-color="#EA6448"/><stop offset="1" stop-color="#C44326"/>
</linearGradient>
<linearGradient id="spine" x1="52.5" y1="28" x2="52.5" y2="42" gradientUnits="userSpaceOnUse">
<stop offset="0" stop-color="#2B2925"/><stop offset="1" stop-color="#171613"/>
</linearGradient>
</defs>`;

function svgLayers(layers) {
  return layers
    .map(([fill, d, stroke, sw]) => {
      const st = stroke ? ` stroke="${stroke}" stroke-width="${sw}"` : '';
      return `<path d="${d}" fill="${fill}"${st}/>`;
    })
    .join('');
}

function linearGrad({ x1, y1, x2, y2, c0, c1 }) {
  return (
    `<aapt:attr name="android:fillColor">\n` +
    `            <gradient android:startX="${x1}" android:startY="${y1}" ` +
    `android:endX="${x2}" android:endY="${y2}" android:type="linear">\n` +
    `                <item android:color="${c0}" android:offset="0" />\n` +
    `                <item android:color="${c1}" android:offset="1" />\n` +
    `            </gradient>\n        </aapt:attr>`
  );
}

const ANDROID_GRADIENTS = {
  'url(#paper)': linearGrad({
    x1: 52.5, y1: 28, x2: 52.5, y2: 77.5, c0: '#FFFEFC', c1: '#F4EFE4'
  }),
  'url(#verm)': linearGrad({
    x1: 65.5, y1: 26.5, x2: 65.5, y2: 42.2, c0: '#EA6448', c1: '#C44326'
  }),
  'url(#spine)': linearGrad({
    x1: 52.5, y1: 28, x2: 52.5, y2: 42, c0: '#2B2925', c1: '#171613'
  })
};

function androidPath([fill, d, stroke, sw, fillType]) {
  const st = stroke
    ? `\n        android:strokeColor="${stroke}"\n        android:strokeWidth="${sw}"`
    : '';
  const ft = fillType ? `\n        android:fillType="${fillType}"` : '';
  const grad = ANDROID_GRADIENTS[fill];
  if (grad) {
    return `    <path android:pathData="${d}"${st}>\n        ${grad}\n    </path>`;
  }
  return `    <path\n        android:fillColor="${fill}"${ft}\n        android:pathData="${d}"${st} />`;
}

function androidLayers(layers) {
  return layers.map(androidPath).join('\n');
}

function androidVector(layers, size = 108) {
  return `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:aapt="http://schemas.android.com/aapt"
    android:width="${size}dp"
    android:height="${size}dp"
    android:viewportWidth="${size}"
    android:viewportHeight="${size}">
${androidLayers(layers)}
</vector>
`;
}

function monochromePath(kind) {
  const holes =
    kind === 'papers'
      ? bar(35, 36.2, 12.5, 4) +
        bar(35, 43.9, 31, 3.3) +
        bar(41, 50.7, 26, 2.7) +
        bar(41, 56.7, 26, 2.7) +
        bar(41, 62.7, 16, 2.7) +
        circle(64, 64.1, 5.3) +
        circle(64, 64.1, 2.8)
      : bar(28.5, 41.2, 48, 1.8) +
        circle(39.5, 35, 2) +
        circle(54, 35, 2) +
        CAL_DOTS.map(([cx, cy]) => circle(cx, cy, 2.2)).join('') +
        circle(SEAL.cx, SEAL.cy, 6) +
        circle(SEAL.cx, SEAL.cy, 3.6);
  return [
    [
      '#000000',
      SLIP + RIBBON + holes,
      undefined,
      undefined,
      'evenOdd'
    ]
  ];
}

function statusIcon(kind) {
  const slip = roundRect(4.5, 2.5, 15, 19, 3);
  const ribbon = 'M13.8,2h3.2v7.4l-1.6,-1.3 -1.6,1.3z';
  const holes =
    kind === 'papers'
      ? roundRect(7.4, 7.8, 8.6, 1.7, 0.8) +
        roundRect(7.4, 11.6, 6.4, 1.6, 0.8) +
        circle(14.8, 16.2, 1.9)
      : roundRect(4.5, 7.6, 15, 1.3, 0.4) +
        circle(8.2, 5.5, 1) +
        circle(13, 5.5, 1) +
        circle(10.8, 14.2, 2.2);
  const seal =
    kind === 'papers' ? circle(14.8, 16.2, 1.5) : circle(10.8, 14.2, 1.8);
  const cutout = ['#FFFFFF', slip + ribbon + holes, null, null, 'evenOdd'];
  return androidVector([cutout, ['#FFFFFF', seal]], 24);
}

function webIcon(kind, motif, favicon) {
  const layers = [...SHARED_LAYERS, ...motif, RIBBON_LAYER];
  if (favicon) {
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="22 20 62 62">` +
      `<rect x="22" y="20" width="62" height="62" rx="15" fill="#F3EDE2"/>` +
      `${SVG_DEFS}${svgLayers(layers)}</svg>\n`
    );
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108">` +
    `<rect width="108" height="108" rx="24" fill="url(#bg)"/>` +
    `${SVG_DEFS}${svgLayers(layers)}</svg>\n`
  );
}

export const POCKET_MARK_SVG =
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none">` +
  `<path d="M6.5 3.5h11a3 3 0 0 1 3 3v11a3 3 0 0 1-3 3h-11a3 3 0 0 1-3-3v-11a3 3 0 0 1 3-3z" ` +
  `stroke="#1D1C19" stroke-width="1.8"/>` +
  `<path d="M7.6 10.2h4M7.6 13.8h5.4" stroke="#1D1C19" stroke-width="1.6" stroke-linecap="round"/>` +
  `<path d="M14.2 2.6h3.1v6.9l-1.55-1.3-1.55 1.3z" fill="#C44326"/>` +
  `<circle cx="15.2" cy="15.8" r="1.35" fill="#C44326"/></svg>\n`;

function emit(rel, content) {
  const full = join(ROOT, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
}

function emitApp(app, kind, motif) {
  const res = `apps/${app}/android/app/src/main/res/drawable`;
  const fg = [...SHARED_LAYERS, ...motif, RIBBON_LAYER];
  const mono = androidVector(monochromePath(kind));
  emit(`${res}/ic_launcher_foreground.xml`, androidVector(fg));
  emit(`${res}/ic_launcher_monochrome.xml`, mono);
  emit(`${res}/ic_stat_pocket.xml`, statusIcon(kind));
  emit(`apps/${app}/public/icon.svg`, webIcon(kind, motif, false));
  emit(`apps/${app}/public/favicon.svg`, webIcon(kind, motif, true));
  const master = webIcon(kind, motif, false);
  emit(`packages/design-system/brand/${kind}-icon.svg`, master);
}

function brandSheetSvg() {
  const group = (x, motif) =>
    `<g transform="translate(${x},32)">` +
    `<rect width="108" height="108" rx="24" fill="url(#bg)"/>` +
    `${svgLayers([...SHARED_LAYERS, ...motif, RIBBON_LAYER])}</g>`;
  const mark = POCKET_MARK_SVG.replace(
    /<svg[^>]*>|<\/svg>/g,
    ''
  );
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 172">` +
    `<rect width="420" height="172" rx="18" fill="#F6F2E9"/>${SVG_DEFS}` +
    `<g transform="translate(42,44) scale(3.2)">${mark}</g>` +
    `${group(156, PAPERS_MOTIF)}${group(282, CALENDAR_MOTIF)}` +
    `<g fill="#1D1C19" font-family="monospace" font-size="10" text-anchor="middle">` +
    `<text x="80" y="158">POCKET MARK</text>` +
    `<text x="210" y="158">POCKET PAPERS</text>` +
    `<text x="336" y="158">POCKET CALENDAR</text></g></svg>\n`
  );
}

export function buildBrandAssets() {
  emitApp('notes', 'papers', PAPERS_MOTIF);
  emitApp('calendar', 'calendar', CALENDAR_MOTIF);
  emit('packages/design-system/brand/pocket-mark.svg', POCKET_MARK_SVG);
  emit('docs/assets/pocket-brand.svg', brandSheetSvg());
  emit(
    'apps/notes/public/manifest.webmanifest',
    JSON.stringify(
      {
        name: 'Pocket Papers',
        short_name: 'Papers',
        description: '纸墨风格的研究写作、HTML 画板与 Git 审阅协作',
        start_url: './',
        display: 'standalone',
        background_color: '#f6f3ec',
        theme_color: '#f6f3ec',
        lang: 'zh-CN',
        icons: [
          {
            src: './icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any'
          }
        ]
      },
      null,
      2
    ) + '\n'
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  buildBrandAssets();
  console.log('Generated Pocket Papers & Calendar brand icons.');
}
