import { parseQuickInput, uid } from '../domain/blocks.js';
import {
  RPC_NOTE_PATCH,
  applyProposalToState,
  buildCommentAddPayload,
  buildCommentRecord,
  buildExtractedDocPlan,
  buildExtractedRef,
  buildNewDoc,
  buildReplyRecord
} from './collab-ops.js';
import { DEFAULT_PREFS } from './persistence.js';
import { NotesStoreBase } from './store-base.js';

export { DEFAULT_PREFS };

const RPC_NOTE_APPEND = 'note.append';

export class NotesStore extends NotesStoreBase {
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

  revertToCommit(commitId) {
    const note = this.activeNote();
    const target = (note?.commits || []).find((c) => c.commit_id === commitId);
    if (!note || !target || !Array.isArray(target.blocks)) {
      return false;
    }
    note.blocks = structuredClone(target.blocks);
    const msg = `回滚至 ${commitId.slice(0, 10)}`;
    this.commitNote(note.note_id, msg);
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
    this.commitNote(
      merged.note.note_id,
      `采纳提案: ${merged.prop.message}`,
      merged.prop.author
    );
    if (queue) {
      this.queueIfCloud('proposal.merge', { proposal_id: proposalId });
    }
    this.flash('已采纳提案并生成新版本');
    return true;
  }

  discardProposal(proposalId) {
    const prop = (this.state.proposals || []).find(
      (p) => p.proposal_id === proposalId && p.status === 'open'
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
    this.queueIfCloud('comment.add', buildCommentAddPayload(cmt), {
      localCommentId: cmt.comment_id
    });
    return cmt;
  }

  replyComment(commentId, body, author = 'me') {
    const target = (this.state.comments || []).find(
      (c) => c.comment_id === commentId
    );
    const rep = buildReplyRecord(body, author);
    if (target && rep) {
      target.replies = [...(target.replies || []), rep];
      if (target.status === 'resolved') {
        target.status = 'open';
      }
      this.emit();
      this.queueIfCloud('comment.reply', {
        comment_id: commentId,
        body: rep.body
      });
    }
  }

  resolveComment(
    commentId,
    { mergeProposalId = null, status = 'resolved' } = {}
  ) {
    const target = (this.state.comments || []).find(
      (c) => c.comment_id === commentId
    );
    if (!target) {
      return;
    }
    if (
      mergeProposalId &&
      status === 'resolved' &&
      !this.mergeProposal(mergeProposalId, { queue: false })
    ) {
      return;
    }
    target.status = status;
    this.emit();
    this.queueIfCloud('comment.resolve', {
      comment_id: commentId,
      status,
      merge_proposal_id: status === 'resolved' ? mergeProposalId : null
    });
    this.flash(status === 'open' ? '批注已重新打开' : '批注已解决');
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
    this.flash(`已提炼为文库文档「${created.title}」`);
    return created;
  }
}
