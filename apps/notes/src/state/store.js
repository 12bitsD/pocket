import { createSeedState } from '../domain/seed.js';
import { parseQuickInput, uid } from '../domain/blocks.js';
import {
  PRESET_DEFAULTS,
  applyProposalToState,
  buildCommentAddPayload,
  buildCommentRecord,
  buildExtractedDocPlan,
  buildExtractedRef,
  buildNewDoc,
  buildQueueEntry,
  buildReplyRecord,
  createInitialCloudState,
  createInitialUiState,
  withAppendedCommit
} from './collab-ops.js';
import {
  CLOUD_KEY,
  DEFAULT_PREFS,
  PREFS_KEY,
  STORAGE_KEY,
  safeReadJson,
  safeWriteJson
} from './persistence.js';

export { DEFAULT_PREFS };

const MAX_LOCAL_COMMITS = 30;
const RPC_NOTE_PATCH = 'note.patch';
const RPC_NOTE_APPEND = 'note.append';

export class NotesStore {
  constructor(initialState = null) {
    const saved = initialState || safeReadJson(STORAGE_KEY, null);
    this.state = saved || createSeedState();
    this.state.offlineQueue = this.state.offlineQueue || [];
    this.prefs = { ...DEFAULT_PREFS, ...safeReadJson(PREFS_KEY, {}) };
    this.cloud = createInitialCloudState(safeReadJson(CLOUD_KEY, {}));
    this.ui = createInitialUiState();
    this._syncing = false;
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
    const ok = safeWriteJson(STORAGE_KEY, this.state);
    safeWriteJson(PREFS_KEY, this.prefs);
    safeWriteJson(CLOUD_KEY, this.cloud);
    if (!ok && !this.ui.toast) {
      this.ui.toast = '本地存储空间不足，建议连接云端同步';
      this.emitToast();
    }
    this.emitUi();
  }

  activeNote() {
    return (
      this.state.notes.find((n) => n.note_id === this.state.activeNoteId) ||
      this.state.notes[0] ||
      null
    );
  }

  setSpace(space) {
    this.state.space = space;
    const match = this.state.notes.find((n) => n.kind === space);
    if (match) {
      this.state.activeNoteId = match.note_id;
    }
    this.resetNoteUi();
    this.emit();
  }

  resetNoteUi() {
    this.ui.editingBlockId = null;
    this.ui.diffCommitId = null;
    this.ui.commentBlockId = null;
  }

