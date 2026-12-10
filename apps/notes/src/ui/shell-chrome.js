import { escapeHtml } from '../domain/blocks.js';
import { ICONS } from './icons.js';

const ACTIVE_CLS = ' is-active';

function renderSidebarRows(store, active) {
  const isHome = store.state.space === 'doc' && store.ui.view === 'home';
  const filter = store.ui.paperFilter;
  const filtered = store.state.notes
    .filter((n) => n.kind === store.state.space)
    .filter(
      (n) => !isHome || !filter.tag || (n.tags || []).includes(filter.tag)
    )
    .filter(
      (n) =>
        !isHome ||
        !filter.collection ||
        (n.collection || '未分组') === filter.collection
    );
  return filtered
    .map((n) => {
      const on = !isHome && n.note_id === active?.note_id ? ACTIVE_CLS : '';
      const sub =
        n.kind === 'doc'
          ? `${n.collection || 'Paper'} · ${(n.tags || [])
              .slice(0, 2)
              .map((t) => `#${t}`)
              .join(' ')}`
          : `${n.anchor_date || ''} · ${(n.blocks || []).length} 条`;
      return (
        `<button type="button" class="side-note-btn${on}" ` +
        `data-open-note="${escapeHtml(n.note_id)}">` +
        `<span class="side-note-title">${escapeHtml(n.title)}</span>` +
        `<span class="side-note-meta">${escapeHtml(sub.trim())}</span></button>`
      );
    })
    .join('');
}

function sidebarKicker(store) {
  if (store.state.space !== 'doc') {
    return '日常记录';
  }
  return store.ui.view === 'home' ? '当前筛选' : 'Papers 目录';
}

export function renderSidebar(store) {
  const isDoc = store.state.space === 'doc';
  const isHome = isDoc && store.ui.view === 'home';
  const openCls = store.ui.sidebarOpen ? ' is-open' : '';
  const homeBtn = isDoc
    ? `<button type="button" class="side-home-btn${isHome ? ACTIVE_CLS : ''}" data-papers-home>${ICONS.grid}<span>Papers 总览</span></button>`
    : '';
  const title = sidebarKicker(store);
  const rows = renderSidebarRows(store, store.activeNote());
  const collapsed = store.ui.sidebarCollapsed ? ' is-collapsed' : '';
  return (
    `<div class="sidebar-backdrop no-print${openCls}" data-close-backdrop></div>` +
    `<aside class="notes-sidebar no-print${openCls}${collapsed}" aria-label="目录导航">` +
    `${homeBtn}<div class="side-kicker">${title}</div>` +
    `${rows || '<p class="muted-note" style="padding:8px">暂无匹配条目</p>'}</aside>`
  );
}

export function renderTopbar(store, note) {
  const openCmts = (store.state.comments || []).filter(
    (c) => c.note_id === note?.note_id && c.status === 'open'
  ).length;
  const openProps = (store.state.proposals || []).filter(
    (p) => p.note_id === note?.note_id && p.status === 'open'
  ).length;
  const docCls = store.state.space === 'doc' ? ACTIVE_CLS : '';
  const recCls = store.state.space === 'record' ? ACTIVE_CLS : '';
  const statusCls = ` is-${escapeHtml(store.cloud.status || 'local')}`;
  const inEditor = store.ui.view === 'editor';
  const propBtn = openProps
    ? `<button type="button" class="mini-btn accent" data-open-drawer="proposals" aria-label="待审提案">提案 <span class="topbar-badge">${openProps}</span></button>`
    : '';
  const editorBtns = inEditor
    ? `<button type="button" class="icon-btn" data-open-drawer="comments" title="批注" aria-label="批注">${ICONS.comment}${openCmts ? `<span class="topbar-badge">${openCmts}</span>` : ''}</button>` +
      `<button type="button" class="icon-btn" data-open-drawer="history" title="版本历史" aria-label="版本历史">${ICONS.history}</button>` +
      `<button type="button" class="icon-btn" data-open-modal="pdf" title="PDF 导出" aria-label="PDF 导出">${ICONS.pdf}</button>`
    : '';
  const collapseCls = store.ui.sidebarCollapsed ? ' is-collapsed' : '';
  return `
  <header class="notes-topbar no-print">
    <div class="top-left">
      <button type="button" class="icon-btn sidebar-toggle-btn${collapseCls}" data-toggle-sidebar-collapse aria-label="切换侧栏" title="收起或展开侧栏">${ICONS.docs}</button>
      <span class="brand-mark">${ICONS.logo}<span class="brand-word">pocket/papers</span></span>
      <nav class="space-tabs" aria-label="主空间">
        <button type="button" class="space-tab${docCls}" data-set-space="doc">${ICONS.grid} Papers</button>
        <button type="button" class="space-tab${recCls}" data-set-space="record">${ICONS.record} 日常</button>
      </nav>
    </div>
    <div class="top-right">
      <button type="button" class="mini-btn search-trigger" data-open-modal="search" aria-label="全局搜索">${ICONS.search}<span>搜索</span></button>
      ${propBtn}
      <button type="button" class="icon-btn" data-open-modal="theme" title="主题与排版" aria-label="主题与排版">${ICONS.theme}</button>
      ${editorBtns}
      <button type="button" class="icon-btn" data-open-modal="cloud" title="云端连接" aria-label="云端连接">${ICONS.cloud}<span class="cloud-dot${statusCls}"></span></button>
      <button type="button" class="primary-btn" data-new-doc>${ICONS.plus} 新建</button>
    </div>
  </header>`;
}
