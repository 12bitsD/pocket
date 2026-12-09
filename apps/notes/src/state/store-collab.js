import {
  RPC_NOTE_PATCH,
  applyProposalToState,
  buildCommentAddPayload,
  buildCommentRecord,
  buildReplyRecord
} from './collab-ops.js';
import { NotesStoreBase } from './store-base.js';

export class NotesCollabStore extends NotesStoreBase {
  revertToCommit(commitId) {
    const note = this.activeNote();
    const target = (note?.commits || []).find((c) => c.commit_id === commitId);
    if (!note || !target || !Array.isArray(target.blocks)) {
      return false;
    }
    this.discardPendingEdits();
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
    this.discardPendingEdits();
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
}
