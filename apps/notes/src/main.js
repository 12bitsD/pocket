import { escapeHtml } from './domain/blocks.js';
import {
  PocketNotesCloudClient,
  syncCloudWorkspace
} from './state/cloud-client.js';
import { NotesStore } from './state/store.js';
import { handleActionClick, handleCloudSubmit } from './ui/actions.js';
import { bindCanvasHeightListener } from './ui/canvas-html.js';
import { renderArticle, renderQuickRecordBar } from './ui/editor.js';
import { ICONS } from './ui/icons.js';
import {
  VoiceRecorderController,
  handleImagePaste
} from './ui/media-capture.js';
import {
  renderDrawer,
  renderMarginComments,
  renderModal,
  renderSearchResults
} from './ui/panels.js';
import { bindWhiteboardDrag } from './ui/whiteboard.js';

const ACTIVE_CLS = ' is-active';

function applyBodyPrefs(prefs) {
  const b = document.body;
  b.dataset.noteTheme = prefs.theme;
  b.dataset.notePreset = prefs.preset;
  b.dataset.noteFont = prefs.font;
  b.dataset.noteSize = prefs.size;
  b.dataset.noteMeasure = prefs.measure;
  b.dataset.pdfTemplate = prefs.pdfTemplate;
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
  return `<aside class="notes-sidebar no-print"><div class="side-kicker">${title}</div>${rows}</aside>`;
}

function restoreFocusAfterRender(root, store) {
  if (store.ui.editingBlockId) {
    const ta = root.querySelector('[data-edit-block]');
    if (ta && document.activeElement !== ta) {
      ta.focus();
      ta.setSelectionRange(ta.value.length, ta.value.length);
    }
  } else if (store.ui.modal === 'search') {
    const inp = root.querySelector('#global-search-input');
    if (inp && document.activeElement !== inp) {
      inp.focus();
      inp.setSelectionRange(inp.value.length, inp.value.length);
    }
  }
}

