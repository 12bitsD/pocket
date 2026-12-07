import { escapeHtml } from '../domain/blocks.js';
import { READ_RENDERERS, highlightInline } from './block-renderers.js';
import { renderHtmlCanvasBlock } from './canvas-html.js';
import { ICONS } from './icons.js';
import { renderWhiteboardBlock } from './whiteboard.js';

function renderBlockContent(blk, store, { locked, quotes }) {
  if (blk.kind === 'html_canvas') {
    return renderHtmlCanvasBlock(blk, {
      isRaw: store.ui.rawBlockIds.has(blk.id),
      isFull: store.ui.fullscreenBlockId === blk.id
    });
  }
  if (blk.kind === 'whiteboard') {
    return renderWhiteboardBlock(blk, {
      isFull: store.ui.fullscreenBlockId === blk.id,
      selectedNode: store.ui.selectedWbNode,
      renameTarget: store.ui.wbRenameTarget
    });
  }
  if (!locked && store.ui.editingBlockId === blk.id) {
    const raw = blk.kind === 'diagram' ? blk.content || '' : blk.text || '';
    const rows = Math.max(2, raw.split('\n').length + 1);
    const nid = escapeHtml(store.activeNote()?.note_id || '');
    return `<textarea class="typora-input" data-edit-block="${escapeHtml(blk.id)}" data-edit-note="${nid}" rows="${rows}" aria-label="编辑内容块">${escapeHtml(raw)}</textarea>`;
  }
  const fn = READ_RENDERERS[blk.kind];
  if (fn) {
    return fn(blk, {
      locked,
      quotes,
      isFull: store.ui.fullscreenBlockId === blk.id
    });
  }
  return `<p class="blk-p" data-focus-block="${escapeHtml(blk.id)}">${highlightInline(blk.text, quotes)}</p>`;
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
        : `data-new-event-note="${escapeHtml(ev.event_id || '')}" ` +
          `data-event-title="${escapeHtml(ev.title || '会议纪要')}"`;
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
  const extra = openProps.length > 1 ? `（共 ${openProps.length} 条待审）` : '';
  return `<div class="proposal-banner no-print"><span class="banner-dot"></span><span class="banner-text"><strong>${escapeHtml(first.author)}</strong> 提交了待审提案${extra}：${escapeHtml(first.message)}</span><button type="button" class="mini-btn accent" data-merge-proposal="${pid}">一键采纳</button><button type="button" class="mini-btn" data-open-drawer="proposals">查看 Diff</button><button type="button" class="mini-btn" data-discard-proposal="${pid}">忽略</button></div>`;
}

