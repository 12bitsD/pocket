import { blockWidth, escapeHtml } from '../domain/blocks.js';
import { localIsoDate } from '../domain/events-view.js';
import { computeMeasureEm, figureCategory } from '../domain/typography.js';
import { READ_RENDERERS, highlightInline } from './block-renderers.js';
import { renderHtmlCanvasBlock } from './canvas-html.js';
import { renderEventsCard } from './events-block.js';
import { ICONS } from './icons.js';

const PLACEHOLDERS = Object.freeze({
  paragraph: '输入正文，键入 / 插入内容块，@ 关联日程或 Agent…',
  heading: '输入标题…',
  quote: '输入引文或摘录…',
  callout: '记录关键结论或提示…',
  code: '粘贴或编写代码…',
  math: '输入 LaTeX 公式，例如 E = mc^2',
  list: '输入列表项…'
});

function renderEditingTextarea(blk, store) {
  const raw = blk.kind === 'diagram' ? blk.content || '' : blk.text || '';
  const rows = Math.max(1, raw.split('\n').length);
  const nid = escapeHtml(store.activeNote()?.note_id || '');
  const ph = PLACEHOLDERS[blk.kind] || '输入内容…';
  const lvl = blk.kind === 'heading' ? ` is-h${blk.props?.level || 1}` : '';
  const ta =
    `<textarea class="typora-input is-${escapeHtml(blk.kind)}${lvl}" ` +
    `data-edit-block="${escapeHtml(blk.id)}" data-edit-note="${nid}" ` +
    `rows="${rows}" placeholder="${escapeHtml(ph)}" ` +
    `aria-label="编辑内容块">${escapeHtml(raw)}</textarea>`;
  if (blk.kind === 'code') {
    const lang = escapeHtml(blk.props?.lang || 'text');
    const head =
      `<div class="code-head no-print"><span class="code-lang">${lang}</span>` +
      `<span class="code-lang">编辑中</span></div>`;
    return `<div class="blk-code-card width-${blockWidth(blk)}">${head}${ta}</div>`;
  }
  return ta;
}

function renderEmbedBlock(blk, store) {
  const isFull = store.ui.fullscreenBlockId === blk.id;
  if (blk.kind === 'html_canvas' || blk.kind === 'whiteboard') {
    return renderHtmlCanvasBlock(blk, {
      isRaw: store.ui.rawBlockIds.has(blk.id),
      isFull: false
    });
  }
  if (blk.kind === 'events') {
    return renderEventsCard(blk, {
      events: store.state.calendarEvents || [],
      todayIso: store.state.today || localIsoDate(),
      now: new Date(),
      isCloud: Boolean(store.cloud.baseUrl),
      activeNoteId: store.activeNote()?.note_id
    });
  }
  return null;
}

function renderBlockContent(blk, store, { locked, quotes }) {
  const embed = renderEmbedBlock(blk, store);
  if (embed) {
    return embed;
  }
  if (!locked && store.ui.editingBlockId === blk.id) {
    return renderEditingTextarea(blk, store);
  }
  const fn = READ_RENDERERS[blk.kind];
  if (fn) {
    return fn(blk, {
      locked,
      quotes,
      isFull: store.ui.fullscreenBlockId === blk.id
    });
  }
  const bid = escapeHtml(blk.id);
  const emptyCls = blk.text ? '' : ' is-empty';
  const ph = emptyCls
    ? ` data-placeholder="${escapeHtml(PLACEHOLDERS.paragraph)}"`
    : '';
  return `<p class="blk-p${emptyCls}" data-focus-block="${bid}"${ph}>${highlightInline(blk.text, quotes)}</p>`;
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
  const extra = openProps.length > 1 ? `（共 ${openProps.length} 条待审）` : '';
  return (
    `<div class="proposal-banner no-print"><span class="banner-dot"></span>` +
    `<span class="banner-text"><strong>${escapeHtml(first.author)}</strong> 提交了待审提案${extra}：${escapeHtml(first.message)}</span>` +
    `<button type="button" class="mini-btn accent" data-merge-proposal="${pid}">一键采纳</button>` +
    `<button type="button" class="mini-btn" data-open-drawer="proposals">查看 Diff</button>` +
    `<button type="button" class="mini-btn" data-discard-proposal="${pid}">忽略</button></div>`
  );
}

function pushCommentQuote(quotes, c) {
  if (!c.quote_exact) {
    return;
  }
  const arr = quotes.get(c.block_id) || [];
  arr.push({
    exact: c.quote_exact,
    prefix: c.quote_prefix || '',
    suffix: c.quote_suffix || ''
  });
  quotes.set(c.block_id, arr);
}

