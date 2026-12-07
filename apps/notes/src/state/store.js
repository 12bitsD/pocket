import { parseQuickInput, uid } from '../domain/blocks.js';
import { createSeedState } from '../domain/seed.js';
import {
  PRESET_DEFAULTS,
  buildNewDoc,
  buildQueueEntry,
  createInitialCloudState,
  createInitialUiState,
  withAppendedCommit
} from './collab-ops.js';
import {
  CLOUD_KEY,
  DEFAULT_PREFS,
  PREFS_KEY,
  QUEUE_KEY,
  STORAGE_KEY,
  isValidSavedState,
  persistWorkspaceState,
  safeReadJson,
  safeWriteJson
} from './persistence.js';
import {
  addStoreComment,
  deleteStoreBlock,
  discardStoreProposal,
  extractStoreBlockToDoc,
  mergeStoreProposal,
  replyStoreComment,
  resolveStoreComment,
  revertStoreToCommit
} from './store-collab.js';

export { DEFAULT_PREFS };

const MAX_LOCAL_COMMITS = 30;
const RPC_NOTE_PATCH = 'note.patch';
const RPC_NOTE_APPEND = 'note.append';

function loadInitialState(initialState) {
  if (isValidSavedState(initialState)) {
    return initialState;
  }
  const saved = safeReadJson(STORAGE_KEY, null);
  const state = isValidSavedState(saved) ? saved : createSeedState();
  const savedQueue = safeReadJson(QUEUE_KEY, null);
  state.offlineQueue = Array.isArray(savedQueue)
    ? savedQueue
    : state.offlineQueue || [];
  state.lastNoteIdBySpace = state.lastNoteIdBySpace || {};
  return state;
}

export class NotesStore {
  constructor(initialState = null) {
    this.state = loadInitialState(initialState);
    this.prefs = { ...DEFAULT_PREFS, ...safeReadJson(PREFS_KEY, {}) };
    this.cloud = createInitialCloudState(safeReadJson(CLOUD_KEY, {}));
    this.ui = createInitialUiState();
    this._syncing = false;
    this._resyncRequested = false;
    this._reverting = false;
    this._toastTimer = null;
    this._onQueue = null;
    this._listeners = new Set();
    this._toastListeners = new Set();
  }

