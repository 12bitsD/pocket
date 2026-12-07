import {
  PDF_TEMPLATES,
  PRESET_LIST,
  THEME_LIST,
  diffBlockLists,
  escapeHtml,
  searchNotes
} from '../domain/blocks.js';
import { ICONS } from './icons.js';

const ON_CLS = ' is-on';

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
  const cards = list.map((c) => renderCommentCard(c)).join('');
  return `<aside class="margin-rail no-print"><div class="rail-kicker">MARGIN COMMENTS · ${list.length}</div>${cards}</aside>`;
}

function renderCommentCard(cmt) {
  const cid = escapeHtml(cmt.comment_id);
  const resolved = cmt.status === 'resolved';
  const quote = cmt.quote_exact
    ? `<div class="cmt-quote">“${escapeHtml(cmt.quote_exact)}”</div>`
    : '';
  const replies = (cmt.replies || [])
    .map(
      (r) =>
        `<div class="cmt-reply"><span class="cmt-author">${escapeHtml(r.author)}</span> ${escapeHtml(r.body)}</div>`
    )
    .join('');
  let actionHtml = '<span class="policy-tag">已解决</span>';
  if (!resolved) {
    actionHtml = cmt.proposal_id
      ? `<button type="button" class="mini-btn accent" data-resolve-comment="${cid}" data-merge-prop="${escapeHtml(cmt.proposal_id)}">采纳并解决</button>`
      : `<button type="button" class="mini-btn" data-resolve-comment="${cid}">解决</button>`;
  }
  const replyForm = resolved
    ? ''
    : `<form class="cmt-reply-form" data-reply-form="${cid}"><input type="text" placeholder="回复或 @agent..." name="reply"></form>`;
  return `
<div class="cmt-card${resolved ? ' is-resolved' : ''}" data-comment-id="${cid}">
  <div class="cmt-head">
    <span class="cmt-author">${escapeHtml(cmt.author)}</span>
    <div class="cmt-head-acts">${actionHtml}</div>
  </div>
  ${quote}
  <p class="cmt-body">${escapeHtml(cmt.body)}</p>
  ${replies}
  ${replyForm}
</div>`;
}

function renderDiffItems(diffs) {
  if (diffs.length === 0) {
    return '<p class="muted-note">无块级变更。</p>';
  }
  const opLabels = { added: '新增', removed: '删除', modified: '修改' };
  return diffs
    .map((d) => {
      const blk = d.after || d.before || {};
      const label = opLabels[d.op] || '修改';
      const txt = blk.summary || blk.text || blk.props?.title || '';
      return `<div class="diff-item diff-${escapeHtml(d.op)}"><span class="diff-badge">${label} · ${escapeHtml(blk.kind || '')}</span><p>${escapeHtml(txt)}</p></div>`;
    })
    .join('');
}

function renderCommitDiffs(note, activeId) {
  const cur = (note.commits || []).find((c) => c.commit_id === activeId);
  if (!cur) {
    return '<p class="muted-note">未选择版本。</p>';
  }
  if (!Array.isArray(cur.blocks)) {
    return '<p class="muted-note">云端摘要版本（点击回滚将调用云端版本恢复）。</p>';
  }
  const prev = cur.parent_commit_id
    ? (note.commits || []).find((c) => c.commit_id === cur.parent_commit_id)
    : null;
  const diffs = diffBlockLists(prev?.blocks || [], cur.blocks);
  return renderDiffItems(diffs);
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
      return `<div class="commit-row${sel}" data-select-commit="${cid}"><div class="commit-top"><span class="commit-dot${isAgent ? ' is-agent' : ''}"></span><code>${escapeHtml(c.commit_id.slice(0, 8))}</code><span class="commit-author">${escapeHtml(c.author)}</span><button type="button" class="mini-btn" data-revert-commit="${cid}">回滚</button></div><div class="commit-msg">${escapeHtml(c.message)}</div></div>`;
    })
    .join('');
  return `<div class="commit-list">${rows}</div><div class="diff-section"><h4>块级 Diff</h4>${renderCommitDiffs(note, activeId)}</div>`;
}