export function collectBlockCommentsMeta(noteId, comments) {
  const counts = new Map();
  const quotes = new Map();
  for (const c of comments || []) {
    const match = c.note_id === noteId && c.status === 'open' && c.block_id;
    if (!match) {
      continue;
    }
    counts.set(c.block_id, (counts.get(c.block_id) || 0) + 1);
    pushCommentQuote(quotes, c);
  }
  return { counts, quotes };
}

const POLICY_BADGES = Object.freeze({
  review: '<span class="policy-tag">需审阅</span>',
  locked: '<span class="policy-tag">已锁定 · 只读</span>'
});

function renderReferencesFooter(note) {
  const refs = (note.blocks || []).filter((b) => b.kind === 'pocket_ref');
  if (refs.length === 0) {
    return '';
  }
  const items = refs
    .map(
      (r, idx) =>
        `<li><button type="button" class="ref-jump" data-jump-block="${escapeHtml(r.id)}"><span class="ref-idx">[${idx + 1}]</span> ${escapeHtml(r.text)} <code>${escapeHtml(r.props?.entity_id || '')}</code></button></li>`
    )
    .join('');
  return `<footer class="note-references"><div class="rail-kicker">引用与关联</div><ol>${items}</ol></footer>`;
}

const ROW_ATTRS = Object.freeze({
  heading: (blk) =>
    ` data-level="${Number(blk.props?.level) || 1}" data-tone=""`,
  callout: (blk) =>
    ` data-level="" data-tone="${escapeHtml(blk.props?.tone || 'note')}"`
});

function blockRowAttrs(blk) {
  const kind = escapeHtml(blk.kind || 'paragraph');
  const extra = ROW_ATTRS[blk.kind]?.(blk) || ' data-level="" data-tone=""';
  const cat = figureCategory(blk);
  const meta = ` data-width="${blockWidth(blk)}" data-count="${cat}"`;
  return ` data-kind="${kind}"${meta}${extra}`;
}

export function renderBlockRow(blk, meta, store, locked) {
  const bid = escapeHtml(blk.id);
  const cCount = meta.counts.get(blk.id) || 0;
  const cBtn = cCount
    ? `<button type="button" class="blk-cmt-badge no-print" data-comment-block="${bid}" aria-label="查看 ${cCount} 条批注">${ICONS.comment} ${cCount}</button>`
    : `<button type="button" class="blk-cmt-add no-print" data-comment-block="${bid}" title="批注" aria-label="添加批注">${ICONS.comment}</button>`;
  const extBtn =
    !locked && store.activeNote()?.kind === 'record'
      ? `<button type="button" class="blk-del" data-extract-block="${bid}" title="提炼为 Paper" aria-label="提炼为 Paper">${ICONS.docs}</button>`
      : '';
  const delBtn = locked
    ? ''
    : `<button type="button" class="blk-del" data-delete-block="${bid}" title="删除" aria-label="删除内容块">${ICONS.trash}</button>`;
  const cls = cCount ? 'blk-wrap has-comments' : 'blk-wrap';
  const editing = store.ui.editingBlockId === blk.id ? ' is-editing' : '';
  const quotes = meta.quotes.get(blk.id);
  return (
    `<div class="${cls}${editing}" data-block-wrap="${bid}"${blockRowAttrs(blk)}>` +
    `${renderBlockContent(blk, store, { locked, quotes })}` +
    `<div class="blk-toolbar no-print">${cBtn}${extBtn}${delBtn}</div></div>`
  );
}

function renderNoteTags(note, locked, store) {
  const nid = escapeHtml(note.note_id);
  const tags = (note.tags || [])
    .map((t) => `<span class="meta-tag">#${escapeHtml(t)}</span>`)
    .join('');
  if (store.ui.tagEditNoteId === note.note_id) {
    const cur = escapeHtml((note.tags || []).join(', '));
    return (
      `${tags}<input class="inline-tag-input" data-tag-input="${nid}" ` +
      `value="${cur}" placeholder="输入标签，逗号分隔，回车保存" ` +
      `aria-label="编辑标签">`
    );
  }
  const addBtn = locked
    ? ''
    : `<button type="button" class="meta-add-tag no-print" data-add-tag="${nid}" title="添加标签">+ 标签</button>`;
  return `${tags}${addBtn}`;
}

