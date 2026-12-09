import {
  blockWidth,
  buildCalendarDeepLink,
  escapeHtml,
  renderInlineMarkdown,
  safeWidth
} from '../domain/blocks.js';
import { splitTableRow } from '../domain/table-cells.js';
import { renderMermaidSvg } from '../domain/math-diagram.js';
import { mathEngine } from '../domain/math-engine.js';
import { detectNumericColumns } from '../domain/typography.js';
import { ICONS } from './icons.js';
import { computeImageBox } from './image-layout.js';

const VALID_TONES = new Set([
  'note', 'tip', 'important', 'warning', 'caution', 'accent', 'ok'
]);
const SAFE_MEDIA_SRC = new RegExp(
  '^(data:(image/(png|jpeg|webp|gif)|' +
    'audio/[a-z0-9.+-]+(?:;[a-z0-9._-]+=[a-z0-9.,_-]+)*);base64,|' +
    'https://|http://(?:localhost|127\\.0\\.0\\.1)(?::\\d+)?/|/v1/assets/)',
  'i'
);

function safeMediaSrc(raw) {
  const val = String(raw ?? '').trim();
  return SAFE_MEDIA_SRC.test(val) ? escapeHtml(val) : '';
}

const LEGACY_CAPTION_PREFIX_RE =
  /^(?:Fig\.?|图|Table|表|Eq\.?|式)(?:\s*\d+(?:\.\d+)*\s*[·.\-—:：]|\s+[·:：])\s*/i;

export function cleanCaptionText(raw) {
  return String(raw || '').replace(LEGACY_CAPTION_PREFIX_RE, '').trim();
}

function figCaption(blk, extraClass = '') {
  const text = cleanCaptionText(blk.caption);
  return text
    ? `<figcaption class="blk-caption${extraClass}">${escapeHtml(text)}</figcaption>`
    : '';
}

export function highlightInline(rawText) {
  return renderInlineMarkdown(rawText);
}

function renderTaskList(rawLines, bid, locked) {
  const rows = rawLines
    .map((ln, idx) => {
      if (!ln.trim()) {
        return '';
      }
      const m = /^\s*[-*+]\s+\[([ xX])\]\s*(.*)$/.exec(ln);
      const done = m ? m[1].toLowerCase() === 'x' : false;
      const body = m ? m[2] : ln.replace(/^\s*[-*+]\s*/, '');
      const dis = locked ? ' disabled' : '';
      return (
        `<li class="task-row${done ? ' is-done' : ''}">` +
        `<input type="checkbox" class="task-check" ` +
        `data-toggle-task="${bid}" data-task-line="${idx}"` +
        `${done ? ' checked' : ''}${dis} ` +
        `aria-label="切换任务状态"><span data-focus-block="${bid}">` +
        `${renderInlineMarkdown(body)}</span></li>`
      );
    })
    .join('');
  return `<ul class="blk-list is-task">${rows}</ul>`;
}

function renderListBlock(blk, locked) {
  const bid = escapeHtml(blk.id);
  const rawLines = String(blk.text || '').split('\n');
  const lines = rawLines.filter((ln) => ln.trim());
  if (lines.some((ln) => /^\s*[-*+]\s+\[[ xX]\]\s+/.test(ln))) {
    return renderTaskList(rawLines, bid, locked);
  }
  const ordered =
    lines.length > 0 && lines.every((ln) => /^\s*\d+\.\s+/.test(ln));
  const tag = ordered ? 'ol' : 'ul';
  const firstNum = ordered ? Number.parseInt(lines[0], 10) : 1;
  const start = ordered && firstNum > 1 ? ` start="${firstNum}"` : '';
  const items = lines
    .map((ln) => {
      const clean = ln.replace(/^\s*(?:[-*+]|\d+\.)\s*/, '');
      return `<li>${renderInlineMarkdown(clean)}</li>`;
    })
    .join('');
  return (
    `<${tag} class="blk-list"${start} data-focus-block="${bid}">${items}</${tag}>`
  );
}

const TABLE_SEP_RE = /^\|?[\s:-]+\|[\s|:-]*$/;

function parseTableAlignRow(line) {
  if (!line || !TABLE_SEP_RE.test(line)) {
    return [];
  }
  return splitTableRow(line).map((cell) => {
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    if (left && right) {
      return 'center';
    }
    if (right) {
      return 'right';
    }
    return left ? 'left' : '';
  });
}

