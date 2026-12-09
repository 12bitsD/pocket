import { parseQuickInput, uid } from '../domain/blocks.js';
import {
  RPC_NOTE_PATCH,
  buildExtractedDocPlan,
  buildExtractedRef,
  buildNewDoc
} from './collab-ops.js';
import { DEFAULT_PREFS, persistWorkspaceState } from './persistence.js';
import { NotesCollabStore } from './store-collab.js';

export { DEFAULT_PREFS };

const RPC_NOTE_APPEND = 'note.append';

export class NotesStore extends NotesCollabStore {
  constructor(initialState = null) {
    super(initialState);
    this._quietTimers = new Map();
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
    const note = this.activeNote();
    const idx = note ? note.blocks.findIndex((b) => b.id === blockId) : -1;
    if (idx < 0) {
      return;
    }
    const removed = structuredClone(note.blocks[idx]);
    note.blocks.splice(idx, 1);
    if (this.ui.editingBlockId === blockId) {
      this.ui.editingBlockId = null;
    }
    if (this.ui.fullscreenBlockId === blockId) {
      this.ui.fullscreenBlockId = null;
    }
    this.ui.rawBlockIds.delete(blockId);
    this.commitNote(note.note_id, '删除内容块');
    this.queueIfCloud(RPC_NOTE_PATCH, {
      ref: note.note_id,
      ops: [{ op: 'delete', block_id: blockId }],
      message: '删除内容块'
    });
    this.flash('已删除内容块', {
      undo: () => this.restoreDeletedBlock(note.note_id, idx, removed)
    });
  }

  restoreDeletedBlock(noteId, idx, removed) {
    const target = this.noteById(noteId);
    if (!target) {
      return;
    }
    target.blocks.splice(Math.min(idx, target.blocks.length), 0, removed);
    this.commitNote(target.note_id, '撤销删除内容块');
    this.queueIfCloud(RPC_NOTE_PATCH, {
      ref: target.note_id,
      blocks: target.blocks,
      message: '撤销删除内容块'
    });
  }

  createDoc(title = '无标题 Paper', collection = '随笔', initialBlocks = null) {
    const doc = {
      ...buildNewDoc(title, collection, initialBlocks),
      _localOnly: true
    };
    this.state.notes.unshift(doc);
    this.openNote(doc.note_id);
    const first = doc.blocks[0];
    if (first && !initialBlocks) {
      first.text = '';
      this.ui.editingBlockId = first.id;
      this.ui.caretTarget = { blockId: first.id, offset: 0 };
    }
    const params = {
      kind: 'doc',
      title: doc.title,
      collection,
      blocks: doc.blocks
    };
    this.queueIfCloud('note.create', params, { localNoteId: doc.note_id });
    this.emitUi();
    return doc;
  }

  insertBlockAfter(noteId, afterBlockId, block, message = '插入内容块') {
    const note = this.noteById(noteId);
    if (!note) {
      return null;
    }
    const blk = { id: uid('blk'), width: 'body', props: {}, ...block };
    const idx = note.blocks.findIndex((b) => b.id === afterBlockId);
    const at = idx < 0 ? note.blocks.length : idx + 1;
    note.blocks.splice(at, 0, blk);
    this.commitNote(note.note_id, message);
    this.queueIfCloud(RPC_NOTE_PATCH, {
      ref: note.note_id,
      blocks: note.blocks,
      message
    });
    return blk;
  }

  stageBlockText(noteId, blockId, text) {
    const note = this.noteById(noteId);
    const blk = note?.blocks.find((b) => b.id === blockId);
    if (blk) {
      blk.text = text;
    }
  }

  saveBlockQuiet(noteId, blockId, patch, message = '编辑正文') {
    const note = this.noteById(noteId);
    const idx = note ? note.blocks.findIndex((b) => b.id === blockId) : -1;
    if (idx < 0) {
      return;
    }
    note.blocks[idx] = { ...note.blocks[idx], ...patch };
    persistWorkspaceState(this.state);
    this.queueIfCloud(RPC_NOTE_PATCH, {
      ref: note.note_id,
      ops: [{ op: 'replace', block_id: blockId, block: note.blocks[idx] }],
      message
    });
  }

  saveBlockDebounced(note, blockId, patch) {
    const blk = note?.blocks.find((b) => b.id === blockId);
    if (!note || !blk) {
      return;
    }
    Object.assign(blk, patch);
    const noteId = note.note_id;
    globalThis.clearTimeout(this._quietTimers.get(blockId));
    const timer = globalThis.setTimeout(() => {
      this._quietTimers.delete(blockId);
      const latest = this.noteById(noteId)?.blocks.find(
        (b) => b.id === blockId
      );
      if (latest) {
        this.saveBlockQuiet(
          noteId,
          blockId,
          { content: latest.content },
          '调整白板节点'
        );
      }
    }, 280);
    this._quietTimers.set(blockId, timer);
  }

  updateNoteMeta(noteId, patch, message = '更新 Paper 元信息') {
    const note = this.noteById(noteId);
    if (!note) {
      return;
    }
    Object.assign(note, patch);
    this.commitNote(note.note_id, message);
    this.queueIfCloud('note.update_meta', { ref: note.note_id, ...patch });
  }

  removeEmptyBlock(noteId, blockId, message = '删除空段落') {
    const note = this.noteById(noteId);
    const idx = note ? note.blocks.findIndex((b) => b.id === blockId) : -1;
    if (!note || idx < 0) {
      return -1;
    }
    note.blocks.splice(idx, 1);
    this.commitNote(note.note_id, message);
    this.queueIfCloud(RPC_NOTE_PATCH, {
      ref: note.note_id,
      ops: [{ op: 'delete', block_id: blockId }],
      message
    });
    return idx;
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

  extractBlockToDoc(blockId) {
    const src = this.activeNote();
    const blk = (src?.blocks || []).find((b) => b.id === blockId);
    if (!src || !blk) {
      return null;
    }
    const plan = buildExtractedDocPlan(blk);
    const created = this.createDoc(plan.title, plan.collection, plan.init);
    this.appendBlockToNote(
      src.note_id,
      buildExtractedRef(created),
      `提炼块至 ${created.note_id}`
    );
    this.openNote(created.note_id);
    this.flash(`已提炼为 Paper「${created.title}」`);
    return created;
  }
}
