import { createSeedState } from '../domain/seed.js';
import { localIsoDate } from '../domain/events-view.js';
import { buildQueueEntry, withAppendedCommit } from './collab-ops.js';
import {
  CLOUD_KEY,
  DEFAULT_PREFS,
  PREFS_KEY,
  PRESET_DEFAULTS,
  QUEUE_KEY,
  STORAGE_KEY,
  createInitialCloudState,
  createInitialUiState,
  isValidSavedState,
  persistWorkspaceState,
  safeReadJson,
  safeWriteJson
} from './persistence.js';

const MAX_LOCAL_COMMITS = 30;

function isSingleReplace(entry, params) {
  const ops = entry?.params?.ops;
  const next = params?.ops;
  return Boolean(
    ops?.length === 1 &&
    next?.length === 1 &&
    ops[0]?.op === 'replace' &&
    next[0]?.op === 'replace' &&
    ops[0]?.block_id === next[0]?.block_id
  );
}

function canCoalescePatch(last, method, params) {
  return Boolean(
    method === 'note.patch' &&
    last?.method === 'note.patch' &&
    last.params?.ref === params?.ref &&
    isSingleReplace(last, params)
  );
}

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
  state.today = localIsoDate();
  return state;
}

export class NotesStoreBase {
  constructor(initialState = null) {
    this.state = loadInitialState(initialState);
    this.prefs = { ...DEFAULT_PREFS, ...safeReadJson(PREFS_KEY, {}) };
    this.cloud = createInitialCloudState(safeReadJson(CLOUD_KEY, {}));
    this.ui = createInitialUiState();
    this._toastTimer = null;
    this._onQueue = null;
    this._flushPendingEdits = null;
    this._listeners = new Set();
    this._toastListeners = new Set();
  }

  setQueueHandler(fn) {
    this._onQueue = typeof fn === 'function' ? fn : null;
  }

  setPendingEditFlusher(fn) {
    this._flushPendingEdits = typeof fn === 'function' ? fn : null;
  }

  discardPendingEdits() {
    this._flushPendingEdits?.();
  }

  setStubLoader(fn) {
    this._onOpenStub = typeof fn === 'function' ? fn : null;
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
    this.ui.view = space === 'doc' ? 'home' : 'editor';
    this.resetNoteUi();
    this.emit();
  }

  showPapersHome() {
    this.state.space = 'doc';
    this.ui.view = 'home';
    this.ui.sidebarOpen = false;
    this.resetNoteUi();
    this.emit();
  }

  setPaperFilter(patch) {
    this.ui.paperFilter = { ...this.ui.paperFilter, ...patch };
    this.emitUi();
  }

  resetNoteUi() {
    this.ui.editingBlockId = null;
    this.ui.caretTarget = null;
    this.ui.tagEditNoteId = null;
    this.ui.diffCommitId = null;
    this.ui.pendingRevertId = null;
    this.ui.commentBlockId = null;
    this.ui.commentQuote = '';
  }

  openModal(name) {
    this.ui.fullscreenBlockId = null;
    this.ui.editingBlockId = null;
    this.ui.caretTarget = null;
    this.ui.drawer = null;
    this.ui.sidebarOpen = false;
    this.ui.searchIndex = 0;
    this.ui.modal = name;
    this.emitUi();
  }

  openDrawer(name, { commentBlockId = undefined, commentQuote = '' } = {}) {
    this.ui.fullscreenBlockId = null;
    this.ui.editingBlockId = null;
    this.ui.caretTarget = null;
    this.ui.modal = null;
    this.ui.sidebarOpen = false;
    this.ui.pendingRevertId = null;
    if (commentBlockId !== undefined) {
      this.ui.commentBlockId = commentBlockId;
      this.ui.commentQuote = commentQuote;
    }
    this.ui.drawer = name;
    this.emitUi();
  }

  closeOverlays() {
    this.ui.modal = null;
    this.ui.drawer = null;
    this.ui.sidebarOpen = false;
    this.ui.commentBlockId = null;
    this.ui.commentQuote = '';
    this.ui.pendingRevertId = null;
    this.emitUi();
  }

  openNote(noteId) {
    const found = this.noteById(noteId);
    if (!found) {
      return null;
    }
    this.state.activeNoteId = found.note_id;
    this.state.space = found.kind;
    this.ui.view = 'editor';
    this.state.lastNoteIdBySpace = {
      ...(this.state.lastNoteIdBySpace || {}),
      [found.kind]: found.note_id
    };
    this.ui.modal = null;
    this.ui.sidebarOpen = false;
    this.resetNoteUi();
    this.emit();
    if (found._stub) {
      this._onOpenStub?.(found);
    }
    return found;
  }

  updatePrefs(patch) {
    const extra =
      patch.preset && PRESET_DEFAULTS[patch.preset]
        ? PRESET_DEFAULTS[patch.preset]
        : {};
    this.prefs = { ...this.prefs, ...extra, ...patch };
    safeWriteJson(PREFS_KEY, this.prefs);
    this.emitUi();
  }

  updateCloud(patch) {
    this.cloud = { ...this.cloud, ...patch };
    safeWriteJson(CLOUD_KEY, this.cloud);
    this.emitUi();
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

  enqueueMutation(method, params, meta = null) {
    const prev = this.state.offlineQueue || [];
    const last = prev[prev.length - 1];
    if (canCoalescePatch(last, method, params)) {
      const mergedParams = {
        ...params,
        message: last.params.message || params.message
      };
      const merged = buildQueueEntry(method, mergedParams, meta);
      this.state.offlineQueue = [...prev.slice(0, -1), merged];
      return;
    }
    this.state.offlineQueue = [...prev, buildQueueEntry(method, params, meta)];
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
}
