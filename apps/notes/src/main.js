import { NotesStore } from './state/store.js';
import { handleActionClick, handleCloudSubmit } from './ui/actions.js';
import { bindCanvasHeightListener } from './ui/canvas-html.js';
import { renderArticle, renderQuickRecordBar } from './ui/editor.js';
import { ICONS } from './ui/icons.js';
import {
  renderDrawer,
  renderMarginComments,
  renderModal
} from './ui/panels.js';
import {
  VoiceRecorderController,
  handleImagePaste
} from './ui/media-capture.js';
import {
  moveWhiteboardNode,
  renameWhiteboardNode
} from './ui/whiteboard.js';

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
      return `<button type="button" class="side-note-btn${cls}" data-open-note="${n.note_id}"><span class="side-note-title">${n.title}</span><span class="side-note-meta">${sub}</span></button>`;
    })
    .join('');
  const title =
    store.state.space === 'record' ? 'DAILY RECORD' : 'DOCS LIBRARY';
  return `<aside class="notes-sidebar no-print"><div class="side-kicker">${title}</div>${rows}</aside>`;
}

function renderApp(root, store) {
  applyBodyPrefs(store.prefs);
  const note = store.activeNote();
  const openCmtCount = (store.state.comments || []).filter(
    (c) => c.note_id === note?.note_id && c.status === 'open'
  ).length;
  const toast = store.ui.toast
    ? `<div class="notes-toast" role="status">${store.ui.toast}</div>`
    : '';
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
${renderModal(store)}
${toast}`;
}

async function handleFormSubmit(form, root, store) {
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
      store.addComment({ noteId: note.note_id, body: String(body) });
    }
    return;
  }
  if (form.dataset.replyForm) {
    const reply = new FormData(form).get('reply');
    store.replyComment(form.dataset.replyForm, String(reply || ''));
    return;
  }
  if (form.id === 'cloud-connect-form') {
    await handleCloudSubmit(form, store);
  }
}

function handleFocusOut(ev, store) {
  if (ev.target.dataset?.noteTitle) {
    store.renameActiveTitle(ev.target.textContent);
    return;
  }
  const editId = ev.target.dataset?.editBlock;
  if (editId) {
    const note = store.activeNote();
    const blk = (note?.blocks || []).find((b) => b.id === editId);
    if (blk) {
      const key = blk.kind === 'diagram' ? 'content' : 'text';
      store.updateBlock(editId, { [key]: ev.target.value }, '编辑正文块');
    }
    store.ui.editingBlockId = null;
    store.emit();
    return;
  }
  const canvasId = ev.target.dataset?.canvasSrc;
  if (canvasId) {
    store.updateBlock(canvasId, { content: ev.target.value }, '更新画板');
  }
}

function bindEvents(root, store) {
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
    handleFormSubmit(ev.target, root, store);
  });
  root.addEventListener('focusout', (ev) => handleFocusOut(ev, store));
  root.addEventListener('input', (ev) => {
    if (ev.target.id === 'global-search-input') {
      store.ui.searchQuery = ev.target.value;
      renderApp(root, store);
      const next = root.querySelector('#global-search-input');
      if (next) {
        next.focus();
        next.setSelectionRange(next.value.length, next.value.length);
      }
    }
  });
  bindWhiteboardDrag(root, store);
  bindGlobalShortcuts(store);
}

function handleWhiteboardRename(ev, store) {
  const nodeEl = ev.target.closest('.wb-node');
  const stage = ev.target.closest('[data-wb-stage]');
  if (!nodeEl || !stage) {
    return;
  }
  const label = globalThis.prompt?.('修改白板节点名称：');
  const blk = (store.activeNote()?.blocks || []).find(
    (b) => b.id === stage.dataset.wbStage
  );
  if (blk && label) {
    const next = renameWhiteboardNode(blk.content, nodeEl.dataset.wbEl, label);
    store.updateBlock(blk.id, { content: next }, '编辑白板节点');
  }
}

function bindWhiteboardDrag(root, store) {
  let dragState = null;
  root.addEventListener('dblclick', (ev) => handleWhiteboardRename(ev, store));
  root.addEventListener('pointerdown', (ev) => {
    const nodeEl = ev.target.closest('.wb-node');
    const stage = ev.target.closest('[data-wb-stage]');
    if (!nodeEl || !stage) {
      return;
    }
    dragState = {
      blockId: stage.dataset.wbStage,
      nodeId: nodeEl.dataset.wbEl,
      x: ev.clientX,
      y: ev.clientY
    };
  });
  window.addEventListener('pointerup', (ev) => {
    if (!dragState) {
      return;
    }
    const dx = ev.clientX - dragState.x;
    const dy = ev.clientY - dragState.y;
    const active = dragState;
    dragState = null;
    if (Math.hypot(dx, dy) < 4) {
      return;
    }
    const note = store.activeNote();
    const blk = (note?.blocks || []).find((b) => b.id === active.blockId);
    if (blk) {
      const next = moveWhiteboardNode(blk.content, active.nodeId, dx, dy);
      store.updateBlock(active.blockId, { content: next }, '调整白板节点');
    }
  });
}

function bindGlobalShortcuts(store) {
  window.addEventListener('keydown', (ev) => {
    if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') {
      ev.preventDefault();
      store.ui.modal = store.ui.modal === 'search' ? null : 'search';
      store.emit();
    } else if (ev.key === 'Escape') {
      store.ui.modal = null;
      store.ui.drawer = null;
      store.ui.fullscreenBlockId = null;
      store.ui.editingBlockId = null;
      store.emit();
    }
  });
}

function mount() {
  const root = document.getElementById('app');
  if (!root) {
    return;
  }
  const store = new NotesStore();
  bindCanvasHeightListener();
  store.subscribe(() => renderApp(root, store));
  bindEvents(root, store);
  renderApp(root, store);
}

mount();
