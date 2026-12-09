import {
  diffBlockLists,
  escapeHtml,
  renderInlineMarkdown
} from '../domain/blocks.js';
import { diffInlineText } from '../domain/text-diff.js';
import { ICONS } from './icons.js';
import { renderModal, renderSearchResults } from './modals.js';

export { renderModal, renderSearchResults };

const IS_AGENT_CLS = ' is-agent';

const KIND_LABELS = Object.freeze({
  heading: '标题',
  paragraph: '段落',
  quote: '引用',
  callout: '提示框',
  list: '清单',
  code: '代码',
  math: '公式',
  table: '表格',
  divider: '分隔线',
  entry_stamp: '时间流',
  events: '日程',
  media: '媒体',
  pocket_ref: '关联',
  html_canvas: 'HTML 画板',
  diagram: 'Mermaid 图',
  whiteboard: '画板快照'
});

const ANCHOR_LABELS = Object.freeze({
  block_changed: '段落已修改',
  relocated: '已重定位',
  orphaned: '锚点已失效'
});

function shortTime(iso) {
  if (!iso) {
    return '';
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return String(iso).slice(11, 16);
  }
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function hasOpenProposal(proposals, propId) {
  return Boolean(
    propId &&
      (proposals || []).some(
        (p) => p.proposal_id === propId && p.status === 'open'
      )
  );
}

export function renderMarginComments(store) {
  if (!store.prefs.showComments) {
    return '';
  }
  const note = store.activeNote();
  if (!note) {
    return '';
  }
  const list = (store.state.comments || []).filter(
    (c) => c.note_id === note.note_id && c.status === 'open'
  );
  if (list.length === 0) {
    return '';
  }
  const cards = list.map((c) => renderCommentCard(c, store)).join('');
  return `<aside class="margin-rail no-print" aria-label="页边批注"><div class="rail-kicker">页边批注 · ${list.length}</div>${cards}</aside>`;
}

function renderCommentCard(cmt, store) {
  const cid = escapeHtml(cmt.comment_id);
  const resolved = cmt.status === 'resolved';
  const isAgent = String(cmt.author || '').startsWith('@');
  const anchorState = cmt.anchor_resolution?.state;
  const anchorBadge = ANCHOR_LABELS[anchorState]
    ? `<span class="cmt-anchor-tag">${ANCHOR_LABELS[anchorState]}</span>`
    : '';
  const quote = cmt.quote_exact
    ? `<div class="cmt-quote">“${escapeHtml(cmt.quote_exact)}”</div>`
    : '';
  const replies = (cmt.replies || [])
    .map((r) => {
      const rAgent = String(r.author || '').startsWith('@') ? IS_AGENT_CLS : '';
      return (
        `<div class="cmt-reply"><span class="cmt-author${rAgent}">` +
        `${escapeHtml(r.author)}</span> <span class="cmt-time">` +
        `${escapeHtml(shortTime(r.created_at))}</span> ` +
        `${renderInlineMarkdown(r.body)}</div>`
      );
    })
    .join('');
  let actionHtml = `<button type="button" class="mini-btn" data-reopen-comment="${cid}">重开</button>`;
  if (!resolved) {
    actionHtml = hasOpenProposal(store.state.proposals, cmt.proposal_id)
      ? `<button type="button" class="mini-btn accent" data-resolve-comment="${cid}" data-merge-prop="${escapeHtml(cmt.proposal_id)}">采纳并解决</button>`
      : `<button type="button" class="mini-btn" data-resolve-comment="${cid}">解决</button>`;
  }
  const replyForm = resolved
    ? ''
    : `<form class="cmt-reply-form" data-reply-form="${cid}"><input type="text" placeholder="回复或 @agent..." name="reply"><button type="submit" class="mini-btn">发送</button></form>`;
  return `
<div class="cmt-card${resolved ? ' is-resolved' : ''}" data-comment-id="${cid}">
  <div class="cmt-head">
    <span><span class="cmt-author${isAgent ? IS_AGENT_CLS : ''}">${escapeHtml(cmt.author)}</span> <span class="cmt-time">${escapeHtml(shortTime(cmt.created_at))}</span></span>
    <div class="cmt-head-acts">${actionHtml}</div>
  </div>
  ${anchorBadge}
  ${quote}
  <p class="cmt-body">${renderInlineMarkdown(cmt.body)}</p>
  ${replies}
  ${replyForm}
</div>`;
}

function renderWordSpans(spans) {
  return spans
    .map((sp) => {
      const txt = escapeHtml(sp.text || '');
      if (sp.op === 'del') {
        return `<span class="diff-del">${txt}</span>`;
      }
      if (sp.op === 'add') {
        return `<span class="diff-add">${txt}</span>`;
      }
      return txt;
    })
    .join('');
}

function blockSummaryText(blk) {
  return escapeHtml(blk?.summary || blk?.text || blk?.props?.title || '');
}

const PROSE_DIFF_KINDS = new Set([
  'paragraph', 'heading', 'quote', 'callout', 'entry_stamp', 'list'
]);

function renderModifiedBody(d) {
  const kind = d.after?.kind || d.before?.kind || 'paragraph';
  const beforeText = d.before?.text ?? '';
  const afterText = d.after?.text ?? '';
  if (PROSE_DIFF_KINDS.has(kind) && beforeText !== afterText) {
    return renderWordSpans(diffInlineText(beforeText, afterText));
  }
  if (beforeText === afterText && d.before?.width !== d.after?.width) {
    return `画幅：${escapeHtml(d.before?.width || 'body')} → ${escapeHtml(d.after?.width || 'body')}`;
  }
  return (
    `<div class="diff-del">${blockSummaryText(d.before)}</div>` +
    `<div class="diff-add">${blockSummaryText(d.after)}</div>`
  );
}

function renderDiffBody(d) {
  if (d.op === 'modified' && d.before && d.after) {
    return renderModifiedBody(d);
  }
  if (Array.isArray(d.spans) && d.spans.length > 0) {
    return renderWordSpans(d.spans);
  }
  if (d.op === 'moved') {
    return `位置 #${Number(d.from_index) + 1} → #${Number(d.to_index) + 1}`;
  }
  return blockSummaryText(d.after || d.before);
}

function renderDiffItems(diffs) {
  if (diffs.length === 0) {
    return '<p class="muted-note">无块级变更。</p>';
  }
  const opLabels = {
    added: '新增',
    removed: '删除',
    modified: '修改',
    moved: '移动'
  };
  return diffs
    .map((d) => {
      const blk = d.after || d.before || {};
      const label = opLabels[d.op] || '修改';
      const kindLbl = KIND_LABELS[blk.kind] || blk.kind || '';
      return `<div class="diff-item diff-${escapeHtml(d.op)}"><span class="diff-badge">${label}${kindLbl ? ` · ${escapeHtml(kindLbl)}` : ''}</span><p>${renderDiffBody(d)}</p></div>`;
    })
    .join('');
}

function renderCommitDiffs(note, activeId, store) {
  const cur = (note.commits || []).find((c) => c.commit_id === activeId);
  if (!cur) {
    return '<p class="muted-note">未选择版本。</p>';
  }
  const cacheKey = `${note.note_id}:${activeId}`;
  if (!Array.isArray(cur.blocks)) {
    const cached = store.ui.cloudDiffCache.get(cacheKey);
    if (cached) {
      return renderDiffItems(cached);
    }
    return '<p class="muted-note">正在拉取云端块级 Diff...</p>';
  }
  const prev = cur.parent_commit_id
    ? (note.commits || []).find((c) => c.commit_id === cur.parent_commit_id)
    : null;
  return renderDiffItems(diffBlockLists(prev?.blocks || [], cur.blocks));
}

function sortCommitsDesc(commits) {
  return [...(commits || [])].sort((a, b) =>
    String(b.created_at || '').localeCompare(String(a.created_at || ''))
  );
}

function renderHistoryBody(note, store) {
  const commits = sortCommitsDesc(note.commits);
  const activeId = store.ui.diffCommitId || commits[0]?.commit_id;
  const rows = commits
    .map((c) => {
      const cid = escapeHtml(c.commit_id);
      const sel = c.commit_id === activeId ? ' is-selected' : '';
      const isAgent = String(c.author).startsWith('@');
      const isHead = c.commit_id === note.head_commit_id;
      const headTag = isHead ? '<span class="cmt-anchor-tag">HEAD</span>' : '';
      const confirm = store.ui.pendingRevertId === c.commit_id;
      const revBtn = isHead
        ? ''
        : `<button type="button" class="mini-btn${confirm ? ' accent' : ''}" data-revert-commit="${cid}">${confirm ? '确认回滚' : '回滚'}</button>`;
      return (
        `<div class="commit-row${sel}" role="button" tabindex="0" data-select-commit="${cid}">` +
        `<div class="commit-top"><span class="commit-dot${isAgent ? IS_AGENT_CLS : ''}"></span>` +
        `<code>${escapeHtml(c.commit_id.slice(0, 8))}</code>` +
        `<span class="commit-author">${escapeHtml(c.author)}</span>` +
        `<span class="cmt-time">${escapeHtml(shortTime(c.created_at))}</span>` +
        `${headTag}${revBtn}</div>` +
        `<div class="commit-msg">${escapeHtml(c.message)}</div></div>`
      );
    })
    .join('');
  return `<div class="commit-list">${rows}</div><div class="diff-section"><h4>块级 Diff</h4>${renderCommitDiffs(note, activeId, store)}</div>`;
}

function renderProposalsBody(note, store) {
  const filter = store.ui.proposalFilter || 'open';
  const all = (store.state.proposals || []).filter(
    (p) => p.note_id === note.note_id
  );
  const visible =
    filter === 'all' ? all : all.filter((p) => p.status === 'open');
  const tabs =
    `<div class="chip-grid" style="margin-bottom:10px">` +
    `<button type="button" class="chip-opt${filter === 'open' ? ' is-on' : ''}" data-proposal-filter="open">待审</button>` +
    `<button type="button" class="chip-opt${filter === 'all' ? ' is-on' : ''}" data-proposal-filter="all">全部 (${all.length})</button></div>`;
  if (visible.length === 0) {
    return `${tabs}<p class="muted-note">当前筛选下暂无提案。</p>`;
  }
  const cards = visible
    .map((p) => {
      const pid = escapeHtml(p.proposal_id);
      const stale =
        p.base_commit_id &&
        note.head_commit_id &&
        p.base_commit_id !== note.head_commit_id
          ? '<span class="cmt-anchor-tag">基于旧版本</span>'
          : '';
      const target = p.preview_blocks || p.preview_tree || [];
      const diffs = p.diff || diffBlockLists(note.blocks || [], target);
      const acts =
        p.status === 'open'
          ? `<button type="button" class="mini-btn accent" data-merge-proposal="${pid}">采纳</button>` +
            `<button type="button" class="mini-btn" data-discard-proposal="${pid}">忽略</button>`
          : `<span class="cmt-anchor-tag">${escapeHtml(p.status)}</span>`;
      return `
<div class="cmt-card">
  <div class="cmt-head">
    <span class="cmt-author is-agent">${escapeHtml(p.author)}</span>
    <div class="cmt-head-acts">${acts}</div>
  </div>
  ${stale}
  <p class="cmt-body">${escapeHtml(p.message)}</p>
  <div class="diff-section">${renderDiffItems(diffs)}</div>
</div>`;
    })
    .join('');
  return `${tabs}${cards}`;
}

function renderCommentsDrawerBody(note, store) {
  const list = (store.state.comments || []).filter(
    (c) => c.note_id === note.note_id
  );
  const quoteHint = store.ui.commentQuote
    ? `<div class="cmt-quote">“${escapeHtml(store.ui.commentQuote)}”</div>`
    : '';
  const targetHint = store.ui.commentBlockId
    ? `<p class="muted-note">正在批注块 <code>${escapeHtml(store.ui.commentBlockId)}</code></p>`
    : '';
  const cards =
    list.length === 0
      ? '<p class="muted-note">暂无批注，下方直接发起或点击段落右侧图标批注。</p>'
      : list.map((c) => renderCommentCard(c, store)).join('');
  return `
<form class="new-cmt-form" id="new-comment-form">
  ${targetHint}${quoteHint}
  <textarea name="body" rows="2" placeholder="写一条批注，输入 @work-agent 可唤起协作..."></textarea>
  <button type="submit" class="primary-btn">添加批注</button>
</form>
<div class="cmt-stack">${cards}</div>`;
}

const DRAWERS = Object.freeze({
  history: { title: 'Git 版本历史与 Diff', render: renderHistoryBody },
  proposals: { title: '待审提案 Diff', render: renderProposalsBody },
  comments: { title: '文档批注', render: renderCommentsDrawerBody }
});

export function renderDrawer(store) {
  const kind = store.ui.drawer;
  const note = kind ? store.activeNote() : null;
  if (!note) {
    return '';
  }
  const spec = DRAWERS[kind] || DRAWERS.comments;
  return `
<div class="drawer-backdrop no-print" data-close-backdrop></div>
<aside class="drawer-panel no-print" role="dialog" aria-modal="true" aria-label="${spec.title}">
  <div class="sheet-handle" aria-hidden="true"></div>
  <div class="drawer-head">
    <strong>${spec.title}</strong>
    <button type="button" class="icon-btn" data-close-overlay aria-label="关闭">${ICONS.close}</button>
  </div>
  <div class="drawer-body">${spec.render(note, store)}</div>
</aside>`;
}
