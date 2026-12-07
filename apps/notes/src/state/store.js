import { createSeedState } from '../domain/seed.js';
import { parseQuickInput, uid } from '../domain/blocks.js';
import {
  buildCommentRecord,
  buildExtractedRef,
  buildNewDoc,
  buildReplyRecord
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

export class NotesStore {
  constructor(initialState = null) {
    const saved = initialState || safeReadJson(STORAGE_KEY, null);
    this.state = saved || createSeedState();
    this.state.offlineQueue = this.state.offlineQueue || [];
    this.prefs = { ...DEFAULT_PREFS, ...safeReadJson(PREFS_KEY, {}) };
    this.cloud = {
      baseUrl: '',
      namespace: 'default',
      token: '',
      status: 'local',
      ...safeReadJson(CLOUD_KEY, {})
    };
    this.ui = {
      editingBlockId: null,
      drawer: null, // 'history' | 'comments' | 'proposals' | null
      modal: null, // 'search' | 'theme' | 'pdf' | 'cloud' | null
      searchQuery: '',
      diffCommitId: null,
      rawBlockIds: new Set(),
      fullscreenBlockId: null,
      toast: null
    };
    this._listeners = new Set();
  }

  subscribe(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  emit() {
    safeWriteJson(STORAGE_KEY, this.state);
    safeWriteJson(PREFS_KEY, this.prefs);
    safeWriteJson(CLOUD_KEY, this.cloud);
    for (const fn of this._listeners) {
      fn(this);
    }
  }

  activeNote() {
    const found = this.state.notes.find(
      (n) => n.note_id === this.state.activeNoteId
    );
    return found || this.state.notes[0] || null;
  }

  setSpace(space) {
    this.state.space = space;
    const match = this.state.notes.find((n) => n.kind === space);
    if (match) {
      this.state.activeNoteId = match.note_id;
    }
    this.ui.editingBlockId = null;
    this.emit();
  }

  openNote(noteId) {
    const found = this.state.notes.find((n) => n.note_id === noteId);
    if (!found) {
      return;
    }
    this.state.activeNoteId = found.note_id;
    this.state.space = found.kind;
    this.ui.editingBlockId = null;
    this.ui.modal = null;
    this.emit();
  }

  updatePrefs(patch) {
    this.prefs = { ...this.prefs, ...patch };
    this.emit();
  }

  updateCloud(patch) {
    this.cloud = { ...this.cloud, ...patch };
    this.emit();
  }

  flash(message) {
    this.ui.toast = message;
    this.emit();
    if (typeof globalThis.setTimeout === 'function') {
      globalThis.setTimeout(() => {
        if (this.ui.toast === message) {
          this.ui.toast = null;
          this.emit();
        }
      }, 2800);
    }
  }

  commitActive(message, author = 'me') {
    const note = this.activeNote();
    if (!note) {
      return null;
    }
    const commitId = uid('cmt');
    const nowIso = new Date().toISOString();
    const commit = {
      commit_id: commitId,
      parent_commit_id: note.head_commit_id || null,
      author,
      source: author.startsWith('@') ? 'agent' : 'web',
      message,
      created_at: nowIso,
      blocks: structuredClone(note.blocks)
    };
    note.commits = [...(note.commits || []), commit];
    note.head_commit_id = commitId;
    note.updated_at = nowIso;
    this.emit();
    return commit;
  }

  appendQuickRecord(rawText) {
    const blk = parseQuickInput(rawText);
    const note = this.activeNote();
    if (!blk || !note) {
      return null;
    }
    note.blocks.push(blk);
    this.commitActive(`记录: ${blk.text.slice(0, 24)}`);
    return blk;
  }

  appendBlock(block, message = '插入内容块') {
    const note = this.activeNote();
    if (!note) {
      return null;
    }
    const normalized = { id: uid('blk'), width: 'body', props: {}, ...block };
    note.blocks.push(normalized);
    this.commitActive(message);
    return normalized;
  }

  updateBlock(blockId, patch, commitMsg = null) {
    const note = this.activeNote();
    if (!note) {
      return;
    }
    const idx = note.blocks.findIndex((b) => b.id === blockId);
    if (idx < 0) {
      return;
    }
    note.blocks[idx] = { ...note.blocks[idx], ...patch };
    if (commitMsg) {
      this.commitActive(commitMsg);
    } else {
      this.emit();
    }
  }

  deleteBlock(blockId) {
    const note = this.activeNote();
    if (!note) {
      return;
    }
    note.blocks = note.blocks.filter((b) => b.id !== blockId);
    this.commitActive('删除内容块');
  }

  createDoc(title, collection = '') {
    const doc = buildNewDoc(title, collection);
    this.state.notes.unshift(doc);
    this.openNote(doc.note_id);
    return doc;
  }

  revertToCommit(commitId) {
    const note = this.activeNote();
    const target = (note?.commits || []).find((c) => c.commit_id === commitId);
    if (!note || !target) {
      return false;
    }
    note.blocks = structuredClone(target.blocks);
    this.commitActive(`回滚至 ${commitId.slice(0, 10)}`);
    this.flash(`已回滚至版本 ${commitId.slice(0, 10)}`);
    return true;
  }

  mergeProposal(proposalId) {
    const prop = (this.state.proposals || []).find(
      (p) => p.proposal_id === proposalId && p.status === 'open'
    );
    if (!prop) {
      return false;
    }
    const note = this.state.notes.find((n) => n.note_id === prop.note_id);
    if (!note) {
      return false;
    }
    note.blocks = structuredClone(prop.preview_blocks);
    prop.status = 'merged';
    this.state.activeNoteId = note.note_id;
    this.commitActive(`采纳提案: ${prop.message}`, prop.author);
    this.flash('已采纳提案并生成新版本');
    return true;
  }

  discardProposal(proposalId) {
    const prop = (this.state.proposals || []).find(
      (p) => p.proposal_id === proposalId
    );
    if (!prop) {
      return;
    }
    prop.status = 'discarded';
    this.flash('已忽略该提案');
  }

  addComment(spec) {
    const cmt = buildCommentRecord(spec);
    if (!cmt) {
      return null;
    }
    this.state.comments = [...(this.state.comments || []), cmt];
    this.emit();
    return cmt;
  }

  replyComment(commentId, body, author = 'me') {
    const target = (this.state.comments || []).find(
      (c) => c.comment_id === commentId
    );
    const rep = buildReplyRecord(body, author);
    if (!target || !rep) {
      return;
    }
    target.replies = [...(target.replies || []), rep];
    this.emit();
  }

  renameActiveTitle(nextTitle) {
    const note = this.activeNote();
    const clean = String(nextTitle || '').trim();
    if (!note || !clean || clean === note.title) {
      return;
    }
    note.title = clean;
    this.commitActive(`重命名: ${clean.slice(0, 24)}`);
  }

  extractBlockToDoc(blockId) {
    const src = this.activeNote();
    const blk = (src?.blocks || []).find((b) => b.id === blockId);
    if (!src || !blk) {
      return null;
    }
    const created = this.createDoc(
      String(blk.text || '提炼文档').slice(0, 28),
      '从记录提炼'
    );
    created.blocks = [
      { id: uid('blk'), kind: 'paragraph', width: 'body', text: blk.text }
    ];
    this.commitActive(`从 ${src.note_id} 提炼`);
    this.state.activeNoteId = src.note_id;
    src.blocks.push(buildExtractedRef(created));
    this.commitActive(`提炼块至 ${created.note_id}`);
    this.openNote(created.note_id);
    this.flash(`已提炼为文库文档「${created.title}」`);
    return created;
  }

  enqueueMutation(method, params) {
    const entry = {
      requestId: uid('req'),
      method,
      params,
      queuedAt: Date.now()
    };
    this.state.offlineQueue = [...(this.state.offlineQueue || []), entry];
    this.emit();
  }

  resolveComment(commentId, { mergeProposalId = null } = {}) {
    if (mergeProposalId) {
      this.mergeProposal(mergeProposalId);
    }
    const target = (this.state.comments || []).find(
      (c) => c.comment_id === commentId
    );
    if (target) {
      target.status = 'resolved';
      this.emit();
    }
  }
}
