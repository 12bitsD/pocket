import { parseTagList } from '../domain/papers.js';
import { handleCloudSubmit } from './actions.js';

function scrollBlockIntoView(root, blockId) {
  const sel = `[data-block-wrap="${CSS.escape(blockId)}"]`;
  root.querySelector(sel)?.scrollIntoView?.({
    behavior: 'smooth',
    block: 'nearest'
  });
}

export function submitQuickRecord(root, store) {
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
    scrollBlockIntoView(root, added.id);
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

export async function handleFormSubmit(form, root, store, reconnectWs) {
  if (form.id === 'quick-record-form') {
    submitQuickRecord(root, store);
  } else if (form.id === 'new-comment-form') {
    submitNewComment(form, store);
  } else if (form.dataset.replyForm) {
    const reply = new FormData(form).get('reply');
    store.replyComment(form.dataset.replyForm, String(reply || ''));
  } else if (form.id === 'cloud-connect-form') {
    await handleCloudSubmit(form, store, reconnectWs);
  }
}

function persistBlockValue(store, editNoteId, editId, val) {
  const note = store.noteById(editNoteId) || store.activeNote();
  const blk = (note?.blocks || []).find((b) => b.id === editId);
  if (!note || !blk) {
    return false;
  }
  const key = blk.kind === 'diagram' ? 'content' : 'text';
  if ((blk[key] || '') === val && !store.hasStagedBlock?.(editId)) {
    return false;
  }
  store.updateBlockByNote(
    note.note_id, editId, { [key]: val }, '编辑正文块'
  );
  return true;
}

export function commitEditedBlock(editNoteId, editId, val, store) {
  const wasEditing = store.ui.editingBlockId === editId;
  if (wasEditing) {
    store.ui.editingBlockId = null;
  }
  if (!persistBlockValue(store, editNoteId, editId, val) && wasEditing) {
    store.emitUi();
  }
}

function flushTagInput(target, store) {
  if (!target.isConnected) {
    return;
  }
  const noteId = target.dataset.tagInput;
  const tags = parseTagList(target.value);
  setTimeout(() => {
    const note = store.noteById(noteId);
    if (!note) {
      return;
    }
    const wasEditing = store.ui.tagEditNoteId === noteId;
    store.ui.tagEditNoteId = null;
    if (JSON.stringify(note.tags || []) !== JSON.stringify(tags)) {
      store.updateNoteMeta(noteId, { tags }, '更新标签');
    } else if (wasEditing) {
      store.emitUi();
    }
  }, 0);
}

function flushCanvasSource(target, store) {
  if (!target.isConnected) {
    return;
  }
  const canvasId = target.dataset.canvasSrc;
  const val = target.value;
  const noteId = store.activeNote()?.note_id;
  setTimeout(() => {
    const blk = (store.noteById(noteId)?.blocks || []).find(
      (b) => b.id === canvasId
    );
    if (blk && (blk.content || '') !== val) {
      store.updateBlockByNote(
        noteId, canvasId, { content: val }, '更新画板'
      );
    }
  }, 0);
}

function flushTextarea(target, store, typing) {
  if (!target.isConnected || target.dataset?.composing === '1') {
    return;
  }
  const val = target.value;
  const editId = target.dataset.editBlock;
  const editNote = target.dataset.editNote || store.activeNote()?.note_id;
  setTimeout(() => {
    if (globalThis.document?.activeElement === target) {
      return;
    }
    typing?.flushPending(editId);
    commitEditedBlock(editNote, editId, val, store);
  }, 0);
}

export function handleFocusOut(ev, store, typing) {
  const target = ev.target;
  if (target.dataset?.tagInput) {
    flushTagInput(target, store);
  } else if (target.dataset?.noteTitle) {
    const noteId = target.dataset.noteTitle;
    const txt = target.textContent;
    setTimeout(() => store.renameNoteTitle(noteId, txt), 0);
  } else if (target.dataset?.editBlock) {
    flushTextarea(target, store, typing);
  } else if (target.dataset?.canvasSrc) {
    flushCanvasSource(target, store);
  }
}
