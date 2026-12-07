import {
  escapeHtml,
  renderInlineMarkdown,
  safeWidth
} from '../domain/blocks.js';
import { renderLatexHtml, renderMermaidSvg } from '../domain/math-diagram.js';
import { buildCalendarDeepLink } from '../state/cloud-client.js';
import { renderHtmlCanvasBlock } from './canvas-html.js';
import { ICONS } from './icons.js';
import { renderWhiteboardBlock } from './whiteboard.js';

const VALID_TONES = new Set(['note', 'tip', 'important', 'warning', 'accent']);
const SAFE_MEDIA_SRC = new RegExp(
  '^(data:(image/(png|jpeg|webp|gif)|' +
    'audio/[a-z0-9.+-]+(?:;[a-z0-9._-]+=[a-z0-9.,_-]+)*);base64,|https://)',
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

const READ_RENDERERS = Object.freeze({
  heading(blk) {
    const lvl = Math.max(1, Math.min(3, Number(blk.props?.level) || 1));
    const bid = escapeHtml(blk.id);
    return `<h${lvl} class="blk-h${lvl}" data-focus-block="${bid}">${renderInlineMarkdown(blk.text)}</h${lvl}>`;
  },
  quote(blk) {
    return `<blockquote class="blk-quote" data-focus-block="${escapeHtml(blk.id)}">${renderInlineMarkdown(blk.text)}</blockquote>`;
  },
  callout(blk) {
    const tone = VALID_TONES.has(blk.props?.tone) ? blk.props.tone : 'note';
    return `<aside class="blk-callout tone-${tone}" data-focus-block="${escapeHtml(blk.id)}">${renderInlineMarkdown(blk.text)}</aside>`;
  },
  code(blk) {
    const lang = escapeHtml(blk.props?.lang || 'text');
    return `<pre class="blk-code width-outset" data-focus-block="${escapeHtml(blk.id)}"><span class="code-lang">${lang}</span><code>${escapeHtml(blk.text)}</code></pre>`;
  },
  math(blk) {
    return `<figure class="blk-math" data-focus-block="${escapeHtml(blk.id)}"><div class="math-display">${renderLatexHtml(blk.text)}</div>${figCaption(blk)}</figure>`;
  },
  diagram(blk) {
    const w = safeWidth(blk.width, 'outset');
    return `<figure class="blk-diagram-card width-${w}" data-focus-block="${escapeHtml(blk.id)}">${renderMermaidSvg(blk.content)}${figCaption(blk)}</figure>`;
  },
  'entry_stamp': (blk) => {
    const time = escapeHtml(blk.props?.time || '');
    const author = escapeHtml(blk.props?.author || 'me');
    const cls = author.startsWith('@') ? ' is-agent' : '';
    return `<div class="blk-entry" data-focus-block="${escapeHtml(blk.id)}"><span class="entry-time">${time}</span><span class="entry-author${cls}">${author}</span><div class="entry-body">${renderInlineMarkdown(blk.text)}</div></div>`;
  },
  'pocket_ref': (blk) => {
    const kind = blk.props?.entity_kind || 'event';
    const eid = String(blk.props?.entity_id || '');
    const meta = escapeHtml(blk.props?.meta || blk.props?.status || 'SYNCED');
    if (kind === 'note' && eid) {
      return `<button type="button" class="blk-pocket-ref" data-open-note="${escapeHtml(eid)}"><span class="ref-dot"></span><span class="ref-title">${escapeHtml(blk.text)}</span><span class="ref-meta">${meta}</span></button>`;
    }
    const href = escapeHtml(buildCalendarDeepLink(kind, eid));
    return `<a class="blk-pocket-ref" href="${href}" data-cal-link="${escapeHtml(eid)}"><span class="ref-dot"></span><span class="ref-title">${escapeHtml(blk.text)}</span><span class="ref-meta">${meta}</span></a>`;
  },
  media(blk) {
    const bid = escapeHtml(blk.id);
    const src = safeMediaSrc(blk.props?.src);
    if (blk.props?.kind === 'image' && src) {
      const w = safeWidth(blk.width, 'outset');
      return `<figure class="blk-media-img width-${w}" data-focus-block="${bid}"><img src="${src}" alt="${escapeHtml(blk.text || 'image')}">${figCaption(blk)}</figure>`;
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
  list(blk) {
    const items = String(blk.text || '')
      .split('\n')
      .map((ln) => {
        const clean = ln.replace(/^\s*[-*+]\s*/, '');
        return `<li>${renderInlineMarkdown(clean)}</li>`;
      })
      .join('');
    return `<ul class="blk-list" data-focus-block="${escapeHtml(blk.id)}">${items}</ul>`;
  }
});

function renderBlockContent(blk, store) {
  if (blk.kind === 'html_canvas') {
    return renderHtmlCanvasBlock(blk, {
      isRaw: store.ui.rawBlockIds.has(blk.id),
      isFull: store.ui.fullscreenBlockId === blk.id
    });
  }
  if (blk.kind === 'whiteboard') {
    return renderWhiteboardBlock(blk, {
      isFull: store.ui.fullscreenBlockId === blk.id
    });
  }
  if (store.ui.editingBlockId === blk.id) {
    const raw = blk.kind === 'diagram' ? blk.content || '' : blk.text || '';
    const rows = Math.max(2, raw.split('\n').length + 1);
    return `<textarea class="typora-input" data-edit-block="${escapeHtml(blk.id)}" rows="${rows}">${escapeHtml(raw)}</textarea>`;
  }
  const fn = READ_RENDERERS[blk.kind];
  if (fn) {
    return fn(blk);
  }
  return `<p class="blk-p" data-focus-block="${escapeHtml(blk.id)}">${renderInlineMarkdown(blk.text)}</p>`;
}

function renderCalendarStrip(store) {
  const events = store.state.calendarEvents || [];
  if (events.length === 0) {
    return '';
  }
  const chips = events
    .map((ev) => {
      const targetAttr = ev.note_id
        ? `data-open-note="${escapeHtml(ev.note_id)}"`
        : `data-new-event-note="${escapeHtml(ev.title || '会议纪要')}"`;
      return `<button type="button" class="cal-pulse-chip" ${targetAttr}><span class="mono-num">${escapeHtml(ev.start_hhmm || '')}</span> ${escapeHtml(ev.title || '')}</button>`;
    })
    .join('');
  return `<details class="cal-pulse-strip" open><summary>今日日程脉络 · ${events.length} 场</summary><div class="cal-pulse-row">${chips}</div></details>`;
}

function renderProposalBanner(note, store) {
  const openProps = (store.state.proposals || []).filter(
    (p) => p.note_id === note.note_id && p.status === 'open'
  );
  if (openProps.length === 0) {
    return '';
  }
  const first = openProps[0];
  const pid = escapeHtml(first.proposal_id);
  return `<div class="proposal-banner no-print"><span class="banner-dot"></span><span class="banner-text"><strong>${escapeHtml(first.author)}</strong> 提交了待审提案：${escapeHtml(first.message)}</span><button type="button" class="mini-btn accent" data-merge-proposal="${pid}">一键采纳</button><button type="button" class="mini-btn" data-open-drawer="proposals">查看 Diff</button><button type="button" class="mini-btn" data-discard-proposal="${pid}">忽略</button></div>`;
}

function countOpenCommentsByBlock(noteId, comments) {
  const map = new Map();
  for (const c of comments || []) {
    if (c.note_id === noteId && c.status === 'open' && c.block_id) {
      map.set(c.block_id, (map.get(c.block_id) || 0) + 1);
    }
  }
  return map;
}

const POLICY_BADGES = Object.freeze({
  review: '<span class="policy-tag">需审阅</span>',
  locked: '<span class="policy-tag">已锁定</span>'
});

function renderReferencesFooter(note) {
  const refs = (note.blocks || []).filter((b) => b.kind === 'pocket_ref');
  if (refs.length === 0) {
    return '';
  }
  const items = refs
    .map(
      (r, idx) =>
        `<li><span class="ref-idx">[${idx + 1}]</span> ${escapeHtml(r.text)} <code>${escapeHtml(r.props?.entity_id || '')}</code></li>`
    )
    .join('');
  return `<footer class="note-references"><div class="rail-kicker">REFERENCES &amp; LINKS</div><ol>${items}</ol></footer>`;
}

function renderBlockRow(blk, cmtCounts, store) {
  const bid = escapeHtml(blk.id);
  const cCount = cmtCounts.get(blk.id) || 0;
  const cBtn = cCount
    ? `<button type="button" class="blk-cmt-badge no-print" data-comment-block="${bid}">${ICONS.comment} ${cCount}</button>`
    : `<button type="button" class="blk-cmt-add no-print" data-comment-block="${bid}" title="批注">${ICONS.comment}</button>`;
  const extBtn =
    store.activeNote()?.kind === 'record' && blk.kind === 'entry_stamp'
      ? `<button type="button" class="blk-del" data-extract-block="${bid}" title="提升为文库文档">${ICONS.docs}</button>`
      : '';
  return (
    `<div class="blk-wrap" data-block-wrap="${bid}">` +
    `${renderBlockContent(blk, store)}` +
    `<div class="blk-toolbar no-print">${cBtn}${extBtn}` +
    `<button type="button" class="blk-del" data-delete-block="${bid}" title="删除">${ICONS.trash}</button>` +
    `</div></div>`
  );
}

function renderNoteHeader(note) {
  const headHash = (note.head_commit_id || 'init').slice(0, 8);
  const policyBadge = POLICY_BADGES[note.write_policy] || '';
  const tagsHtml = (note.tags || [])
    .map((t) => `<span class="meta-tag">#${escapeHtml(t)}</span>`)
    .join('');
  const label =
    note.kind === 'record' ? 'RECORD' : escapeHtml(note.collection || 'DOC');
  const count = (note.commits || []).length;
  return `
  <header class="note-header">
    <h1 class="note-title" contenteditable="true" data-note-title="${escapeHtml(note.note_id)}">${escapeHtml(note.title)}</h1>
    <div class="note-meta-line">
      <span>${label}</span>
      <span>·</span>
      <button type="button" class="meta-link" data-open-drawer="history">commit ${escapeHtml(headHash)} (${count})</button>
      ${policyBadge}
      ${tagsHtml}
    </div>
  </header>`;
}

export function renderArticle(store) {
  const note = store.activeNote();
  if (!note) {
    return '<div class="empty-state">暂无文档，点击右上角新建。</div>';
  }
  const cmtCounts = countOpenCommentsByBlock(
    note.note_id,
    store.state.comments
  );
  const blocksHtml = (note.blocks || [])
    .map((blk) => renderBlockRow(blk, cmtCounts, store))
    .join('');
  const abstractHtml = note.summary
    ? `<div class="note-abstract"><span class="abstract-kicker">ABSTRACT</span><p>${escapeHtml(note.summary)}</p></div>`
    : '';
  const pulseHtml = note.kind === 'record' ? renderCalendarStrip(store) : '';

  return `
<article class="note-article" data-numbered="${store.prefs.numbered ? 'on' : 'off'}">
  ${renderProposalBanner(note, store)}
  ${pulseHtml}
  ${renderNoteHeader(note)}
  ${abstractHtml}
  <div class="note-blocks">${blocksHtml}</div>
  ${renderReferencesFooter(note)}
  <div class="insert-strip no-print">
    <button type="button" class="mini-btn" data-insert-kind="paragraph">+ 段落</button>
    <button type="button" class="mini-btn" data-insert-kind="math">+ 公式</button>
    <button type="button" class="mini-btn" data-insert-kind="diagram">+ Mermaid</button>
    <button type="button" class="mini-btn" data-insert-kind="html_canvas">+ HTML 画板</button>
    <button type="button" class="mini-btn" data-insert-kind="whiteboard">+ 自由白板</button>
  </div>
</article>`;
}

export function renderQuickRecordBar(store) {
  const note = store.activeNote();
  const placeholder =
    note?.kind === 'record'
      ? '记一笔...（回车追加时间戳块 · # 标题 · $$公式$$ · @agent）'
      : '快速追加段落到当前文档...';
  return `
<form class="quick-record-bar no-print" id="quick-record-form">
  <input id="quick-record-input" type="text" autocomplete="off" placeholder="${placeholder}">
  <button type="button" class="icon-btn" id="voice-capture-btn" title="语音速记">${ICONS.mic}</button>
  <button type="submit" class="primary-btn">记入</button>
</form>`;
}