function renderApp(root, store) {
  applyBodyPrefs(store.prefs);
  const note = store.activeNote();
  const openCmtCount = (store.state.comments || []).filter(
    (c) => c.note_id === note?.note_id && c.status === 'open'
  ).length;
  const recCls = store.state.space === 'record' ? ACTIVE_CLS : '';
  const docCls = store.state.space === 'doc' ? ACTIVE_CLS : '';
  root.innerHTML = `
<div class="notes-shell">
  <header class="notes-topbar no-print">
    <div class="top-left">
      <span class="brand-mark"><span>$</span> pocket/notes</span>
      <nav class="space-tabs" aria-label="主空间">
        <button type="button" class="space-tab${recCls}" data-set-space="record">${ICONS.record} 记录</button>
        <button type="button" class="space-tab${docCls}" data-set-space="doc">${ICONS.docs} 文库</button>
      </nav>
    </div>
    <div class="top-right">
      <button type="button" class="mini-btn" data-open-modal="search">${ICONS.search} 搜索</button>
      <button type="button" class="icon-btn" data-open-modal="theme" title="主题与排版">${ICONS.theme}</button>
      <button type="button" class="icon-btn" data-open-drawer="comments" title="批注">${ICONS.comment}${openCmtCount ? `<span>${openCmtCount}</span>` : ''}</button>
      <button type="button" class="icon-btn" data-open-drawer="history" title="Git 历史">${ICONS.history}</button>
      <button type="button" class="icon-btn" data-open-modal="pdf" title="PDF 导出">${ICONS.pdf}</button>
      <button type="button" class="icon-btn" data-open-modal="cloud" title="云端连接">${ICONS.cloud}</button>
      <button type="button" class="primary-btn" data-new-doc>${ICONS.plus} 新建</button>
    </div>
  </header>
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
    document.body.appendChild(host);
  }
  store.subscribeToast((msg) => {
    host.innerHTML = msg
      ? `<div class="notes-toast" role="status">${escapeHtml(msg)}</div>`
      : '';
  });
}

async function handleFormSubmit(form, root, store, reconnectWs) {
  if (form.id === 'quick-record-form') {
    const inp = root.querySelector('#quick-record-input');
    if (inp && inp.value.trim()) {
      store.appendQuickRecord(inp.value);
      inp.value = '';
    }
    return;
  }
  if (form.id === 'new-comment-form') {
    const body = new FormData(form).get('body');
    const note = store.activeNote();
    if (note && body) {
      store.addComment({
        noteId: note.note_id,
        blockId: store.ui.commentBlockId,
        body: String(body)
      });
      store.ui.commentBlockId = null;
      store.emitUi();
    }
    return;
  }
  if (form.dataset.replyForm) {
    const reply = new FormData(form).get('reply');
    store.replyComment(form.dataset.replyForm, String(reply || ''));
    return;
  }
  if (form.id === 'cloud-connect-form') {
    await handleCloudSubmit(form, store, reconnectWs);
  }
}

function commitEditedBlock(target, store) {
  const editId = target.dataset.editBlock;
  const blk = (store.activeNote()?.blocks || []).find((b) => b.id === editId);
  store.ui.editingBlockId = null;
  if (blk) {
    const key = blk.kind === 'diagram' ? 'content' : 'text';
    if ((blk[key] || '') !== target.value) {
      store.updateBlock(editId, { [key]: target.value }, '编辑正文块');
      return;
    }
  }
  store.emitUi();
}

function handleFocusOut(ev, store) {
  const target = ev.target;
  if (target.dataset?.noteTitle) {
    const txt = target.textContent;
    setTimeout(() => store.renameActiveTitle(txt), 0);
    return;
  }
  if (target.dataset?.editBlock) {
    const val = target.value;
    const editId = target.dataset.editBlock;
    setTimeout(() => {
      if (store.ui.editingBlockId === editId) {
        commitEditedBlock(
          { dataset: { editBlock: editId }, value: val },
          store
        );
      }
    }, 0);
    return;
  }
  const canvasId = target.dataset?.canvasSrc;
  if (canvasId) {
    const val = target.value;
    setTimeout(() => {
      const blk = (store.activeNote()?.blocks || []).find(
        (b) => b.id === canvasId
      );
      if (blk && (blk.content || '') !== val) {
        store.updateBlock(canvasId, { content: val }, '更新画板');
      }
    }, 0);
  }
}

function bindGlobalShortcuts(store) {
  window.addEventListener('keydown', (ev) => {
    if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') {
      ev.preventDefault();
      store.ui.modal = store.ui.modal === 'search' ? null : 'search';
      store.emitUi();
      return;
    }
    if (ev.key === 'Escape') {
      const hasOpen =
        store.ui.modal ||
        store.ui.drawer ||
        store.ui.fullscreenBlockId ||
        store.ui.editingBlockId;
      if (!hasOpen) {
        return;
      }
      store.ui.modal = null;
      store.ui.drawer = null;
      store.ui.commentBlockId = null;
      store.ui.fullscreenBlockId = null;
      store.ui.editingBlockId = null;
      store.emitUi();
    }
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

function bindEvents(root, store, reconnectWs) {
  const voice = new VoiceRecorderController(store);
  root.addEventListener('click', (ev) => {
    if (ev.target.closest('#voice-capture-btn')) {
      voice.toggle();
      return;
    }
    handleActionClick(ev.target, store);
  });
  root.addEventListener('paste', (ev) => {
    handleImagePaste(ev, store);
  });
  root.addEventListener('submit', (ev) => {
    ev.preventDefault();
    handleFormSubmit(ev.target, root, store, reconnectWs);
  });
  root.addEventListener('focusout', (ev) => handleFocusOut(ev, store));
  root.addEventListener('input', (ev) => {
    if (ev.target.id === 'global-search-input') {
      store.ui.searchQuery = ev.target.value;
      const listEl = root.querySelector('.cmd-list');
      if (listEl) {
        listEl.innerHTML = renderSearchResults(store);
      }
    }
  });
  bindWhiteboardDrag(root, store);
  bindGlobalShortcuts(store);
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
  bindEvents(root, store, reconnect);
  renderApp(root, store);
  if (store.cloud.baseUrl) {
    scheduleSync();
    reconnect();
  }
}

mount();