function renderProposalsBody(note, store) {
  const openProps = (store.state.proposals || []).filter(
    (p) => p.note_id === note.note_id && p.status === 'open'
  );
  if (openProps.length === 0) {
    return '<p class="muted-note">当前文档暂无待审提案。</p>';
  }
  return openProps
    .map((p) => {
      const pid = escapeHtml(p.proposal_id);
      const target = p.preview_blocks || p.preview_tree || [];
      const diffs = p.diff || diffBlockLists(note.blocks || [], target);
      return `
<div class="cmt-card">
  <div class="cmt-head">
    <span class="cmt-author">${escapeHtml(p.author)}</span>
    <div class="cmt-head-acts">
      <button type="button" class="mini-btn accent" data-merge-proposal="${pid}">采纳</button>
      <button type="button" class="mini-btn" data-discard-proposal="${pid}">忽略</button>
    </div>
  </div>
  <p class="cmt-body">${escapeHtml(p.message)}</p>
  <div class="diff-section">${renderDiffItems(diffs)}</div>
</div>`;
    })
    .join('');
}

function renderCommentsDrawerBody(note, store) {
  const list = (store.state.comments || []).filter(
    (c) => c.note_id === note.note_id
  );
  const targetHint = store.ui.commentBlockId
    ? `<p class="muted-note">正在批注块 <code>${escapeHtml(store.ui.commentBlockId)}</code></p>`
    : '';
  const cards =
    list.length === 0
      ? '<p class="muted-note">暂无批注，下方直接发起或点击段落右侧图标批注。</p>'
      : list.map((c) => renderCommentCard(c)).join('');
  return `
<form class="new-cmt-form" id="new-comment-form">
  ${targetHint}
  <textarea name="body" rows="2" placeholder="写一条批注，输入 @work-agent 可唤起协作..."></textarea>
  <button type="submit" class="primary-btn">添加批注</button>
</form>
<div class="cmt-stack">${cards}</div>`;
}

export function renderDrawer(store) {
  const kind = store.ui.drawer;
  if (!kind) {
    return '';
  }
  const note = store.activeNote();
  if (!note) {
    return '';
  }
  const titles = {
    history: 'Git 版本历史与 Diff',
    proposals: '待审提案 Diff',
    comments: '文档批注'
  };
  let body = renderCommentsDrawerBody(note, store);
  if (kind === 'history') {
    body = renderHistoryBody(note, store);
  } else if (kind === 'proposals') {
    body = renderProposalsBody(note, store);
  }
  return `
<div class="drawer-backdrop no-print" data-close-backdrop></div>
<aside class="drawer-panel no-print">
  <div class="drawer-head">
    <strong>${titles[kind] || '文档批注'}</strong>
    <button type="button" class="icon-btn" data-close-overlay>${ICONS.close}</button>
  </div>
  <div class="drawer-body">${body}</div>
</aside>`;
}

export function renderSearchResults(store) {
  const matches = searchNotes(store.state.notes, store.ui.searchQuery);
  const rows = matches
    .map(
      (n) =>
        `<button type="button" class="cmd-row" data-open-note="${escapeHtml(n.note_id)}">` +
        `<span class="cmd-kind">${n.kind === 'record' ? 'REC' : 'DOC'}</span>` +
        `<span>${escapeHtml(n.title)}</span></button>`
    )
    .join('');
  return rows || '<p class="muted-note">无匹配文档</p>';
}

export function renderModal(store) {
  const modal = store.ui.modal;
  if (!modal) {
    return '';
  }
  const map = {
    search: renderSearchModal,
    theme: renderThemeModal,
    pdf: renderPdfModal,
    cloud: renderCloudModal
  };
  const fn = map[modal];
  if (!fn) {
    return '';
  }
  return `
<div class="modal-backdrop no-print" data-close-backdrop>
  <div class="modal-card" role="dialog" aria-modal="true">
    ${fn(store)}
  </div>
</div>`;
}

