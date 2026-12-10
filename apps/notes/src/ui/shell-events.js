import { parseTagList } from '../domain/papers.js';
import { handleActionClick } from './actions.js';
import { applyCommandPick } from './command-actions.js';
import { bindCanvasViewer } from './canvas-viewer.js';
import {
  EditorTypingController,
  autoResizeTextarea,
  focusTailParagraph
} from './editor-controller.js';
import {
  commitEditedBlock,
  handleFocusOut,
  handleFormSubmit
} from './form-handlers.js';
import {
  bindGlobalShortcuts,
  bindNativeBackHandler,
  isImeEvent
} from './global-keys.js';
import { VoiceRecorderController, handleImagePaste } from './media-capture.js';
import { CommandPopover } from './popover-menu.js';
import { indentTextareaLines } from './textarea-indent.js';

const PAPERS_FILTER_INPUT = 'papers-filter-input';
const TYPORA_INPUT = 'typora-input';

export { autoResizeTextarea, isImeEvent };

function handleTagInputKey(ev, store) {
  const el = ev.target;
  if (ev.key === 'Enter') {
    ev.preventDefault();
    const noteId = el.dataset.tagInput;
    store.ui.tagEditNoteId = null;
    store.updateNoteMeta(noteId, { tags: parseTagList(el.value) }, '更新标签');
  } else if (ev.key === 'Escape') {
    ev.stopPropagation();
    store.ui.tagEditNoteId = null;
    store.emitUi();
  }
}

function handleTextareaKey(ev, env) {
  const ta = ev.target;
  if (isImeEvent(ev)) {
    return;
  }
  if (ev.key === 'Escape') {
    ev.preventDefault();
    ev.stopPropagation();
    env.typing.flushPending();
    env.popover.close();
    commitEditedBlock(
      ta.dataset.editNote || env.store.activeNote()?.note_id,
      ta.dataset.editBlock,
      ta.value,
      env.store
    );
    return;
  }
  if ((ev.metaKey || ev.ctrlKey) && ev.key === 'Enter') {
    ev.preventDefault();
    env.typing.flushPending();
    env.popover.close();
    commitEditedBlock(
      ta.dataset.editNote || env.store.activeNote()?.note_id,
      ta.dataset.editBlock,
      ta.value,
      env.store
    );
    return;
  }
  if (ev.key === 'Tab' && !env.popover.isOpen()) {
    ev.preventDefault();
    indentTextareaLines(ta, ev.shiftKey);
    env.typing.onInput(ta);
    return;
  }
  env.typing.handleKeydown(ev, ta);
}

function handleQuickRecordKey(ev, env) {
  if (env.popover.handleKeydown(ev, ev.target)) {
    return;
  }
  if (ev.key === 'Enter' && env.typing.justFinishedComposition()) {
    ev.preventDefault();
    return;
  }
  const plainEnter =
    ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing && !ev.metaKey;
  if (plainEnter) {
    ev.preventDefault();
    ev.target.form?.requestSubmit();
  }
}

function handleEditorKeydown(ev, env) {
  if (isImeEvent(ev)) {
    return;
  }
  if (ev.target.dataset?.tagInput) {
    handleTagInputKey(ev, env.store);
  } else if (ev.target.closest?.(`.${TYPORA_INPUT}`)) {
    handleTextareaKey(ev, env);
  } else if (ev.target.id === 'quick-record-input') {
    handleQuickRecordKey(ev, env);
  } else if (ev.target.dataset?.noteTitle && ev.key === 'Enter') {
    ev.preventDefault();
    ev.target.blur();
  }
}

function handleSurfaceClick(ev, store) {
  if (ev.target.closest('[data-surface-tail]')) {
    focusTailParagraph(store);
    return;
  }
  const stage = ev.target.closest('[data-editor-surface]');
  if (stage && ev.target === stage && store.ui.view === 'editor') {
    focusTailParagraph(store);
  }
}

function updatePapersGridOnly(store) {
  const inp = document.getElementById(PAPERS_FILTER_INPUT);
  const pos = inp?.selectionStart;
  store.emitUi();
  const next = document.getElementById(PAPERS_FILTER_INPUT);
  if (next && typeof pos === 'number') {
    next.focus();
    next.setSelectionRange(pos, pos);
  }
}

