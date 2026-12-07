import { searchNotes } from '../domain/blocks.js';
import { handleActionClick, handleCloudSubmit } from './actions.js';
import { VoiceRecorderController, handleImagePaste } from './media-capture.js';
import { renderSearchResults } from './panels.js';
import { bindWhiteboardDrag, renameWhiteboardNode } from './whiteboard.js';

export function autoResizeTextarea(ta) {
  ta.style.height = 'auto';
  ta.style.height = `${Math.max(56, ta.scrollHeight + 4)}px`;
}

function submitQuickRecord(root, store) {
  const inp = root.querySelector('#quick-record-input');
  if (!inp || !inp.value.trim()) {
    return;
  }
  const added = store.appendQuickRecord(inp.value);
  const nextInp = root.querySelector('#quick-record-input');
  if (nextInp) {
    nextInp.value = '';
    nextInp.focus();
  }
  if (added) {
    const sel = `[data-block-wrap="${CSS.escape(added.id)}"]`;
    root.querySelector(sel)?.scrollIntoView?.({
      behavior: 'smooth',
      block: 'nearest'
    });
  }
}

function submitWbRename(form, store) {
  const bid = form.dataset.wbRenameForm;
  const nid = form.dataset.wbNodeId;
  const label = String(new FormData(form).get('label') || '').trim();
  const blk = (store.activeNote()?.blocks || []).find((b) => b.id === bid);
  store.ui.wbRenameTarget = null;
  if (blk && label) {
    const next = renameWhiteboardNode(blk.content, nid, label);
    store.updateBlock(bid, { content: next }, '编辑白板节点');
  } else {
    store.emitUi();
  }
}

function submitNewComment(form, store) {
  const body = new FormData(form).get('body');
  const note = store.activeNote();
  if (!note || !body) {
    return;
  }
  store.addComment({
    noteId: note.note_id,
    blockId: store.ui.commentBlockId,
    quote: store.ui.commentQuote || '',
    body: String(body)
  });
  store.ui.commentBlockId = null;
  store.ui.commentQuote = '';
  store.emitUi();
}

async function handleFormSubmit(form, root, store, reconnectWs) {
  if (form.id === 'quick-record-form') {
    submitQuickRecord(root, store);
  } else if (form.dataset.wbRenameForm) {
    submitWbRename(form, store);
  } else if (form.id === 'new-comment-form') {
    submitNewComment(form, store);
  } else if (form.dataset.replyForm) {
    const reply = new FormData(form).get('reply');
    store.replyComment(form.dataset.replyForm, String(reply || ''));
  } else if (form.id === 'cloud-connect-form') {
    await handleCloudSubmit(form, store, reconnectWs);
  }
}

function commitEditedBlock(editNoteId, editId, val, store) {
  const note = store.noteById(editNoteId) || store.activeNote();
  const blk = (note?.blocks || []).find((b) => b.id === editId);
  store.ui.editingBlockId = null;
  if (note && blk) {
    const key = blk.kind === 'diagram' ? 'content' : 'text';
    if ((blk[key] || '') !== val) {
      store.updateBlockByNote(note.note_id, editId, { [key]: val }, '编辑正文块');
      return;
    }
  }
  store.emitUi();
}

function handleFocusOut(ev, store) {
  const target = ev.target;
  if (target.dataset?.noteTitle) {
    const noteId = target.dataset.noteTitle;
    const txt = target.textContent;
    setTimeout(() => store.renameNoteTitle(noteId, txt), 0);
    return;
  }
  if (target.dataset?.editBlock) {
    const val = target.value;
    const editId = target.dataset.editBlock;
    const editNote = target.dataset.editNote || store.activeNote()?.note_id;
    setTimeout(() => {
      if (store.ui.editingBlockId === editId) {
        commitEditedBlock(editNote, editId, val, store);
      }
    }, 0);
    return;
  }
  const canvasId = target.dataset?.canvasSrc;
  if (canvasId) {
    const val = target.value;
    const noteId = store.activeNote()?.note_id;
    setTimeout(() => {
      const blk = (store.noteById(noteId)?.blocks || []).find(
        (b) => b.id === canvasId
      );
      if (blk && (blk.content || '') !== val) {
        store.updateBlockByNote(noteId, canvasId, { content: val }, '更新画板');
      }
    }, 0);
  }
}

function handleEscapeKey(store) {
  if (store.ui.wbRenameTarget) {
    store.ui.wbRenameTarget = null;
    store.emitUi();
  } else if (store.ui.editingBlockId) {
    store.ui.editingBlockId = null;
    store.emitUi();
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

function bindGlobalShortcuts(root, store) {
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
      handleEscapeKey(store);
      return;
    }
    if (store.ui.modal === 'search') {
      handleSearchKeydown(ev, root, store);
    }
  });
}

function handleEditorKeydown(ev, store) {
  const ta = ev.target.closest?.('.typora-input');
  if (ta) {
    if ((ev.metaKey || ev.ctrlKey) && ev.key === 'Enter') {
      ev.preventDefault();
      commitEditedBlock(
        ta.dataset.editNote || store.activeNote()?.note_id,
        ta.dataset.editBlock,
        ta.value,
        store
      );
      return;
    }
    if (ev.key === 'Tab') {
      ev.preventDefault();
      const s = ta.selectionStart;
      ta.value = `${ta.value.slice(0, s)}  ${ta.value.slice(ta.selectionEnd)}`;
      ta.setSelectionRange(s + 2, s + 2);
    }
    return;
  }
  if (ev.target.dataset?.noteTitle && ev.key === 'Enter') {
    ev.preventDefault();
    ev.target.blur();
  }
}

function bindNativeBackHandler(store) {
  globalThis.__pocketNotesHandleBack = () => {
    const hasOverlay = Boolean(
      store.ui.wbRenameTarget ||
        store.ui.editingBlockId ||
        store.ui.fullscreenBlockId ||
        store.ui.modal ||
        store.ui.drawer ||
        store.ui.sidebarOpen
    );
    if (!hasOverlay) {
      return false;
    }
    handleEscapeKey(store);
    return true;
  };
}

export function bindShellEvents(root, store, reconnectWs) {
  const voice = new VoiceRecorderController(store);
  root.addEventListener('click', (ev) => {
    if (ev.target.closest('#voice-capture-btn')) {
      voice.toggle();
      return;
    }
    handleActionClick(ev.target, store);
  });
  root.addEventListener('keydown', (ev) => handleEditorKeydown(ev, store));
  root.addEventListener('paste', (ev) => {
    if (ev.target.dataset?.noteTitle) {
      ev.preventDefault();
      const plain = ev.clipboardData?.getData('text/plain') || '';
      document.execCommand?.('insertText', false, plain.replace(/\s+/g, ' '));
      return;
    }
    handleImagePaste(ev, store);
  });
  root.addEventListener('submit', (ev) => {
    ev.preventDefault();
    handleFormSubmit(ev.target, root, store, reconnectWs);
  });
  root.addEventListener('focusout', (ev) => handleFocusOut(ev, store));
  root.addEventListener('input', (ev) => {
    if (ev.target.classList?.contains('typora-input')) {
      autoResizeTextarea(ev.target);
    } else if (ev.target.id === 'global-search-input') {
      store.ui.searchQuery = ev.target.value;
      store.ui.searchIndex = 0;
      const listEl = root.querySelector('.cmd-list');
      if (listEl) {
        listEl.innerHTML = renderSearchResults(store);
      }
    }
  });
  bindWhiteboardDrag(root, store);
  bindGlobalShortcuts(root, store);
  bindNativeBackHandler(store);
}