function renderNoteHeader(note, locked, store) {
  const headHash = (note.head_commit_id || 'init').slice(0, 8);
  const policyBadge = POLICY_BADGES[note.write_policy] || '';
  const isDoc = note.kind === 'doc';
  const label = isDoc ? escapeHtml(note.collection || 'Paper') : '日常记录';
  const count = (note.commits || []).length;
  const verLabel = count ? `v${count} · ${headHash}` : '本地草稿';
  const editAttr = locked
    ? 'contenteditable="false"'
    : 'contenteditable="true"';
  const backBtn = isDoc
    ? `<button type="button" class="note-back-btn no-print" data-papers-home>${ICONS.back}<span>Papers</span></button>`
    : '';
  return `
  <header class="note-header">
    ${backBtn}
    <div class="note-breadcrumb"><span>${label}</span><span class="crumb-sep">/</span><button type="button" class="meta-link" data-open-drawer="history" title="查看版本历史">${escapeHtml(verLabel)}</button>${policyBadge}</div>
    <h1 class="note-title" ${editAttr} data-note-title="${escapeHtml(note.note_id)}" data-placeholder="无标题 Paper">${escapeHtml(note.title)}</h1>
    <div class="note-meta-line">${renderNoteTags(note, locked, store)}</div>
  </header>`;
}

export function renderArticle(store) {
  const note = store.activeNote();
  if (!note) {
    return '<div class="empty-state">选择或新建一篇 Paper 开始写作。</div>';
  }
  const locked = note.write_policy === 'locked';
  const meta = collectBlockCommentsMeta(note.note_id, store.state.comments);
  const blocksHtml = (note.blocks || [])
    .map((blk) => renderBlockRow(blk, meta, store, locked))
    .join('');
  const abstractHtml = note.summary
    ? `<div class="note-abstract"><span class="abstract-kicker">摘要</span><p>${escapeHtml(note.summary)}</p></div>`
    : '';
  const tail = locked
    ? ''
    : '<div class="note-surface-tail no-print" data-surface-tail aria-hidden="true"></div>';
  const measureEm = computeMeasureEm(note.blocks || [], store.prefs);
  const numbered = store.prefs.numbered ? 'on' : 'off';
  return `
<article class="note-article" data-numbered="${numbered}" style="--note-measure-em: ${measureEm}">
  ${renderProposalBanner(note, store)}
  ${renderNoteHeader(note, locked, store)}
  ${abstractHtml}
  <div class="note-blocks">${blocksHtml}</div>
  ${renderReferencesFooter(note)}
  ${tail}
</article>`;
}

function renderMediaDock(store) {
  const recCls = store.ui.isRecording ? ' is-recording' : '';
  const recLabel = store.ui.isRecording ? '停止录音' : '语音速记';
  return (
    `<div class="media-dock no-print" role="toolbar" aria-label="媒体插入">` +
    `<button type="button" class="dock-btn" data-upload-image title="上传图片">${ICONS.image}<span>图片</span></button>` +
    `<button type="button" class="dock-btn${recCls}" id="voice-capture-btn" title="${recLabel}" aria-label="${recLabel}" aria-pressed="${Boolean(store.ui.isRecording)}">${ICONS.mic}<span>${store.ui.isRecording ? '停止' : '录音'}</span></button>` +
    `</div>`
  );
}

export function renderQuickRecordBar(store) {
  const note = store.activeNote();
  if (note?.write_policy === 'locked') {
    return '';
  }
  if (store.state.space === 'doc') {
    return store.ui.view === 'editor' ? renderMediaDock(store) : '';
  }
  const recCls = store.ui.isRecording ? ' is-recording' : '';
  const recLabel = store.ui.isRecording ? '停止录音' : '语音速记';
  return (
    `<form class="quick-record-bar no-print" id="quick-record-form">` +
    `<textarea id="quick-record-input" rows="1" autocomplete="off" aria-label="记一笔" placeholder="记一笔… Enter 记入，Shift+Enter 换行，/ 或 @ 唤起"></textarea>` +
    `<button type="button" class="icon-btn" data-upload-image title="上传图片" aria-label="上传图片">${ICONS.image}</button>` +
    `<button type="button" class="icon-btn rec-btn${recCls}" id="voice-capture-btn" title="${recLabel}" aria-label="${recLabel}" aria-pressed="${Boolean(store.ui.isRecording)}">${ICONS.mic}</button>` +
    `<button type="submit" class="primary-btn" aria-label="记入">${ICONS.send}<span class="send-label">记入</span></button>` +
    `</form>`
  );
}
