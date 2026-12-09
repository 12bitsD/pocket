import '../../../packages/design-system/fonts.css';
import '../../../packages/design-system/tokens.css';
import '../../../packages/design-system/notes-themes.css';
import './styles/notes.css';
import './styles/papers.css';
import './styles/tactile.css';
import './styles/katex-woff2.css';

import { THEME_LIST, escapeHtml } from './domain/blocks.js';
import { mathEngine } from './domain/math-engine.js';
import {
  bindMobileRuntime,
  renderUpdateBanner,
  syncNativeSystemBars
} from './state/app-update.js';
import { CloudSyncCoordinator } from './state/cloud-sync.js';
import { NotesStore } from './state/store.js';
import { bindCanvasHeightListener } from './ui/canvas-html.js';
import { applyCjkSpacing, supportsNativeAutospace } from './ui/cjk-spacing.js';
import {
  collectBlockCommentsMeta,
  renderArticle,
  renderBlockRow,
  renderQuickRecordBar
} from './ui/editor.js';
import {
  reconcileBlockRows,
  stampMountedRows
} from './ui/reconcile-blocks.js';
import { autoResizeTextarea } from './ui/editor-controller.js';
import { renderSidebar, renderTopbar } from './ui/shell-chrome.js';
import {
  renderDrawer,
  renderMarginComments,
  renderModal
} from './ui/panels.js';
import { renderPapersHome } from './ui/papers-home.js';
import { bindShellEvents } from './ui/shell-events.js';
import { normalizeMathRhythm } from './ui/math-rhythm.js';
import { bindTactileFeedback } from './ui/tactile.js';
import { applyQuoteHighlights } from './ui/text-highlight.js';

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
    ? `${note.title} · Pocket Papers`
    : 'Pocket Papers';
  if (b.dataset.syncedTheme !== prefs.theme) {
    b.dataset.syncedTheme = prefs.theme;
    const themeEntry = THEME_LIST.find((t) => t.id === prefs.theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta && themeEntry) {
      meta.setAttribute('content', themeEntry.swatch);
    }
    syncNativeSystemBars(prefs.theme);
  }
}

function restoreCaret(root, store) {
  const target = store.ui.caretTarget;
  store.ui.caretTarget = null;
  if (!target || store.ui.editingBlockId !== target.blockId) {
    return false;
  }
  const ta = root.querySelector(
    `[data-edit-block="${CSS.escape(target.blockId)}"]`
  );
  if (!ta) {
    return false;
  }
  ta.focus();
  const pos = Math.min(target.offset ?? ta.value.length, ta.value.length);
  ta.setSelectionRange(pos, pos);
  autoResizeTextarea(ta);
  return true;
}

function restoreFocusAfterRender(root, store) {
  if (restoreCaret(root, store)) {
    return;
  }
  if (store.ui.modal === 'search') {
    focusInputEnd(root.querySelector('#global-search-input'));
    return;
  }
  if (store.ui.modal || store.ui.drawer || !store.ui.editingBlockId) {
    return;
  }
  focusInputEnd(root.querySelector('[data-edit-block]'));
}

function focusInputEnd(el) {
  if (!el || document.activeElement === el) {
    return;
  }
  el.focus();
  el.setSelectionRange(el.value.length, el.value.length);
  if (el.dataset?.editBlock) {
    autoResizeTextarea(el);
  }
}

function renderStage(store) {
  if (store.state.space === 'doc' && store.ui.view === 'home') {
    return renderPapersHome(store);
  }
  return renderArticle(store);
}

function captureActiveCaret() {
  const el = document.activeElement;
  if (!el?.dataset?.editBlock) {
    return null;
  }
  return { blockId: el.dataset.editBlock, offset: el.selectionStart };
}

function syncNoteHeaderDom(root, note) {
  const titleEl = root.querySelector('.note-title');
  if (titleEl && document.activeElement !== titleEl) {
    const next = note.title || '';
    if (titleEl.textContent !== next) {
      titleEl.textContent = next;
    }
  }
  const crumb = root.querySelector('.note-breadcrumb .meta-link');
  const headHash = (note.head_commit_id || 'init').slice(0, 8);
  const count = (note.commits || []).length;
  if (crumb) {
    crumb.textContent = count ? `v${count} · ${headHash}` : '本地草稿';
  }
}

function editorChromeSig(store) {
  return JSON.stringify({
    raw: [...(store.ui.rawBlockIds || [])],
    full: store.ui.fullscreenBlockId || '',
    comments: (store.state.comments || [])
      .map((c) => `${c.comment_id}:${c.status}:${c.quote_exact || ''}`)
      .join(','),
    events: (store.state.calendarEvents || [])
      .map((e) => `${e.event_id}:${e.title}:${e.start_hhmm}:${e.status}`)
      .join(','),
    proposals: (store.state.proposals || []).length,
    recording: store.ui.isRecording ? 1 : 0,
    cloud: store.cloud.status || ''
  });
}

