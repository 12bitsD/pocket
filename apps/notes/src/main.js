import { THEME_LIST, escapeHtml } from './domain/blocks.js';
import {
  PocketNotesCloudClient,
  syncCloudWorkspace
} from './state/cloud-client.js';
import { NotesStore } from './state/store.js';
import { bindCanvasHeightListener } from './ui/canvas-html.js';
import { renderArticle, renderQuickRecordBar } from './ui/editor.js';
import { ICONS } from './ui/icons.js';
import {
  renderDrawer,
  renderMarginComments,
  renderModal
} from './ui/panels.js';
import { autoResizeTextarea, bindShellEvents } from './ui/shell-events.js';

const ACTIVE_CLS = ' is-active';

function applyBodyPrefs(prefs, note) {
  const b = document.body;
  b.dataset.noteTheme = prefs.theme;
  b.dataset.notePreset = prefs.preset;
  b.dataset.noteFont = prefs.font;
  b.dataset.noteSize = prefs.size;
  b.dataset.noteMeasure = prefs.measure;
  b.dataset.pdfTemplate = prefs.pdfTemplate;
  document.documentElement.dataset.noteTheme = prefs.theme;
  document.title = note?.title
    ? `${note.title} · Pocket Notes`
    : 'Pocket Notes';
  const themeEntry = THEME_LIST.find((t) => t.id === prefs.theme);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta && themeEntry) {
    meta.setAttribute('content', themeEntry.swatch);
  }
}

function renderSidebar(store) {
  const active = store.activeNote();
  const filtered = store.state.notes.filter(
    (n) => n.kind === store.state.space
  );
  const rows = filtered
    .map((n) => {
      const cls = n.note_id === active?.note_id ? ACTIVE_CLS : '';
      const sub = `${n.collection || n.anchor_date || 'DOC'} · ${(n.blocks || []).length} 块`;
      return (
        `<button type="button" class="side-note-btn${cls}" ` +
        `data-open-note="${escapeHtml(n.note_id)}">` +
        `<span class="side-note-title">${escapeHtml(n.title)}</span>` +
        `<span class="side-note-meta">${escapeHtml(sub)}</span></button>`
      );
    })
    .join('');
  const title =
    store.state.space === 'record' ? 'DAILY RECORD' : 'DOCS LIBRARY';
  const openCls = store.ui.sidebarOpen ? ' is-open' : '';
  return (
    `<div class="sidebar-backdrop no-print${openCls}" data-close-backdrop></div>` +
    `<aside class="notes-sidebar no-print${openCls}" aria-label="文档列表">` +
    `<div class="side-kicker">${title}</div>` +
    `${rows || '<p class="muted-note" style="padding:8px">暂无文档</p>'}</aside>`
  );
}

function restoreFocusAfterRender(root, store) {
  if (store.ui.wbRenameTarget) {
    const inp = root.querySelector('.wb-rename-overlay input');
    inp?.focus();
    inp?.select();
    return;
  }
  if (store.ui.editingBlockId) {
    const ta = root.querySelector('[data-edit-block]');
    if (ta && document.activeElement !== ta) {
      ta.focus();
      ta.setSelectionRange(ta.value.length, ta.value.length);
      autoResizeTextarea(ta);
    }
    return;
  }
  if (store.ui.modal === 'search') {
    const inp = root.querySelector('#global-search-input');
    if (inp && document.activeElement !== inp) {
      inp.focus();
      inp.setSelectionRange(inp.value.length, inp.value.length);
    }
  }
}