const INPUT_HANDLERS = Object.freeze({
  'global-search-input': (el, store, composing) => {
    store.ui.searchQuery = el.value;
    store.ui.searchIndex = 0;
    const listEl = document.querySelector('.cmd-list');
    if (listEl && !composing) {
      listEl.innerHTML = renderSearchResults(store);
    }
  },
  [PAPERS_FILTER_INPUT]: (el, store, composing) => {
    store.ui.paperFilter.query = el.value;
    if (!composing) {
      updatePapersGridOnly(store);
    }
  }
});

function handleInlineInput(ev, env) {
  const el = ev.target;
  if (el.classList?.contains(TYPORA_INPUT)) {
    env.typing.onInput(el, ev);
  } else if (el.id === 'quick-record-input') {
    autoResizeTextarea(el);
    if (!isImeEvent(ev)) {
      env.popover.sync(el);
    }
  } else if (INPUT_HANDLERS[el.id]) {
    INPUT_HANDLERS[el.id](el, env.store, isImeEvent(ev));
  }
}

function flushOnHide(env) {
  const el = globalThis.document?.activeElement;
  if (el?.classList?.contains(TYPORA_INPUT)) {
    env.typing.flushActive(el);
  }
}

function bindLifecycleFlush(env) {
  globalThis.document?.addEventListener?.('visibilitychange', () => {
    if (globalThis.document.visibilityState === 'hidden') {
      flushOnHide(env);
    }
  });
  globalThis.window?.addEventListener?.('pagehide', () => flushOnHide(env));
}

function bindTypingEvents(root, env) {
  root.addEventListener('compositionstart', (ev) => {
    env.typing.composing = true;
    if (ev.target?.dataset) {
      ev.target.dataset.composing = '1';
    }
  });
  root.addEventListener('compositionend', (ev) => {
    env.typing.composing = false;
    const el = ev.target;
    if (el?.dataset) {
      el.dataset.composing = '0';
    }
    if (!el?.isConnected) {
      return;
    }
    if (el.classList?.contains(TYPORA_INPUT)) {
      env.typing.onInput(el, ev);
    } else if (INPUT_HANDLERS[el.id]) {
      INPUT_HANDLERS[el.id](el, env.store, false);
    }
  });
  bindLifecycleFlush(env);
  root.addEventListener('paste', (ev) => {
    const plain = ev.clipboardData?.getData('text/plain') || '';
    if (ev.target.dataset?.noteTitle) {
      ev.preventDefault();
      document.execCommand?.('insertText', false, plain.replace(/\s+/g, ' '));
      return;
    }
    const isProsePaste =
      ev.target.classList?.contains(TYPORA_INPUT) &&
      plain &&
      env.typing.handlePaste(ev.target, plain);
    if (isProsePaste) {
      ev.preventDefault();
      return;
    }
    handleImagePaste(ev, env.store);
  });
  root.addEventListener('focusout', (ev) => {
    handleFocusOut(ev, env.store, env.typing);
  });
  root.addEventListener('input', (ev) => handleInlineInput(ev, env));
}

function toggleTallImage(btn) {
  const fig = btn.closest('.blk-media-img');
  if (!fig) {
    return;
  }
  const expanded = fig.classList.toggle('is-expanded');
  btn.setAttribute('aria-expanded', String(expanded));
  btn.textContent = expanded ? '收起长图' : '展开完整长图';
}

export function bindShellEvents(root, store, reconnectWs) {
  const voice = new VoiceRecorderController(store);
  const typing = new EditorTypingController(store, null);
  const onPick = applyCommandPick(store, voice, typing);
  const popover = new CommandPopover(store, onPick);
  typing.popover = popover;
  store.setPendingEditFlusher?.(() => typing.flushPending());
  const env = { store, voice, popover, typing };
  popover.bind();
  root.addEventListener('click', (ev) => {
    const tallBtn = ev.target.closest('[data-toggle-tall-img]');
    if (tallBtn) {
      toggleTallImage(tallBtn);
      return;
    }
    if (ev.target.closest('#voice-capture-btn')) {
      voice.toggle();
      return;
    }
    handleActionClick(ev.target, store, popover);
    handleSurfaceClick(ev, store);
  });
  root.addEventListener('keydown', (ev) => handleEditorKeydown(ev, env));
  root.addEventListener('submit', (ev) => {
    ev.preventDefault();
    popover.close();
    handleFormSubmit(ev.target, root, store, reconnectWs);
  });
  root.addEventListener('change', (ev) => {
    if (ev.target.matches('[data-paper-sort]')) {
      store.setPaperFilter({ sort: ev.target.value });
    }
  });
  bindTypingEvents(root, env);
  bindCanvasViewer(root, store);
  bindGlobalShortcuts(root, store, popover);
  bindNativeBackHandler(store, popover);
}
