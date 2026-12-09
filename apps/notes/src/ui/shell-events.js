import { searchNotes } from '../domain/blocks.js';
import { parseTagList } from '../domain/papers.js';
import { handleActionClick } from './actions.js';
import { applyCommandPick } from './command-actions.js';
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
import { VoiceRecorderController, handleImagePaste } from './media-capture.js';
import { renderSearchResults } from './panels.js';
import { CommandPopover } from './popover-menu.js';
import {
  bindWhiteboardInteractions,
  closeWbRenameInPlace,
  handleWbKeydown,
  setWbConnectMode
} from './whiteboard-interact.js';

const PAPERS_FILTER_INPUT = 'papers-filter-input';
const TYPORA_INPUT = 'typora-input';

export { autoResizeTextarea };

function flushActiveTextarea(store) {
  const el = document.activeElement;
  const bid = el?.dataset?.editBlock;
  if (bid && store.ui.editingBlockId === bid) {
    commitEditedBlock(
      el.dataset.editNote || store.activeNote()?.note_id,
      el.dataset.editBlock,
      el.value,
      store
    );
    return true;
  }
  return false;
}

function handleEscapeKey(store, popover) {
  if (popover?.isOpen()) {
    popover.close();
  } else if (store.ui.editingBlockId) {
    if (!flushActiveTextarea(store)) {
      store.ui.editingBlockId = null;
      store.emitUi();
    }
  } else if (store.ui.fullscreenBlockId) {
    store.ui.fullscreenBlockId = null;
    store.emitUi();
  } else if (store.ui.modal || store.ui.drawer || store.ui.sidebarOpen) {
    store.closeOverlays();
  }
}

function handleSearchKeydown(ev, root, store) {
  const matches = searchNotes(store.state.notes, store.ui.searchQuery);
  if (matches.length === 0) {
    return;
  }
  if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
    ev.preventDefault();
    const step = ev.key === 'ArrowDown' ? 1 : -1;
    store.ui.searchIndex =
      (store.ui.searchIndex + step + matches.length) % matches.length;
    const listEl = root.querySelector('.cmd-list');
    if (listEl) {
      listEl.innerHTML = renderSearchResults(store);
    }
  } else if (ev.key === 'Enter') {
    ev.preventDefault();
    const chosen = matches[store.ui.searchIndex] || matches[0];
    if (chosen) {
      store.openNote(chosen.note_id);
    }
  }
}

function bindGlobalShortcuts(root, store, popover) {
  window.addEventListener('keydown', (ev) => {
    if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') {
      ev.preventDefault();
      if (store.ui.modal === 'search') {
        store.closeOverlays();
      } else {
        store.openModal('search');
      }
      return;
    }
    if (ev.key === 'Escape') {
      if (!handleWbKeydown(ev, root, store)) {
        handleEscapeKey(store, popover);
      }
      return;
    }
    if (!popover?.isOpen() && handleWbKeydown(ev, root, store)) {
      return;
    }
    if (store.ui.modal === 'search') {
      handleSearchKeydown(ev, root, store);
    }
  });
}

function handleTagInputKey(ev, store) {
  const el = ev.target;
  if (ev.key === 'Enter') {
    ev.preventDefault();
    const noteId = el.dataset.tagInput;
    store.ui.tagEditNoteId = null;
    store.updateNoteMeta(noteId, { tags: parseTagList(el.value) }, '更新标签');
  } else if (ev.key === 'Escape') {
    store.ui.tagEditNoteId = null;
    store.emitUi();
  }
}

function handleTextareaKey(ev, env) {
  const ta = ev.target;
  if (ev.key === 'Escape') {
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
    const s = ta.selectionStart;
    ta.value = `${ta.value.slice(0, s)}  ${ta.value.slice(ta.selectionEnd)}`;
    ta.setSelectionRange(s + 2, s + 2);
    return;
  }
  env.typing.handleKeydown(ev, ta);
}

function handleQuickRecordKey(ev, env) {
  if (env.popover.handleKeydown(ev, ev.target)) {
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

function stepBackNavigation(store) {
  if (store.ui.view === 'editor' && store.state.space === 'doc') {
    store.showPapersHome();
    return true;
  }
  const f = store.ui.paperFilter || {};
  if (f.tag || f.collection || f.query) {
    store.setPaperFilter({ tag: '', collection: '', query: '' });
    return true;
  }
  return false;
}

function bindNativeBackHandler(root, store, popover) {
  globalThis.__pocketNotesHandleBack = () => {
    if (store.ui.wbRenameTarget) {
      closeWbRenameInPlace(root, store);
      return true;
    }
    if (store.ui.wbConnect) {
      setWbConnectMode(root, store, null);
      return true;
    }
    const hasOverlay = Boolean(
      popover?.isOpen() ||
        store.ui.editingBlockId ||
        store.ui.fullscreenBlockId ||
        store.ui.modal ||
        store.ui.drawer ||
        store.ui.sidebarOpen
    );
    if (hasOverlay) {
      handleEscapeKey(store, popover);
      return true;
    }
    return stepBackNavigation(store);
  };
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
  'global-search-input': (el, store) => {
    store.ui.searchQuery = el.value;
    store.ui.searchIndex = 0;
    const listEl = document.querySelector('.cmd-list');
    if (listEl) {
      listEl.innerHTML = renderSearchResults(store);
    }
  },
  [PAPERS_FILTER_INPUT]: (el, store) => {
    store.ui.paperFilter.query = el.value;
    updatePapersGridOnly(store);
  }
});

function handleInlineInput(ev, env) {
  const el = ev.target;
  if (el.classList?.contains(TYPORA_INPUT)) {
    env.typing.onInput(el, ev);
  } else if (el.id === 'quick-record-input') {
    autoResizeTextarea(el);
    env.popover.sync(el);
  } else if (INPUT_HANDLERS[el.id]) {
    INPUT_HANDLERS[el.id](el, env.store);
  }
}

function bindTypingEvents(root, env) {
  root.addEventListener('compositionstart', () => {
    env.typing.composing = true;
  });
  root.addEventListener('compositionend', (ev) => {
    env.typing.composing = false;
    const el = ev.target;
    if (el.isConnected && el.classList?.contains(TYPORA_INPUT)) {
      env.typing.onInput(el);
    }
  });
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
    env.typing.composing = false;
    handleFocusOut(ev, env.store, env.typing);
  });
  root.addEventListener('input', (ev) => handleInlineInput(ev, env));
}

export function bindShellEvents(root, store, reconnectWs) {
  const voice = new VoiceRecorderController(store);
  const popover = new CommandPopover(store, applyCommandPick(store, voice));
  const typing = new EditorTypingController(store, popover);
  const env = { store, voice, popover, typing };
  popover.bind();
  root.addEventListener('click', (ev) => {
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
  bindWhiteboardInteractions(root, store);
  bindGlobalShortcuts(root, store, popover);
  bindNativeBackHandler(root, store, popover);
}
