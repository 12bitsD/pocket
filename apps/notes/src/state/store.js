import { createSeedState } from '../domain/seed.js';
import { parseQuickInput, uid } from '../domain/blocks.js';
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
    const nowIso = new Date().toISOString();
    const noteId = uid('doc');
    const initBlocks = [
      {
        id: uid('blk'),
        kind: 'paragraph',
        width: 'body',
        text: '在这里开始写作，支持 Markdown 实时渲染、`$公式$`、HTML 交互画板与自由白板。',
        props: {}
      }
    ];
    const doc = {
      note_id: noteId,
      kind: 'doc',
      slug: null,
      title: title.trim() || '未命名文档',
      anchor_date: null,
      collection,
      tags: [],
      summary: '',
      write_policy: 'direct',
      pinned: false,
      head_commit_id: uid('cmt'),
      updated_at: nowIso,
      blocks: initBlocks,
      commits: []
    };
    doc.commits.push({
      commit_id: doc.head_commit_id,
      parent_commit_id: null,
      author: 'me',
      source: 'web',
      message: '创建文档',
      created_at: nowIso,
      blocks: structuredClone(initBlocks)
    });
    this.state.notes.unshift(doc);
    this.openNote(noteId);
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

  addComment({ noteId, blockId = null, quote = '', body, author = 'me' }) {
    const clean = String(body ?? '').trim();
    if (!clean) {
      return null;
    }
    let anchorKind = 'doc';
    if (quote) {
      anchorKind = 'range';
    } else if (blockId) {
      anchorKind = 'block';
    }
    const cmt = {
      comment_id: uid('cmt'),
      note_id: noteId,
      anchor_kind: anchorKind,
      block_id: blockId,
      quote_exact: quote,
      author,
      body: clean,
      status: 'open',
      proposal_id: null,
      replies: [],
      created_at: new Date().toISOString()
    };
    this.state.comments = [...(this.state.comments || []), cmt];
    this.emit();
    return cmt;
  }

  replyComment(commentId, body, author = 'me') {
    const target = (this.state.comments || []).find(
      (c) => c.comment_id === commentId
    );
    if (!target || !String(body ?? '').trim()) {
      return;
    }
    target.replies = [
      ...(target.replies || []),
      {
        comment_id: uid('rep'),
        author,
        body: String(body).trim(),
        created_at: new Date().toISOString()
      }
    ];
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