  openNote(noteId) {
    const found = this.state.notes.find((n) => n.note_id === noteId);
    if (!found) {
      return null;
    }
    this.state.activeNoteId = found.note_id;
    this.state.space = found.kind;
    this.ui.modal = null;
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

  flash(message) {
    this.ui.toast = message;
    this.emitToast();
    if (typeof globalThis.setTimeout === 'function') {
      globalThis.setTimeout(() => {
        if (this.ui.toast === message) {
          this.ui.toast = null;
          this.emitToast();
        }
      }, 2800);
    }
  }

  queueIfCloud(method, params, meta = null) {
    if (!this.cloud.baseUrl) {
      return;
    }
    this.enqueueMutation(method, params, meta);
    safeWriteJson(STORAGE_KEY, this.state);
    this._onQueue?.();
  }

  commitActive(message, author = 'me') {
    const note = this.activeNote();
    if (!note) {
      return null;
    }
    const res = withAppendedCommit(note, message, author, MAX_LOCAL_COMMITS);
    const idx = this.state.notes.findIndex((n) => n.note_id === note.note_id);
    if (idx >= 0) {
      this.state.notes[idx] = res.note;
    }
    this.emit();
    return res.commit;
  }

  appendQuickRecord(rawText) {
    const note = this.activeNote();
    const blk = parseQuickInput(rawText, note?.kind || 'record');
    return blk && note
      ? this.appendBlock(blk, `记录: ${blk.text.slice(0, 24)}`)
      : null;
  }

  appendBlock(block, message = '插入内容块') {
    const note = this.activeNote();
    if (!note) {
      return null;
    }
    const blk = { id: uid('blk'), width: 'body', props: {}, ...block };
    note.blocks.push(blk);
    this.commitActive(message);
    this.queueIfCloud(RPC_NOTE_APPEND, {
      ref: note.note_id,
      blocks: [blk],
      message
    });
    return blk;
  }

  updateBlock(blockId, patch, commitMsg = null) {
    const note = this.activeNote();
    const idx = note ? note.blocks.findIndex((b) => b.id === blockId) : -1;
    if (idx < 0) {
      return;
    }
    note.blocks[idx] = { ...note.blocks[idx], ...patch };
    if (!commitMsg) {
      this.emit();
      return;
    }
    this.commitActive(commitMsg);
    this.queueIfCloud(RPC_NOTE_PATCH, {
      ref: note.note_id,
      ops: [{ op: 'replace', block_id: blockId, block: note.blocks[idx] }],
      message: commitMsg
    });
  }

  deleteBlock(blockId) {
    const note = this.activeNote();
    if (!note) {
      return;
    }
    note.blocks = note.blocks.filter((b) => b.id !== blockId);
    this.commitActive('删除内容块');
    this.queueIfCloud(RPC_NOTE_PATCH, {
      ref: note.note_id,
      ops: [{ op: 'delete', block_id: blockId }],
      message: '删除内容块'
    });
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

  revertToCommit(commitId) {
    const note = this.activeNote();
    const target = (note?.commits || []).find((c) => c.commit_id === commitId);
    if (!note || !target || !Array.isArray(target.blocks)) {
      return false;
    }
    note.blocks = structuredClone(target.blocks);
    const msg = `回滚至 ${commitId.slice(0, 10)}`;
    this.commitActive(msg);
    const method = target._remote ? 'note.revert' : RPC_NOTE_PATCH;
    const params = target._remote
      ? { ref: note.note_id, commit_id: commitId }
      : { ref: note.note_id, blocks: note.blocks, message: msg };
    this.queueIfCloud(method, params);
    this.flash(`已回滚至版本 ${commitId.slice(0, 10)}`);
    return true;
  }

  mergeProposal(proposalId, { queue = true } = {}) {
    const merged = applyProposalToState(this.state, proposalId);
    if (!merged) {
      return false;
    }
    this.commitActive(`采纳提案: ${merged.prop.message}`, merged.prop.author);
    if (queue) {
      this.queueIfCloud('proposal.merge', { proposal_id: proposalId });
    }
    this.flash('已采纳提案并生成新版本');
    return true;
  }

  discardProposal(proposalId) {
    const prop = (this.state.proposals || []).find(
      (p) => p.proposal_id === proposalId
    );
    if (prop) {
      prop.status = 'discarded';
      this.emit();
      this.queueIfCloud('proposal.discard', { proposal_id: proposalId });
      this.flash('已忽略该提案');
    }
  }

  addComment(spec) {
    const cmt = buildCommentRecord(spec);
    if (!cmt) {
      return null;
    }
    this.state.comments = [...(this.state.comments || []), cmt];
    this.emit();
    this.queueIfCloud('comment.add', buildCommentAddPayload(cmt));
    return cmt;
  }

  replyComment(commentId, body, author = 'me') {
    const target = (this.state.comments || []).find(
      (c) => c.comment_id === commentId
    );
    const rep = buildReplyRecord(body, author);
    if (target && rep) {
      target.replies = [...(target.replies || []), rep];
      this.emit();
      this.queueIfCloud('comment.reply', {
        comment_id: commentId,
        body: rep.body
      });
    }
  }

  renameActiveTitle(nextTitle) {
    const note = this.activeNote();
    const clean = String(nextTitle || '').trim();
    if (note && clean && clean !== note.title) {
      note.title = clean;
      this.commitActive(`重命名: ${clean.slice(0, 24)}`);
      this.queueIfCloud('note.update_meta', {
        ref: note.note_id,
        title: clean
      });
    }
  }

  extractBlockToDoc(blockId) {
    const src = this.activeNote();
    const blk = (src?.blocks || []).find((b) => b.id === blockId);
    if (!src || !blk) {
      return null;
    }
    const plan = buildExtractedDocPlan(blk);
    const created = this.createDoc(plan.title, plan.collection, plan.init);
    this.state.activeNoteId = src.note_id;
    this.appendBlock(buildExtractedRef(created), `提炼块至 ${created.note_id}`);
    this.openNote(created.note_id);
    this.flash(`已提炼为文库文档「${created.title}」`);
    return created;
  }

  enqueueMutation(method, params, meta = null) {
    const prev = this.state.offlineQueue || [];
    this.state.offlineQueue = [...prev, buildQueueEntry(method, params, meta)];
  }

  resolveComment(commentId, { mergeProposalId = null } = {}) {
    if (mergeProposalId) {
      this.mergeProposal(mergeProposalId, { queue: false });
    }
    const target = (this.state.comments || []).find(
      (c) => c.comment_id === commentId
    );
    if (target) {
      target.status = 'resolved';
      this.emit();
      this.queueIfCloud('comment.resolve', {
        comment_id: commentId,
        merge_proposal_id: mergeProposalId
      });
      this.flash('批注已解决');
    }
  }
}
