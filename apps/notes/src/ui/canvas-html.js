import { escapeHtml, safeWidth } from '../domain/blocks.js';
import { ICONS } from './icons.js';

const THEME_TOKEN_NAMES = Object.freeze([
  '--paper', '--canvas', '--card', '--subtle', '--ink', '--ink-2', '--ink-3',
  '--border', '--rule', '--vermilion', '--vermilion-wash', '--pine',
  '--pine-wash', '--code-bg', '--sans', '--serif', '--mono'
]);

const SANDBOX_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; " +
  "style-src 'unsafe-inline'; img-src data: blob:; font-src data:; " +
  "connect-src 'none'; form-action 'none';";

function buildAliasTokens(style) {
  const get = (name, fb = '') => style.getPropertyValue(name).trim() || fb;
  const sans = get('--sans');
  const mono = get('--mono');
  return [
    `--surface:${get('--card', '#fdfcf9')};`,
    `--accent:${get('--vermilion', '#c44326')};`,
    `--ok:${get('--pine', '#2d6a4f')};`,
    sans ? `--font-sans:${sans};` : '',
    mono ? `--font-mono:${mono};` : '',
    `color-scheme:${get('color-scheme', 'light')};`
  ].join('');
}

export function readCurrentThemeVars() {
  const fallback =
    '--paper:#f6f3ec;--surface:#fdfcf9;--card:#fdfcf9;--subtle:#ede7db;' +
    '--ink:#1a1917;--ink-2:#524d45;--ink-3:#645e55;--border:#cbc3b4;' +
    '--vermilion:#c44326;--accent:#c44326;--pine:#2d6a4f;--ok:#2d6a4f;' +
    '--code-bg:#efeadf;color-scheme:light;';
  const canRead =
    typeof globalThis.getComputedStyle === 'function' && globalThis.document;
  if (!canRead) {
    return fallback;
  }
  const style = globalThis.getComputedStyle(globalThis.document.body);
  const base = THEME_TOKEN_NAMES.map((name) => {
    const val = style.getPropertyValue(name).trim();
    return val ? `${name}:${val};` : '';
  }).join('');
  return base + buildAliasTokens(style);
}

function buildBridgeSnippet(blockId, vars) {
  const safeId = JSON.stringify(String(blockId ?? '')).replaceAll(
    '<',
    '\\u003c'
  );
  return `<style>${vars}html,body{margin:0;box-sizing:border-box;overflow-x:auto;height:auto!important;}</style>
<script>
(function(){
  var last=0;
  function measure(){
    var b=document.body;
    if(!b){return 120;}
    var maxB=0;
    for(var i=0;i<b.children.length;i++){
      var r=b.children[i].getBoundingClientRect();
      if(r.bottom>maxB){maxB=r.bottom;}
    }
    var st=getComputedStyle(b);
    var pad=parseFloat(st.paddingBottom)||0;
    return Math.max(120,Math.ceil(Math.max(maxB+pad,b.offsetHeight)));
  }
  function ping(){
    var h=measure();
    if(Math.abs(h-last)<2){return;}
    last=h;
    parent.postMessage({type:'pocket-canvas-height',id:${safeId},height:h},'*');
  }
  window.addEventListener('load',ping);
  if(typeof ResizeObserver!=='undefined'&&document.body){
    new ResizeObserver(ping).observe(document.body);
  }
  setTimeout(ping,60);
})();
</script>`;
}

export function buildSandboxedSrcdoc(
  blockId,
  rawHtml,
  { isolatedTheme = false } = {}
) {
  const vars = isolatedTheme ? '' : `:root{${readCurrentThemeVars()}}`;
  const cspMeta =
    `<meta http-equiv="Content-Security-Policy" content="${SANDBOX_CSP}">`;
  const bridge = buildBridgeSnippet(blockId, vars);
  const src = String(rawHtml ?? '').trim();
  if (!src) {
    return (
      `<!doctype html><html><head><meta charset="utf-8">${cspMeta}${bridge}` +
      `</head><body style="padding:18px;color:var(--ink-3);font-family:var(--sans)">` +
      `空白 HTML 画板，点击「源码」开始编写。</body></html>`
    );
  }
  if (/<head[^>]*>/i.test(src) && /<\/head>/i.test(src)) {
    return src
      .replace(/<head[^>]*>/i, (m) => `${m}${cspMeta}`)
      .replace(/<\/head>/i, () => `${bridge}</head>`);
  }
  return (
    `<!doctype html><html><head><meta charset="utf-8">${cspMeta}${bridge}` +
    `</head><body>${src}</body></html>`
  );
}