function renderTopbar(store, note) {
  const openCmts = (store.state.comments || []).filter(
    (c) => c.note_id === note?.note_id && c.status === 'open'
  ).length;
  const openProps = (store.state.proposals || []).filter(
    (p) => p.note_id === note?.note_id && p.status === 'open'
  ).length;
  const recCls = store.state.space === 'record' ? ACTIVE_CLS : '';
  const docCls = store.state.space === 'doc' ? ACTIVE_CLS : '';
  const statusCls = ` is-${escapeHtml(store.cloud.status || 'local')}`;
  const propBtn = openProps
    ? `<button type="button" class="mini-btn accent" data-open-drawer="proposals" aria-label="待审提案">提案 <span class="topbar-badge">${openProps}</span></button>`
    : '';
  return `
  <header class="notes-topbar no-print">
    <div class="top-left">
      <button type="button" class="icon-btn mobile-menu-btn" data-toggle-sidebar aria-label="切换目录">${ICONS.docs}</button>
      <span class="brand-mark"><span>$</span> pocket/notes</span>
      <nav class="space-tabs" aria-label="主空间">
        <button type="button" class="space-tab${recCls}" data-set-space="record">${ICONS.record} 记录</button>
        <button type="button" class="space-tab${docCls}" data-set-space="doc">${ICONS.docs} 文库</button>
      </nav>
    </div>
    <div class="top-right">
      <button type="button" class="mini-btn" data-open-modal="search" aria-label="全局搜索">${ICONS.search} 搜索</button>
      ${propBtn}
      <button type="button" class="icon-btn" data-open-modal="theme" title="主题与排版" aria-label="主题与排版">${ICONS.theme}</button>
      <button type="button" class="icon-btn" data-open-drawer="comments" title="批注" aria-label="批注">${ICONS.comment}${openCmts ? `<span class="topbar-badge">${openCmts}</span>` : ''}</button>
      <button type="button" class="icon-btn" data-open-drawer="history" title="Git 历史" aria-label="Git 历史">${ICONS.history}</button>
      <button type="button" class="icon-btn" data-open-modal="pdf" title="PDF 导出" aria-label="PDF 导出">${ICONS.pdf}</button>
      <button type="button" class="icon-btn" data-open-modal="cloud" title="云端连接" aria-label="云端连接">${ICONS.cloud}<span class="cloud-dot${statusCls}"></span></button>
      <button type="button" class="primary-btn" data-new-doc>${ICONS.plus} 新建</button>
    </div>
  </header>`;
}

function renderApp(root, store) {
  const note = store.activeNote();
  applyBodyPrefs(store.prefs, note);
  root.innerHTML = `
<div class="notes-shell">
  ${renderTopbar(store, note)}
  <div class="notes-workspace">
    ${renderSidebar(store)}
    <main class="note-stage">${renderArticle(store)}</main>
    ${renderMarginComments(store)}
  </div>
</div>
${renderQuickRecordBar(store)}
${renderDrawer(store)}
${renderModal(store)}`;
  restoreFocusAfterRender(root, store);
}

function mountToastHost(store) {
  let host = document.getElementById('notes-toast-root');
  if (!host) {
    host = document.createElement('div');
    host.id = 'notes-toast-root';
    host.setAttribute('aria-live', 'polite');
    document.body.appendChild(host);
  }
  host.addEventListener('click', (ev) => {
    if (ev.target.closest('[data-undo-toast]')) {
      store.undoLast();
    }
  });
  store.subscribeToast((toast) => {
    if (!toast) {
      host.innerHTML = '';
      return;
    }
    const text = typeof toast === 'string' ? toast : toast.text;
    const undoBtn =
      typeof toast === 'object' && toast.canUndo
        ? '<button type="button" class="toast-undo" data-undo-toast>撤销</button>'
        : '';
    host.innerHTML = `<div class="notes-toast" role="status"><span>${escapeHtml(text)}</span>${undoBtn}</div>`;
  });
}

function createSyncCoordinator(store) {
  let socket = null;
  let flushTimer = null;
  const scheduleSync = () => {
    if (!store.cloud.baseUrl || flushTimer) {
      return;
    }
    flushTimer = setTimeout(() => {
      flushTimer = null;
      syncCloudWorkspace(store).catch(() => {});
    }, 450);
  };
  store._onQueue = scheduleSync;
  const reconnect = () => {
    if (socket) {
      socket.dispose();
      socket = null;
    }
    if (!store.cloud.baseUrl) {
      return;
    }
    const client = new PocketNotesCloudClient(store.cloud);
    socket = client.openSyncSocket(scheduleSync);
  };
  return { reconnect, scheduleSync };
}

function mount() {
  const root = document.getElementById('app');
  if (!root) {
    return;
  }
  const store = new NotesStore();
  const { reconnect, scheduleSync } = createSyncCoordinator(store);
  bindCanvasHeightListener();
  mountToastHost(store);
  store.subscribe(() => renderApp(root, store));
  bindShellEvents(root, store, reconnect);
  renderApp(root, store);
  if (store.cloud.baseUrl) {
    scheduleSync();
    reconnect();
  }
}

mount();
