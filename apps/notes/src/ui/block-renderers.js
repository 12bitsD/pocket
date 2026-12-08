import {
  buildCalendarDeepLink,
  escapeHtml,
  renderInlineMarkdown,
  safeWidth
} from '../domain/blocks.js';
import { renderLatexHtml, renderMermaidSvg } from '../domain/math-diagram.js';
import { ICONS } from './icons.js';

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

function figCaption(blk) {
  return blk.caption
    ? `<figcaption class="blk-caption">${escapeHtml(blk.caption)}</figcaption>`
    : '';
}

export function highlightInline(rawText, quotes) {
  let html = renderInlineMarkdown(rawText);
  for (const q of quotes || []) {
    const escaped = escapeHtml(q);
    if (escaped && html.includes(escaped)) {
      html = html.replace(escaped, `<mark class="quote-hl">${escaped}</mark>`);
    }
  }
  return html;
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
  const items = lines
    .map((ln) => {
      const clean = ln.replace(/^\s*(?:[-*+]|\d+\.)\s*/, '');
      return `<li>${renderInlineMarkdown(clean)}</li>`;
    })
    .join('');
  return `<${tag} class="blk-list" data-focus-block="${bid}">${items}</${tag}>`;
}

function renderTableBlock(blk) {
  const bid = escapeHtml(blk.id);
  const lines = String(blk.text || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const rows = lines
    .filter((ln) => !/^\|?[\s:-]+\|[\s|:-]*$/.test(ln))
    .map((ln) =>
      ln.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim())
    );
  if (rows.length === 0) {
    return `<p class="blk-p" data-focus-block="${bid}">${renderInlineMarkdown(blk.text)}</p>`;
  }
  const head = rows[0]
    .map((c) => `<th>${renderInlineMarkdown(c)}</th>`)
    .join('');
  const body = rows
    .slice(1)
    .map(
      (r) =>
        `<tr>${r.map((c) => `<td>${renderInlineMarkdown(c)}</td>`).join('')}</tr>`
    )
    .join('');
  return (
    `<div class="blk-table-wrap" data-focus-block="${bid}">` +
    `<table class="blk-table"><thead><tr>${head}</tr></thead>` +
    `<tbody>${body}</tbody></table></div>`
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
      `<div class="blk-code-card width-outset" data-focus-block="${bid}">` +
      `<div class="code-head no-print"><span class="code-lang">${lang}</span>` +
      `<button type="button" class="code-copy" data-copy-code="${bid}" aria-label="复制代码">复制</button></div>` +
      `<pre class="blk-code"><code>${escapeHtml(blk.text)}</code></pre></div>`
    );
  },
  math(blk) {
    return `<figure class="blk-math" data-focus-block="${escapeHtml(blk.id)}" role="math" aria-label="${escapeHtml(blk.text)}"><div class="math-display">${renderLatexHtml(blk.text)}</div>${figCaption(blk)}</figure>`;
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
      `</div></div>${renderMermaidSvg(blk.content, blk.id)}${figCaption(blk)}</figure>`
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
    const bid = escapeHtml(blk.id);
    const src = safeMediaSrc(blk.props?.src);
    if (blk.props?.kind === 'image') {
      const w = safeWidth(blk.width, 'outset');
      const img = src
        ? `<img src="${src}" alt="${escapeHtml(blk.text || 'image')}" loading="lazy">`
        : '<p class="muted-note" style="padding:12px">图片资源暂不可用</p>';
      return `<figure class="blk-media-img width-${w}" data-focus-block="${bid}">${img}${figCaption(blk)}</figure>`;
    }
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