export function buildStandaloneCanvasHtml(
  rawHtml,
  { isolatedTheme = false } = {}
) {
  const vars = isolatedTheme
    ? ''
    : `<style>:root{${readCurrentThemeVars()}}</style>`;
  const src = String(rawHtml ?? '');
  if (/<\/head>/i.test(src)) {
    return src.replace(/<\/head>/i, () => `${vars}</head>`);
  }
  return (
    `<!doctype html><html><head><meta charset="utf-8">${vars}</head>` +
    `<body>${src}</body></html>`
  );
}

export function renderHtmlCanvasBlock(blk, { isRaw, isFull }) {
  const title = blk.props?.title || 'HTML 交互画板';
  const width = safeWidth(blk.width, 'wide');
  const bid = escapeHtml(blk.id);
  const rawHtml = blk.content || '';
  const isolated = Boolean(blk.props?.isolated_theme);
  const srcdoc = buildSandboxedSrcdoc(blk.id, rawHtml, {
    isolatedTheme: isolated
  });
  const bodyHtml = isRaw
    ? `<textarea class="canvas-source-editor" data-canvas-src="${bid}" rows="10">${escapeHtml(rawHtml)}</textarea>`
    : `<iframe class="canvas-iframe" data-canvas-frame="${bid}" sandbox="allow-scripts" referrerpolicy="no-referrer" title="${escapeHtml(title)}" srcdoc="${escapeHtml(srcdoc)}"></iframe>`;
  const cap = blk.caption
    ? `<figcaption class="blk-caption">${escapeHtml(blk.caption)}</figcaption>`
    : '';
  return `
<figure class="blk-canvas-card width-${width}${isFull ? ' is-fullscreen' : ''}" data-block-id="${bid}">
  <div class="canvas-bar no-print">
    <span class="canvas-title">${escapeHtml(title)}</span>
    <span class="canvas-meta">HTML SANDBOX · ${escapeHtml(width.toUpperCase())}</span>
    <div class="canvas-actions">
      <button type="button" class="mini-btn" data-toggle-isolated="${bid}" aria-pressed="${isolated}">${isolated ? '独立配色' : '跟随纸墨'}</button>
      <button type="button" class="mini-btn" data-cycle-width="${bid}">画幅</button>
      <button type="button" class="mini-btn" data-toggle-raw="${bid}">${ICONS.code} ${isRaw ? '渲染' : '源码'}</button>
      <button type="button" class="mini-btn" data-toggle-full="${bid}">${ICONS.expand} ${isFull ? '退出' : '全屏'}</button>
      <button type="button" class="mini-btn" data-download-html="${bid}">导出</button>
    </div>
  </div>
  <div class="canvas-viewport">${bodyHtml}</div>
  ${cap}
</figure>`;
}

function applyFrameHeight(event, targetId, rawHeight) {
  const frames =
    globalThis.document?.querySelectorAll('iframe[data-canvas-frame]') || [];
  for (const frame of frames) {
    if (
      frame.contentWindow !== event.source ||
      frame.dataset.canvasFrame !== targetId
    ) {
      continue;
    }
    if (frame.closest('.is-fullscreen')) {
      return;
    }
    const clamped = Math.max(120, Math.min(1800, Math.ceil(rawHeight)));
    const nextPx = `${clamped}px`;
    if (frame.style.height !== nextPx) {
      frame.style.height = nextPx;
    }
    return;
  }
}

export function bindCanvasHeightListener() {
  if (typeof globalThis.addEventListener !== 'function') {
    return;
  }
  const flagKey = '__pocketCanvasHeightBound';
  if (globalThis[flagKey]) {
    return;
  }
  globalThis[flagKey] = true;
  globalThis.addEventListener('message', (event) => {
    const data = event.data;
    if (
      event.origin !== 'null' ||
      !data ||
      data.type !== 'pocket-canvas-height' ||
      !Number.isFinite(data.height)
    ) {
      return;
    }
    applyFrameHeight(event, String(data.id ?? ''), data.height);
  });
}