function editorStateStamp(store, note) {
  const overlay = store.ui.modal || store.ui.drawer ? '1' : '0';
  return JSON.stringify([
    note?.note_id || '',
    note?.write_policy || '',
    store.ui.sidebarOpen ? '1' : '0',
    store.ui.tagEditNoteId || '',
    editorChromeSig(store),
    overlay,
    mathEngine.katex ? 'katex' : 'fallback'
  ]);
}

function screenStamp(store, note) {
  return `${store.state.space}:${store.ui.view}:${note?.note_id || ''}`;
}

function tryFastEditorRender(root, store, note) {
  const overlayOpen = store.ui.modal || store.ui.drawer;
  const inEditor = Boolean(note && store.ui.view === 'editor');
  const stamp = editorStateStamp(store, note);
  const reusable =
    inEditor && !overlayOpen && root.dataset.editorStamp === stamp;
  const blocksEl = reusable ? root.querySelector('.note-blocks') : null;
  if (!blocksEl) {
    return false;
  }
  syncNoteHeaderDom(root, note);
  const locked = note.write_policy === 'locked';
  const meta = collectBlockCommentsMeta(note.note_id, store.state.comments);
  reconcileBlockRows(
    blocksEl,
    note.blocks || [],
    (blk) => renderBlockRow(blk, meta, store, locked),
    {
      editingId: store.ui.editingBlockId,
      decorateRow: (row, blk) => {
        if (document.body.dataset.nativeAutospace === 'off') {
          applyCjkSpacing(row);
        }
        applyQuoteHighlights(row, meta.quotes.get(blk.id));
      }
    }
  );
  normalizeMathRhythm(root);
  restoreFocusAfterRender(root, store);
  return true;
}

function decorateMountedBlocks(root, note, comments, store) {
  if (!note) {
    return;
  }
  const container = root.querySelector('.note-blocks');
  if (container) {
    stampMountedRows(container, note.blocks || [], store.ui.editingBlockId);
  }
  const rows = root.querySelectorAll('.note-blocks [data-block-wrap]');
  if (document.body.dataset.nativeAutospace === 'off') {
    for (const row of rows) {
      applyCjkSpacing(row);
    }
  }
  const meta = collectBlockCommentsMeta(note.note_id, comments);
  for (const row of rows) {
    const quotes = meta.quotes.get(row.dataset.blockWrap);
    if (quotes?.length) {
      applyQuoteHighlights(row, quotes);
    }
  }
  normalizeMathRhythm(root);
}

function renderShellHtml(store, note, inEditor) {
  const collapsed = store.ui.sidebarCollapsed ? ' is-side-collapsed' : '';
  const homeCls = store.ui.view === 'home' ? ' is-home' : '';
  const rail = inEditor ? renderMarginComments(store) : '';
  return `
<div class="notes-shell${collapsed}">
  ${renderTopbar(store, note)}
  ${renderUpdateBanner(store)}
  <div class="notes-workspace${homeCls}">
    ${renderSidebar(store)}
    <main class="note-stage" data-editor-surface>${renderStage(store)}</main>
    ${rail}
  </div>
</div>
${renderQuickRecordBar(store)}
${renderDrawer(store)}
${renderModal(store)}`;
}

function renderApp(root, store) {
  const inEditor = store.ui.view === 'editor';
  const note = inEditor ? store.activeNote() : null;
  applyBodyPrefs(store.prefs, note);
  if (tryFastEditorRender(root, store, note)) {
    return;
  }
  const liveCaret = store.ui.caretTarget || captureActiveCaret();
  const nextScreen = screenStamp(store, note);
  const screenChanged = root.dataset.screen !== nextScreen;
  root.dataset.screen = nextScreen;
  root.dataset.editorStamp = editorStateStamp(store, note);
  root.innerHTML = renderShellHtml(store, note, inEditor);
  decorateMountedBlocks(root, note, store.state.comments, store);
  if (liveCaret) {
    store.ui.caretTarget = liveCaret;
  }
  restoreFocusAfterRender(root, store);
  if (screenChanged && !store.ui.caretTarget) {
    window.scrollTo({ top: 0, left: 0 });
  }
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

function mount() {
  const root = document.getElementById('app');
  if (!root) {
    return;
  }
  const store = new NotesStore();
  document.body.dataset.nativeAutospace = supportsNativeAutospace(document)
    ? 'on'
    : 'off';
  if (store.state.space === 'doc') {
    store.ui.view = 'home';
  } else {
    store.ui.view = 'editor';
  }
  const coordinator = new CloudSyncCoordinator(store);
  bindCanvasHeightListener();
  bindMobileRuntime(store, document, globalThis);
  mountToastHost(store);
  store.subscribe(() => renderApp(root, store));
  bindShellEvents(root, store, coordinator.reconnect);
  bindTactileFeedback(root, store);
  renderApp(root, store);
  const unsubscribeMath = mathEngine.subscribe(() => {
    unsubscribeMath();
    store.emitUi();
  });
  mathEngine.warmup();
  coordinator.start();
}

mount();