function collectBlockCommentsMeta(noteId, comments) {
  const counts = new Map();
  const quotes = new Map();
  for (const c of comments || []) {
    if (c.note_id === noteId && c.status === 'open' && c.block_id) {
      counts.set(c.block_id, (counts.get(c.block_id) || 0) + 1);
      if (c.quote_exact) {
        const arr = quotes.get(c.block_id) || [];
        arr.push(c.quote_exact);
        quotes.set(c.block_id, arr);
      }
    }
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
  return `<footer class="note-references"><div class="rail-kicker">REFERENCES &amp; LINKS</div><ol>${items}</ol></footer>`;
}

function renderBlockRow(blk, meta, store, locked) {
  const bid = escapeHtml(blk.id);
  const cCount = meta.counts.get(blk.id) || 0;
  const cBtn = cCount
    ? `<button type="button" class="blk-cmt-badge no-print" data-comment-block="${bid}" aria-label="查看 ${cCount} 条批注">${ICONS.comment} ${cCount}</button>`
    : `<button type="button" class="blk-cmt-add no-print" data-comment-block="${bid}" title="批注" aria-label="添加批注">${ICONS.comment}</button>`;
  const extBtn =
    !locked && store.activeNote()?.kind === 'record'
      ? `<button type="button" class="blk-del" data-extract-block="${bid}" title="提升为文库文档" aria-label="提升为文库文档">${ICONS.docs}</button>`
      : '';
  const delBtn = locked
    ? ''
    : `<button type="button" class="blk-del" data-delete-block="${bid}" title="删除" aria-label="删除内容块">${ICONS.trash}</button>`;
  const cls = cCount ? 'blk-wrap has-comments' : 'blk-wrap';
  return (
    `<div class="${cls}" data-block-wrap="${bid}">` +
    `${renderBlockContent(blk, store, { locked, quotes: meta.quotes.get(blk.id) })}` +
    `<div class="blk-toolbar no-print">${cBtn}${extBtn}${delBtn}</div></div>`
  );
}

function renderNoteHeader(note, locked) {
  const headHash = (note.head_commit_id || 'init').slice(0, 8);
  const policyBadge = POLICY_BADGES[note.write_policy] || '';
  const tagsHtml = (note.tags || [])
    .map((t) => `<span class="meta-tag">#${escapeHtml(t)}</span>`)
    .join('');
  const label =
    note.kind === 'record' ? 'RECORD' : escapeHtml(note.collection || 'DOC');
  const count = (note.commits || []).length;
  const editAttr = locked
    ? 'contenteditable="false"'
    : 'contenteditable="true"';
  return `
  <header class="note-header">
    <h1 class="note-title" ${editAttr} data-note-title="${escapeHtml(note.note_id)}">${escapeHtml(note.title)}</h1>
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
  const locked = note.write_policy === 'locked';
  const meta = collectBlockCommentsMeta(note.note_id, store.state.comments);
  const blocksHtml = (note.blocks || [])
    .map((blk) => renderBlockRow(blk, meta, store, locked))
    .join('');
  const abstractHtml = note.summary
    ? `<div class="note-abstract"><span class="abstract-kicker">ABSTRACT</span><p>${escapeHtml(note.summary)}</p></div>`
    : '';
  const pulseHtml = note.kind === 'record' ? renderCalendarStrip(store) : '';
  const insertStrip = locked
    ? ''
    : `<div class="insert-strip no-print">
    <button type="button" class="mini-btn" data-insert-kind="heading">+ 标题</button>
    <button type="button" class="mini-btn" data-insert-kind="paragraph">+ 段落</button>
    <button type="button" class="mini-btn" data-insert-kind="list">+ 清单</button>
    <button type="button" class="mini-btn" data-insert-kind="code">+ 代码</button>
    <button type="button" class="mini-btn" data-insert-kind="callout">+ 提示框</button>
    <button type="button" class="mini-btn" data-insert-kind="math">+ 公式</button>
    <button type="button" class="mini-btn" data-insert-kind="diagram">+ Mermaid</button>
    <button type="button" class="mini-btn" data-insert-kind="html_canvas">+ HTML 画板</button>
    <button type="button" class="mini-btn" data-insert-kind="whiteboard">+ 自由白板</button>
  </div>`;
  return `
<article class="note-article" data-numbered="${store.prefs.numbered ? 'on' : 'off'}">
  ${renderProposalBanner(note, store)}
  ${pulseHtml}
  ${renderNoteHeader(note, locked)}
  ${abstractHtml}
  <div class="note-blocks">${blocksHtml}</div>
  ${renderReferencesFooter(note)}
  ${insertStrip}
</article>`;
}

export function renderQuickRecordBar(store) {
  const note = store.activeNote();
  if (note?.write_policy === 'locked') {
    return '';
  }
  const placeholder =
    note?.kind === 'record'
      ? '记一笔...（回车追加时间戳块 · # 标题 · $$公式$$ · @agent）'
      : '快速追加段落到当前文档...';
  const recCls = store.ui.isRecording ? ' is-recording' : '';
  const recLabel = store.ui.isRecording ? '停止录音' : '语音速记';
  return `
<form class="quick-record-bar no-print" id="quick-record-form">
  <input id="quick-record-input" type="text" autocomplete="off" aria-label="${placeholder}" placeholder="${placeholder}">
  <button type="button" class="icon-btn rec-btn${recCls}" id="voice-capture-btn" title="${recLabel}" aria-label="${recLabel}" aria-pressed="${Boolean(store.ui.isRecording)}">${ICONS.mic}</button>
  <button type="submit" class="primary-btn">记入</button>
</form>`;
}
