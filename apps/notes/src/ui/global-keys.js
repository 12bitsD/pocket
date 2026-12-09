import { searchNotes } from '../domain/blocks.js';
import { commitEditedBlock } from './form-handlers.js';
import { renderSearchResults } from './panels.js';

export function isImeEvent(ev) {
  return Boolean(ev?.isComposing || ev?.keyCode === 229);
}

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

function moveSearchSelection(root, store, matches, step) {
  const total = matches.length;
  store.ui.searchIndex = (store.ui.searchIndex + step + total) % total;
  const listEl = root.querySelector('.cmd-list');
  if (listEl) {
    listEl.innerHTML = renderSearchResults(store);
  }
}

function handleSearchKeydown(ev, root, store) {
  const isArrow = ev.key === 'ArrowDown' || ev.key === 'ArrowUp';
  if (!isArrow && ev.key !== 'Enter') {
    return;
  }
  const matches = searchNotes(store.state.notes, store.ui.searchQuery);
  if (matches.length === 0) {
    return;
  }
  ev.preventDefault();
  if (isArrow) {
    moveSearchSelection(root, store, matches, ev.key === 'ArrowDown' ? 1 : -1);
    return;
  }
  const chosen = matches[store.ui.searchIndex] || matches[0];
  if (chosen) {
    store.openNote(chosen.note_id);
  }
}

function toggleGlobalSearch(store, popover) {
  if (store.ui.modal === 'search') {
    store.closeOverlays();
    return;
  }
  popover.close();
  flushActiveTextarea(store);
  store.openModal('search');
}

export function bindGlobalShortcuts(root, store, popover) {
  window.addEventListener('keydown', (ev) => {
    if (isImeEvent(ev)) {
      return;
    }
    if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') {
      ev.preventDefault();
      toggleGlobalSearch(store, popover);
      return;
    }
    if (ev.key === 'Escape') {
      handleEscapeKey(store, popover);
      return;
    }
    if (store.ui.modal === 'search') {
      handleSearchKeydown(ev, root, store);
    }
  });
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

export function bindNativeBackHandler(store, popover) {
  globalThis.__pocketNotesHandleBack = () => {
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
