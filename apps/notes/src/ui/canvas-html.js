import { escapeHtml, safeWidth } from '../domain/blocks.js';
import { renderBoardSnapshotSvg } from './board-snapshot.js';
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
const LEGACY_BOARD = 'whiteboard';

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

function renderCanvasBody(blk, bid, title, isRaw) {
  if (blk.kind === LEGACY_BOARD) {
    return renderBoardSnapshotSvg(blk.content, blk.id);
  }
  if (isRaw) {
    const raw = escapeHtml(blk.content || '');
    return `<textarea class="canvas-source-editor" data-canvas-src="${bid}" rows="10">${raw}</textarea>`;
  }
  const srcdoc = buildSandboxedSrcdoc(blk.id, blk.content || '', {
    isolatedTheme: Boolean(blk.props?.isolated_theme)
  });
  const doc = escapeHtml(srcdoc);
  return (
    `<iframe class="canvas-iframe" data-canvas-frame="${bid}" ` +
    `sandbox="allow-scripts" referrerpolicy="no-referrer" ` +
    `title="${escapeHtml(title)}" srcdoc="${doc}"></iframe>`
  );
}

function canvasBarMeta(isFull, isSnapshot) {
  if (isFull) {
    return '按住拖拽平移 · 滚轮或双指缩放 · 双击放大';
  }
  return isSnapshot ? '画板快照' : 'HTML 画板';
}

function barEditButtons(bid, { isRaw, isFull, isSnapshot, isolated }) {
  if (isSnapshot) {
    return '';
  }
  const showMode = !isRaw && isFull;
  const mode = showMode
    ? `<button type="button" class="mini-btn" data-cv-mode aria-pressed="false" title="切换拖拽看图 / 直接操作画板内容">操作画板</button>`
    : '';
  const theme = !isFull
    ? `<button type="button" class="mini-btn" data-toggle-isolated="${bid}" aria-pressed="${isolated}">${isolated ? '独立配色' : '跟随纸墨'}</button>`
    : '';
  const rawLabel = isRaw ? '渲染' : '源码';
  const raw = `<button type="button" class="mini-btn" data-toggle-raw="${bid}">${ICONS.code} ${rawLabel}</button>`;
  return `${mode}${theme}${raw}`;
}

function renderCanvasBar(blk, bid, title, { isRaw, isFull, isSnapshot }) {
  const isolated = Boolean(blk.props?.isolated_theme);
  const meta = canvasBarMeta(isFull, isSnapshot);
  const edits = barEditButtons(bid, { isRaw, isFull, isSnapshot, isolated });
  const widthBtn = !isFull
    ? `<button type="button" class="mini-btn" data-cycle-width="${bid}">画幅</button>`
    : '';
  const fullCls = isFull ? 'mini-btn' : 'mini-btn accent';
  const fullLabel = isFull ? `${ICONS.close} 退出` : `${ICONS.expand} 放大`;
  return `<div class="canvas-bar no-print">
    <span class="canvas-title">${escapeHtml(title)}</span>
    <span class="canvas-meta">${meta}</span>
    <div class="canvas-actions">
      ${edits}${widthBtn}
      <button type="button" class="mini-btn cv-secondary" data-download-html="${bid}">导出</button>
      <button type="button" class="${fullCls}" data-toggle-full="${bid}">${fullLabel}</button>
    </div>
  </div>`;
}

function renderViewerStage(bid, bodyHtml) {
  return `<div class="cv-stage" data-cv-stage="${bid}">
    <div class="cv-artboard" data-cv-artboard>${bodyHtml}</div>
    <div class="cv-hud no-print" role="group" aria-label="画板缩放">
      <button type="button" class="mini-btn" data-cv-zoom="out" aria-label="缩小">−</button>
      <button type="button" class="mini-btn cv-zoom-readout" data-cv-zoom="reset" title="复位到 100%"><span data-cv-zoom-label>100%</span></button>
      <button type="button" class="mini-btn" data-cv-zoom="in" aria-label="放大">+</button>
      <button type="button" class="mini-btn" data-cv-zoom="fit">适应屏幕</button>
    </div>
  </div>`;
}

export function renderCanvasViewerOverlay(blk, { isRaw = false } = {}) {
  if (!blk) {
    return '';
  }
  const isSnapshot = blk.kind === LEGACY_BOARD;
  const title = blk.props?.title || (isSnapshot ? '画板快照' : 'HTML 画板');
  const bid = escapeHtml(blk.id);
  const bar = renderCanvasBar(blk, bid, title, {
    isRaw,
    isFull: true,
    isSnapshot
  });
  const body = renderCanvasBody(blk, bid, title, isRaw);
  const label = escapeHtml(title);
  return (
    `<div class="cv-overlay-backdrop" data-cv-close="${bid}"></div>` +
    `<figure class="blk-canvas-card cv-overlay-card" data-block-id="${bid}" ` +
    `role="dialog" aria-modal="true" aria-label="${label}">` +
    `${bar}${renderViewerStage(bid, body)}</figure>`
  );
}

export function renderHtmlCanvasBlock(blk, { isRaw, isFull }) {
  const isSnapshot = blk.kind === LEGACY_BOARD;
  const title = blk.props?.title || (isSnapshot ? '画板快照' : 'HTML 画板');
  const width = safeWidth(blk.width, 'wide');
  const bid = escapeHtml(blk.id);
  const bodyHtml = renderCanvasBody(blk, bid, title, isRaw);
  const fab = !isRaw
    ? `<button type="button" class="cv-open-fab no-print" data-toggle-full="${bid}" aria-label="放大查看画板" title="放大查看 · 可拖拽缩放">${ICONS.expand}</button>`
    : '';
  const stage = isFull
    ? renderViewerStage(bid, bodyHtml)
    : `<div class="canvas-viewport">${bodyHtml}${fab}</div>`;
  const cap = blk.caption
    ? `<figcaption class="blk-caption">${escapeHtml(blk.caption)}</figcaption>`
    : '';
  const bar = renderCanvasBar(blk, bid, title, { isRaw, isFull, isSnapshot });
  return `
<figure class="blk-canvas-card width-${width}${isFull ? ' is-fullscreen' : ''}" data-block-id="${bid}">
  ${bar}
  ${stage}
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
    const clamped = Math.max(140, Math.min(1800, Math.ceil(rawHeight)));
    const nextPx = `${clamped}px`;
    if (frame.style.height !== nextPx) {
      frame.style.height = nextPx;
      frame.dispatchEvent(
        new CustomEvent('pocket-canvas-resized', { bubbles: true })
      );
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
