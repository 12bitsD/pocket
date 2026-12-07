import { escapeHtml, safeWidth } from '../domain/blocks.js';
import { ICONS } from './icons.js';

const THEME_TOKEN_NAMES = Object.freeze([
  '--paper',
  '--canvas',
  '--card',
  '--subtle',
  '--ink',
  '--ink-2',
  '--ink-3',
  '--border',
  '--rule',
  '--vermilion',
  '--vermilion-wash',
  '--pine',
  '--pine-wash',
  '--sans',
  '--serif',
  '--mono'
]);

export function readCurrentThemeVars() {
  const fallback =
    '--paper:#f6f3ec;--card:#fdfcf9;--ink:#1a1917;' +
    '--vermilion:#c44326;--pine:#2d6a4f;';
  const canRead =
    typeof globalThis.getComputedStyle === 'function' && globalThis.document;
  if (!canRead) {
    return fallback;
  }
  const style = globalThis.getComputedStyle(globalThis.document.body);
  return THEME_TOKEN_NAMES.map((name) => {
    const val = style.getPropertyValue(name).trim();
    return val ? `${name}:${val};` : '';
  }).join('');
}

export function buildSandboxedSrcdoc(
  blockId,
  rawHtml,
  { isolatedTheme = false } = {}
) {
  const vars = isolatedTheme ? '' : `:root{${readCurrentThemeVars()}}`;
  const safeIdLiteral = JSON.stringify(String(blockId ?? '')).replaceAll(
    '<',
    '\\u003c'
  );
  const bridge = `
<style>${vars}html,body{box-sizing:border-box;overflow-x:auto;}</style>
<script>
(function(){
  function ping(){
    var h = Math.max(120, document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 120);
    parent.postMessage({type:'pocket-canvas-height',id:${safeIdLiteral},height:h},'*');
  }
  window.addEventListener('load', ping);
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(ping).observe(document.documentElement);
  }
  setTimeout(ping, 60);
})();
</script>`;
  const src = String(rawHtml ?? '');
  if (/<\/head>/i.test(src)) {
    return src.replace(/<\/head>/i, () => `${bridge}</head>`);
  }
  return (
    `<!doctype html><html><head><meta charset="utf-8">${bridge}</head>` +
    `<body>${src}</body></html>`
  );
}

export function renderHtmlCanvasBlock(blk, { isRaw, isFull }) {
  const title = blk.props?.title || 'HTML 交互画板';
  const width = safeWidth(blk.width, 'wide');
  const bid = escapeHtml(blk.id);
  const rawHtml = blk.content || '';
  const srcdoc = buildSandboxedSrcdoc(blk.id, rawHtml, {
    isolatedTheme: Boolean(blk.props?.isolated_theme)
  });
  const bodyHtml = isRaw
    ? `<textarea class="canvas-source-editor" data-canvas-src="${bid}" rows="10">${escapeHtml(rawHtml)}</textarea>`
    : `<iframe class="canvas-iframe" data-canvas-frame="${bid}" sandbox="allow-scripts" title="${escapeHtml(title)}" srcdoc="${escapeHtml(srcdoc)}"></iframe>`;
  const cap = blk.caption
    ? `<figcaption class="blk-caption">${escapeHtml(blk.caption)}</figcaption>`
    : '';
  return `
<figure class="blk-canvas-card width-${width}${isFull ? ' is-fullscreen' : ''}" data-block-id="${bid}">
  <div class="canvas-bar no-print">
    <span class="canvas-title">${escapeHtml(title)}</span>
    <span class="canvas-meta">HTML SANDBOX · ${escapeHtml(width.toUpperCase())}</span>
    <div class="canvas-actions">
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

export function bindCanvasHeightListener() {
  if (typeof globalThis.addEventListener !== 'function') {
    return;
  }
  globalThis.addEventListener('message', (event) => {
    const data = event.data;
    if (!data || data.type !== 'pocket-canvas-height') {
      return;
    }
    if (!Number.isFinite(data.height)) {
      return;
    }
    const frames =
      globalThis.document?.querySelectorAll('iframe[data-canvas-frame]') || [];
    const targetId = String(data.id ?? '');
    for (const frame of frames) {
      if (
        frame.contentWindow === event.source &&
        frame.dataset.canvasFrame === targetId
      ) {
        const clamped = Math.max(
          120,
          Math.min(1800, Math.ceil(data.height) + 4)
        );
        frame.style.height = `${clamped}px`;
        return;
      }
    }
  });
}
