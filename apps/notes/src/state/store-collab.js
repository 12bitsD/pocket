import {
  applyProposalToState,
  buildCommentAddPayload,
  buildCommentRecord,
  buildExtractedDocPlan,
  buildExtractedRef,
  buildReplyRecord
} from './collab-ops.js';

const RPC_NOTE_PATCH = 'note.patch';

export function revertStoreToCommit(store, commitId) {
  const note = store.activeNote();
  const target = (note?.commits || []).find((c) => c.commit_id === commitId);
  if (!note || !target || !Array.isArray(target.blocks)) {
    return false;
  }
  note.blocks = structuredClone(target.blocks);
  const msg = `回滚至 ${commitId.slice(0, 10)}`;
  store.commitNote(note.note_id, msg);
  const method = target._remote ? 'note.revert' : RPC_NOTE_PATCH;
  const params = target._remote
    ? { ref: note.note_id, commit_id: commitId }
    : { ref: note.note_id, blocks: note.blocks, message: msg };
  store.queueIfCloud(method, params);
  store.flash(`已回滚至版本 ${commitId.slice(0, 10)}`);
  return true;
}

export function mergeStoreProposal(store, proposalId, { queue = true } = {}) {
  const merged = applyProposalToState(store.state, proposalId);
  if (!merged) {
    return false;
  }
  store.commitNote(
    merged.note.note_id,
    `采纳提案: ${merged.prop.message}`,
    merged.prop.author
  );
  if (queue) {
    store.queueIfCloud('proposal.merge', { proposal_id: proposalId });
  }
  store.flash('已采纳提案并生成新版本');
  return true;
}

export function discardStoreProposal(store, proposalId) {
  const prop = (store.state.proposals || []).find(
    (p) => p.proposal_id === proposalId && p.status === 'open'
  );
  if (prop) {
    prop.status = 'discarded';
    store.emit();
    store.queueIfCloud('proposal.discard', { proposal_id: proposalId });
    store.flash('已忽略该提案');
  }
}

export function addStoreComment(store, spec) {
  const cmt = buildCommentRecord(spec);
  if (!cmt) {
    return null;
  }
  store.state.comments = [...(store.state.comments || []), cmt];
  store.emit();
  store.queueIfCloud('comment.add', buildCommentAddPayload(cmt), {
    localCommentId: cmt.comment_id
  });
  return cmt;
}

export function replyStoreComment(store, commentId, body, author = 'me') {
  const target = (store.state.comments || []).find(
    (c) => c.comment_id === commentId
  );
  const rep = buildReplyRecord(body, author);
  if (target && rep) {
    target.replies = [...(target.replies || []), rep];
    if (target.status === 'resolved') {
      target.status = 'open';
    }
    store.emit();
    store.queueIfCloud('comment.reply', {
      comment_id: commentId,
      body: rep.body
    });
  }
}

export function resolveStoreComment(
  store,
  commentId,
  { mergeProposalId = null, status = 'resolved' } = {}
) {
  const target = (store.state.comments || []).find(
    (c) => c.comment_id === commentId
  );
  if (!target) {
    return;
  }
  if (mergeProposalId && status === 'resolved') {
    const ok = store.mergeProposal(mergeProposalId, { queue: false });
    if (!ok) {
      return;
    }
  }
  target.status = status;
  store.emit();
  store.queueIfCloud('comment.resolve', {
    comment_id: commentId,
    status,
    merge_proposal_id: status === 'resolved' ? mergeProposalId : null
  });
  store.flash(status === 'open' ? '批注已重新打开' : '批注已解决');
}

export function deleteStoreBlock(store, blockId) {
  const note = store.activeNote();
  const idx = note ? note.blocks.findIndex((b) => b.id === blockId) : -1;
  if (idx < 0) {
    return;
  }
  const removed = structuredClone(note.blocks[idx]);
  note.blocks.splice(idx, 1);
  if (store.ui.editingBlockId === blockId) {
    store.ui.editingBlockId = null;
  }
  if (store.ui.fullscreenBlockId === blockId) {
    store.ui.fullscreenBlockId = null;
  }
  store.ui.rawBlockIds.delete(blockId);
  store.commitNote(note.note_id, '删除内容块');
  store.queueIfCloud(RPC_NOTE_PATCH, {
    ref: note.note_id,
    ops: [{ op: 'delete', block_id: blockId }],
    message: '删除内容块'
  });
  store.flash('已删除内容块', {
    undo: () => {
      const target = store.noteById(note.note_id);
      if (!target) {
        return;
      }
      target.blocks.splice(Math.min(idx, target.blocks.length), 0, removed);
      store.commitNote(target.note_id, '撤销删除内容块');
      store.queueIfCloud(RPC_NOTE_PATCH, {
        ref: target.note_id,
        blocks: target.blocks,
        message: '撤销删除内容块'
      });
    }
  });
}

export function extractStoreBlockToDoc(store, blockId) {
  const src = store.activeNote();
  const blk = (src?.blocks || []).find((b) => b.id === blockId);
  if (!src || !blk) {
    return null;
  }
  const plan = buildExtractedDocPlan(blk);
  const created = store.createDoc(plan.title, plan.collection, plan.init);
  store.appendBlockToNote(
    src.note_id,
    buildExtractedRef(created),
    `提炼块至 ${created.note_id}`
  );
  store.openNote(created.note_id);
  store.flash(`已提炼为文库文档「${created.title}」`);
  return created;
}