  subscribe(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  subscribeToast(fn) {
    this._toastListeners.add(fn);
    return () => this._toastListeners.delete(fn);
  }

  emitUi() {
    this._listeners.forEach((fn) => fn(this));
  }

  emitToast() {
    this._toastListeners.forEach((fn) => fn(this.ui.toast));
  }

  emit() {
    const ok = persistWorkspaceState(this.state);
    safeWriteJson(PREFS_KEY, this.prefs);
    safeWriteJson(CLOUD_KEY, this.cloud);
    if (!ok && !this.ui.toast) {
      this.flash('本地存储空间不足，已精简旧版本缓存');
    }
    this.emitUi();
  }

  noteById(noteId) {
    return this.state.notes.find((n) => n.note_id === noteId) || null;
  }

  activeNote() {
    const exact = this.noteById(this.state.activeNoteId);
    if (exact && exact.kind === this.state.space) {
      return exact;
    }
    return (
      this.state.notes.find((n) => n.kind === this.state.space) ||
      exact ||
      this.state.notes[0] ||
      null
    );
  }

  setSpace(space) {
    this.state.space = space;
    const remembered = this.state.lastNoteIdBySpace?.[space];
    const target =
      (remembered && this.noteById(remembered)) ||
      this.state.notes.find((n) => n.kind === space);
    this.state.activeNoteId = target ? target.note_id : null;
    this.resetNoteUi();
    this.emit();
  }

  resetNoteUi() {
    this.ui.editingBlockId = null;
    this.ui.diffCommitId = null;
    this.ui.pendingRevertId = null;
    this.ui.commentBlockId = null;
    this.ui.commentQuote = '';
    this.ui.selectedWbNode = null;
    this.ui.wbRenameTarget = null;
  }

  openNote(noteId) {
    const found = this.noteById(noteId);
    if (!found) {
      return null;
    }
    this.state.activeNoteId = found.note_id;
    this.state.space = found.kind;
    this.state.lastNoteIdBySpace = {
      ...(this.state.lastNoteIdBySpace || {}),
      [found.kind]: found.note_id
    };
    this.ui.modal = null;
    this.ui.sidebarOpen = false;
    this.resetNoteUi();
    this.emit();
    return found;
  }

  updatePrefs(patch) {
    const extra =
      patch.preset && PRESET_DEFAULTS[patch.preset]
        ? PRESET_DEFAULTS[patch.preset]
        : {};
    this.prefs = { ...this.prefs, ...extra, ...patch };
    this.emit();
  }

  updateCloud(patch) {
    this.cloud = { ...this.cloud, ...patch };
    this.emit();
  }

  resetLocalForCloudSwitch() {
    this.state.offlineQueue = [];
    this.state.notes = this.state.notes.filter((n) => !n._remote);
    this.ui.cloudDiffCache.clear();
    this.emit();
  }

  flash(message, { undo = null } = {}) {
    if (this._toastTimer) {
      globalThis.clearTimeout(this._toastTimer);
      this._toastTimer = null;
    }
    this.ui.lastUndo = undo;
    this.ui.toast = undo ? { text: message, canUndo: true } : message;
    this.emitToast();
    if (typeof globalThis.setTimeout === 'function') {
      this._toastTimer = globalThis.setTimeout(() => {
        this._toastTimer = null;
        this.ui.toast = null;
        this.ui.lastUndo = null;
        this.emitToast();
      }, undo ? 5000 : 2800);
    }
  }

  undoLast() {
    const action = this.ui.lastUndo;
    if (!action) {
      return false;
    }
    this.ui.lastUndo = null;
    this.ui.toast = null;
    action();
    this.emitToast();
    return true;
  }

  queueIfCloud(method, params, meta = null) {
    if (!this.cloud.baseUrl) {
      return;
    }
    this.enqueueMutation(method, params, meta);
    safeWriteJson(QUEUE_KEY, this.state.offlineQueue);
    this._onQueue?.();
  }

  commitNote(noteId, message, author = 'me') {
    const idx = this.state.notes.findIndex((n) => n.note_id === noteId);
    if (idx < 0) {
      return null;
    }
    const res = withAppendedCommit(
      this.state.notes[idx],
      message,
      author,
      MAX_LOCAL_COMMITS
    );
    this.state.notes[idx] = res.note;
    this.emit();
    return res.commit;
  }

  commitActive(message, author = 'me') {
    const note = this.activeNote();
    return note ? this.commitNote(note.note_id, message, author) : null;
  }

  appendQuickRecord(rawText) {
    const note = this.activeNote();
    const blk = parseQuickInput(rawText, note?.kind || 'record');
    return blk && note
      ? this.appendBlock(blk, `记录: ${blk.text.slice(0, 24)}`)
      : null;
  }

  appendBlockToNote(noteId, block, message = '插入内容块') {
    const note = this.noteById(noteId);
    if (!note) {
      return null;
    }
    const blk = { id: uid('blk'), width: 'body', props: {}, ...block };
    note.blocks.push(blk);
    this.commitNote(note.note_id, message);
    this.queueIfCloud(RPC_NOTE_APPEND, {
      ref: note.note_id,
      blocks: [blk],
      message
    });
    return blk;
  }

  appendBlock(block, message = '插入内容块') {
    const note = this.activeNote();
    return note ? this.appendBlockToNote(note.note_id, block, message) : null;
  }

  updateBlockByNote(noteId, blockId, patch, commitMsg = null) {
    const note = this.noteById(noteId);
    const idx = note ? note.blocks.findIndex((b) => b.id === blockId) : -1;
    if (idx < 0) {
      return;
    }
    note.blocks[idx] = { ...note.blocks[idx], ...patch };
    if (!commitMsg) {
      this.emit();
      return;
    }
    this.commitNote(note.note_id, commitMsg);
    this.queueIfCloud(RPC_NOTE_PATCH, {
      ref: note.note_id,
      ops: [{ op: 'replace', block_id: blockId, block: note.blocks[idx] }],
      message: commitMsg
    });
  }

  updateBlock(blockId, patch, commitMsg = null) {
    const note = this.activeNote();
    if (note) {
      this.updateBlockByNote(note.note_id, blockId, patch, commitMsg);
    }
  }

  deleteBlock(blockId) {
    return deleteStoreBlock(this, blockId);
  }

  createDoc(title, collection = '', initialBlocks = null) {
    const doc = {
      ...buildNewDoc(title, collection, initialBlocks),
      _localOnly: true
    };
    this.state.notes.unshift(doc);
    this.openNote(doc.note_id);
    const params = {
      kind: 'doc',
      title: doc.title,
      collection,
      blocks: doc.blocks
    };
    this.queueIfCloud('note.create', params, { localNoteId: doc.note_id });
    return doc;
  }

  renameNoteTitle(noteId, nextTitle) {
    const note = this.noteById(noteId);
    const clean = String(nextTitle || '').trim();
    if (note && clean && clean !== note.title) {
      note.title = clean;
      this.commitNote(note.note_id, `重命名: ${clean.slice(0, 24)}`);
      this.queueIfCloud('note.update_meta', {
        ref: note.note_id,
        title: clean
      });
    }
  }

  renameActiveTitle(nextTitle) {
    const note = this.activeNote();
    if (note) {
      this.renameNoteTitle(note.note_id, nextTitle);
    }
  }

  enqueueMutation(method, params, meta = null) {
    const prev = this.state.offlineQueue || [];
    this.state.offlineQueue = [...prev, buildQueueEntry(method, params, meta)];
  }

  revertToCommit(commitId) {
    return revertStoreToCommit(this, commitId);
  }

  mergeProposal(proposalId, opts) {
    return mergeStoreProposal(this, proposalId, opts);
  }

  discardProposal(proposalId) {
    return discardStoreProposal(this, proposalId);
  }

  addComment(spec) {
    return addStoreComment(this, spec);
  }

  replyComment(commentId, body, author = 'me') {
    return replyStoreComment(this, commentId, body, author);
  }

  resolveComment(commentId, opts) {
    return resolveStoreComment(this, commentId, opts);
  }

  extractBlockToDoc(blockId) {
    return extractStoreBlockToDoc(this, blockId);
  }
}