function renderTableCell(tag, content, align, idx) {
  const cls = align === 'right' ? ' class="num-col"' : '';
  const style = align ? ` style="text-align:${align}"` : '';
  const scope = tag === 'th' ? ' scope="col"' : '';
  const html = renderInlineMarkdown(content || '');
  return `<${tag}${cls}${style}${scope} data-col="${idx}">${html}</${tag}>`;
}

function padRow(row, cols) {
  return Array.from({ length: cols }, (_, i) => row[i] ?? '');
}

function renderTableBlock(blk) {
  const bid = escapeHtml(blk.id);
  const lines = String(blk.text || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const hasSepRow = lines.length > 1 && TABLE_SEP_RE.test(lines[1]);
  const rawRows = lines
    .filter((_ln, idx) => !(hasSepRow && idx === 1))
    .map(splitTableRow);
  if (rawRows.length === 0) {
    return `<p class="blk-p" data-focus-block="${bid}">${renderInlineMarkdown(blk.text)}</p>`;
  }
  const cols = Math.max(...rawRows.map((r) => r.length));
  const rows = rawRows.map((r) => padRow(r, cols));
  const aligns = detectNumericColumns(rows, parseTableAlignRow(lines[1]));
  const head = rows[0]
    .map((c, i) => renderTableCell('th', c, aligns[i], i))
    .join('');
  const body = rows
    .slice(1)
    .map((r) => `<tr>${r.map((c, i) => renderTableCell('td', c, aligns[i], i)).join('')}</tr>`)
    .join('');
  return (
    `<figure class="blk-table-fig width-${blockWidth(blk)}">` +
    `${figCaption(blk, ' tbl-caption')}` +
    `<div class="blk-table-wrap" data-focus-block="${bid}" tabindex="0" role="region" aria-label="数据表格">` +
    `<table class="blk-table"><thead><tr>${head}</tr></thead>` +
    `<tbody>${body}</tbody></table></div></figure>`
  );
}

function renderImageTag(blk, box) {
  const src = safeMediaSrc(blk.props?.src);
  if (!src) {
    return '<p class="muted-note" style="padding:12px">图片资源暂不可用</p>';
  }
  const boxStyle = box.aspect
    ? ` style="aspect-ratio:${box.aspect};max-width:min(100%,${box.logicalWidth}px)"`
    : '';
  const tallCls = box.isTall ? ' is-tall' : '';
  const alt = escapeHtml(blk.text || 'image');
  return (
    `<img src="${src}" alt="${alt}" class="blk-img${tallCls}"${boxStyle} ` +
    'loading="lazy" decoding="async">'
  );
}

function renderImageMedia(blk) {
  const bid = escapeHtml(blk.id);
  const w = safeWidth(blk.width, 'outset');
  const box = computeImageBox(blk.props || {}, 720);
  const img = renderImageTag(blk, box);
  const tallBtn = box.isTall
    ? '<button type="button" class="tall-img-btn no-print" ' +
      'data-toggle-tall-img aria-expanded="false">展开完整长图</button>'
    : '';
  return (
    `<figure class="blk-media-img width-${w}" data-focus-block="${bid}">` +
    `${img}${tallBtn}${figCaption(blk)}</figure>`
  );
}

export const READ_RENDERERS = Object.freeze({
  heading(blk) {
    const lvl = Math.max(1, Math.min(3, Number(blk.props?.level) || 1));
    const bid = escapeHtml(blk.id);
    return `<h${lvl} class="blk-h${lvl}" data-focus-block="${bid}">${renderInlineMarkdown(blk.text)}</h${lvl}>`;
  },
  divider(blk) {
    return `<hr class="blk-divider" data-focus-block="${escapeHtml(blk.id)}">`;
  },
  quote(blk, ctx) {
    return `<blockquote class="blk-quote" data-focus-block="${escapeHtml(blk.id)}">${highlightInline(blk.text, ctx.quotes)}</blockquote>`;
  },
  callout(blk, ctx) {
    const tone = VALID_TONES.has(blk.props?.tone) ? blk.props.tone : 'note';
    return `<aside class="blk-callout tone-${tone}" data-focus-block="${escapeHtml(blk.id)}">${highlightInline(blk.text, ctx.quotes)}</aside>`;
  },
  code(blk) {
    const lang = escapeHtml(blk.props?.lang || 'text');
    const bid = escapeHtml(blk.id);
    return (
      `<div class="blk-code-card width-${blockWidth(blk)}" data-focus-block="${bid}">` +
      `<div class="code-head no-print"><span class="code-lang">${lang}</span>` +
      `<button type="button" class="code-copy" data-copy-code="${bid}" aria-label="复制代码">复制</button></div>` +
      `<pre class="blk-code"><code>${escapeHtml(blk.text)}</code></pre></div>`
    );
  },
  math(blk) {
    const bid = escapeHtml(blk.id);
    const tex = escapeHtml(blk.text);
    const html = mathEngine.render(blk.text, { displayMode: true });
    return (
      `<figure class="blk-math" data-focus-block="${bid}" data-tex="${tex}" ` +
      `role="math" aria-label="${tex}">` +
      `<div class="math-viewport"><div class="math-track">` +
      `<span class="math-tag-spacer" aria-hidden="true"></span>` +
      `<div class="math-display">${html}</div>` +
      `<span class="math-tag" aria-hidden="true"></span>` +
      `</div></div>${figCaption(blk)}</figure>`
    );
  },
  diagram(blk, ctx) {
    const bid = escapeHtml(blk.id);
    const w = safeWidth(blk.width, 'outset');
    const title = escapeHtml(blk.props?.title || 'Mermaid 矢量图');
    const full = ctx.isFull ? ' is-fullscreen' : '';
    return (
      `<figure class="blk-diagram-card width-${w}${full}" data-block-id="${bid}">` +
      `<div class="canvas-bar no-print"><span class="canvas-title">${title}</span>` +
      `<span class="canvas-meta">矢量图表</span>` +
      `<div class="canvas-actions">` +
      `<button type="button" class="mini-btn" data-cycle-width="${bid}">画幅</button>` +
      `<button type="button" class="mini-btn" data-focus-block="${bid}">${ICONS.code} 源码</button>` +
      `<button type="button" class="mini-btn" data-toggle-full="${bid}" aria-label="全屏">${ICONS.expand}</button>` +
      `</div></div><div class="diagram-viewport">` +
      `${renderMermaidSvg(blk.content, blk.id)}</div>${figCaption(blk)}</figure>`
    );
  },
  'entry_stamp': (blk, ctx) => {
    const time = escapeHtml(blk.props?.time || '');
    const author = String(blk.props?.author || 'me');
    const chip = author.startsWith('@')
      ? `<span class="entry-agent">${escapeHtml(author)}</span>`
      : '';
    return (
      `<div class="blk-entry" data-focus-block="${escapeHtml(blk.id)}">` +
      `<div class="entry-body">${chip}${highlightInline(blk.text, ctx.quotes)}</div>` +
      `<span class="entry-whisper no-print" aria-hidden="true">${time}</span></div>`
    );
  },
  'pocket_ref': (blk) => {
    const kind = blk.props?.entity_kind || 'event';
    const eid = String(blk.props?.entity_id || '');
    const rawMeta = blk.props?.meta === '已提炼至文库'
      ? '已提炼至 Paper'
      : blk.props?.meta;
    const meta = escapeHtml(rawMeta || blk.props?.status || '已同步');
    if (kind === 'note' && eid) {
      return `<button type="button" class="blk-pocket-ref" data-open-note="${escapeHtml(eid)}"><span class="ref-dot"></span><span class="ref-title">${escapeHtml(blk.text)}</span><span class="ref-meta">${meta}</span></button>`;
    }
    const href = escapeHtml(buildCalendarDeepLink(kind, eid));
    return `<a class="blk-pocket-ref" href="${href}" data-cal-link="${escapeHtml(eid)}"><span class="ref-dot"></span><span class="ref-title">${escapeHtml(blk.text)}</span><span class="ref-meta">${meta}</span></a>`;
  },
  media(blk) {
    if (blk.props?.kind === 'image') {
      return renderImageMedia(blk);
    }
    const bid = escapeHtml(blk.id);
    const src = safeMediaSrc(blk.props?.src);
    const dur = escapeHtml(blk.props?.duration || '0:08');
    const audio = src
      ? `<audio class="voice-player" controls src="${src}"></audio>`
      : '';
    const txt = blk.text
      ? `<p class="voice-transcript" data-focus-block="${bid}">${renderInlineMarkdown(blk.text)}</p>`
      : '';
    return `<div class="blk-media"><span class="media-badge" data-focus-block="${bid}">${ICONS.mic} 语音记录 · ${dur}</span>${audio}${txt}</div>`;
  },
  list: (blk, ctx) => renderListBlock(blk, ctx.locked),
  table: (blk) => renderTableBlock(blk)
});