function renderSearchModal(store) {
  return `
<div class="modal-head"><strong>全局搜索与命令</strong><button type="button" class="icon-btn" data-close-overlay>${ICONS.close}</button></div>
<input id="global-search-input" class="modal-input" type="search" value="${escapeHtml(store.ui.searchQuery)}" placeholder="搜标题、正文、画板摘要或标签...">
<div class="cmd-list">${renderSearchResults(store)}</div>`;
}

function optChip(isOn, attrs, label) {
  return `<button type="button" class="chip-opt${isOn ? ON_CLS : ''}" ${attrs}>${label}</button>`;
}

function renderThemeModal(store) {
  const p = store.prefs;
  const themes = THEME_LIST.map((t) =>
    optChip(p.theme === t.id, `data-set-pref="theme:${t.id}"`, t.label)
  ).join('');
  const presets = PRESET_LIST.map((x) =>
    optChip(p.preset === x.id, `data-set-pref="preset:${x.id}"`, x.label)
  ).join('');
  const fonts =
    optChip(p.font === 'sans', 'data-set-pref="font:sans"', '无衬线 Sans') +
    optChip(p.font === 'serif', 'data-set-pref="font:serif"', '论文衬线 Serif');
  const measures = [
    optChip(
      p.measure === 'narrow',
      'data-set-pref="measure:narrow"',
      '60ch 窄栏'
    ),
    optChip(
      p.measure === 'balanced',
      'data-set-pref="measure:balanced"',
      '68ch 论文'
    ),
    optChip(p.measure === 'wide', 'data-set-pref="measure:wide"', '76ch 宽栏'),
    optChip(p.numbered, 'data-toggle-numbered', '章节自动编号')
  ].join('');
  return `
<div class="modal-head"><strong>阅读主题与论文排版</strong><button type="button" class="icon-btn" data-close-overlay>${ICONS.close}</button></div>
<div class="pref-group"><label>纸面色彩主题</label><div class="chip-grid">${themes}</div></div>
<div class="pref-group"><label>排版预设</label><div class="chip-grid">${presets}</div></div>
<div class="pref-group"><label>正文字体</label><div class="chip-grid">${fonts}</div></div>
<div class="pref-group"><label>列宽与章节编号</label><div class="chip-grid">${measures}</div></div>`;
}

function renderPdfModal(store) {
  const opts = PDF_TEMPLATES.map(
    (tpl) =>
      `<button type="button" class="pdf-tpl-card${store.prefs.pdfTemplate === tpl.id ? ON_CLS : ''}" data-set-pref="pdfTemplate:${tpl.id}"><strong>${tpl.label}</strong><span>${tpl.desc}</span></button>`
  ).join('');
  return `
<div class="modal-head"><strong>多模板 PDF / 文档导出</strong><button type="button" class="icon-btn" data-close-overlay>${ICONS.close}</button></div>
<div class="pdf-grid">${opts}</div>
<div class="modal-foot">
  <button type="button" class="mini-btn" data-export-md>导出 Markdown</button>
  <button type="button" class="mini-btn" data-export-git>导出 Git 历史 JSON</button>
  <button type="button" class="primary-btn" data-trigger-print>按模板打印 / 存为 PDF</button>
</div>`;
}

function renderCloudModal(store) {
  return `
<div class="modal-head"><strong>连接 Pocket Cloud</strong><button type="button" class="icon-btn" data-close-overlay>${ICONS.close}</button></div>
<form id="cloud-connect-form" class="cloud-form">
  <label>服务地址<input name="baseUrl" type="url" value="${escapeHtml(store.cloud.baseUrl)}" placeholder="https://pocket.example.com"></label>
  <label>Namespace<input name="namespace" type="text" value="${escapeHtml(store.cloud.namespace)}" placeholder="default"></label>
  <label>Token（可选）<input name="token" type="password" value="${escapeHtml(store.cloud.token)}" placeholder="pck_..."></label>
  <div class="modal-foot">
    <button type="submit" class="primary-btn">保存并同步</button>
  </div>
</form>`;
}
