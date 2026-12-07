import { mergeProposalsById, mergeSyncedNotes } from './collab-ops.js';

function remapQueueParams(params, maps) {
  if (!params || typeof params !== 'object') {
    return params;
  }
  let next = params;
  if (next.ref && maps.notes.has(next.ref)) {
    next = { ...next, ref: maps.notes.get(next.ref) };
  }
  if (next.comment_id && maps.comments.has(next.comment_id)) {
    next = { ...next, comment_id: maps.comments.get(next.comment_id) };
  }
  return next;
}

function remapNoteIds(store, noteMap) {
  if (noteMap.size === 0) {
    return;
  }
  for (const note of store.state.notes) {
    if (noteMap.has(note.note_id)) {
      note.note_id = noteMap.get(note.note_id);
      delete note._localOnly;
    }
  }
  for (const cmt of store.state.comments || []) {
    if (noteMap.has(cmt.note_id)) {
      cmt.note_id = noteMap.get(cmt.note_id);
    }
  }
  if (noteMap.has(store.state.activeNoteId)) {
    store.state.activeNoteId = noteMap.get(store.state.activeNoteId);
  }
}

function remapCommentIds(store, cmtMap) {
  if (cmtMap.size === 0) {
    return;
  }
  for (const cmt of store.state.comments || []) {
    if (cmtMap.has(cmt.comment_id)) {
      cmt.comment_id = cmtMap.get(cmt.comment_id);
    }
  }
}

export function applyFlushResult(store, { doneIds, maps }) {
  store.state.offlineQueue = (store.state.offlineQueue || [])
    .filter((q) => !doneIds.has(q.requestId))
    .map((q) => ({ ...q, params: remapQueueParams(q.params, maps) }));
  remapNoteIds(store, maps.notes);
  remapCommentIds(store, maps.comments);
}

export async function hydrateStubNoteWith(ClientClass, note, store) {
  if (!note?._stub || !store.cloud.baseUrl) {
    return;
  }
  try {
    const client = new ClientClass(store.cloud);
    const fresh = await client.hydrateNote(note);
    Object.assign(note, fresh.note);
    delete note._stub;
    store.state.proposals = mergeProposalsById(
      store.state.proposals,
      fresh.proposals
    );
    store.emit();
  } catch (err) {
    store.flash(`加载文档失败: ${err.message}`);
  }
}

export async function fetchCommitDiffWith(
  ClientClass,
  noteId,
  commitId,
  store
) {
  const cacheKey = `${noteId}:${commitId}`;
  if (!store.cloud.baseUrl || store.ui.cloudDiffCache.has(cacheKey)) {
    return;
  }
  try {
    const client = new ClientClass(store.cloud);
    const data = await client.rpc('note.diff', {
      ref: noteId,
      to_commit_id: commitId
    });
    store.ui.cloudDiffCache.set(cacheKey, data.changes || []);
    store.emitUi();
  } catch (err) {
    store.flash(`拉取云端 Diff 失败: ${err.message}`);
  }
}

export async function revertNoteViaCloudWith(ClientClass, commitId, store) {
  const note = store.activeNote();
  if (!note || !store.cloud.baseUrl || store._reverting) {
    if (!store._reverting) {
      store.flash('该版本缺少本地快照，请先连接云端');
    }
    return;
  }
  store._reverting = true;
  try {
    const client = new ClientClass(store.cloud);
    await client.rpc(
      'note.revert',
      { ref: note.note_id, commit_id: commitId },
      { write: true }
    );
    const fresh = await client.hydrateNote(note);
    const current = store.noteById(note.note_id);
    if (current) {
      Object.assign(current, fresh.note);
    }
    store.emit();
    store.flash(`已从云端回滚至 ${commitId.slice(0, 8)}`);
  } catch (err) {
    store.flash(`回滚失败: ${err.message}`);
  } finally {
    store._reverting = false;
  }
}

function applyPulledWorkspace(store, synced) {
  store.state.notes = mergeSyncedNotes(store.state.notes, synced.notes);
  const missing =
    store.state.notes.length > 0 &&
    !store.state.notes.some((n) => n.note_id === store.state.activeNoteId);
  if (missing) {
    store.state.activeNoteId = store.state.notes[0].note_id;
  }
  store.state.calendarEvents = synced.events || [];
  store.state.comments = synced.comments || [];
  store.state.proposals = mergeProposalsById([], synced.proposals);
  store.updateCloud({ status: 'online' });
}

export async function syncCloudWorkspaceWith(
  ClientClass,
  store,
  cfg = store.cloud
) {
  if (!cfg.baseUrl) {
    return false;
  }
  if (store._syncing) {
    store._resyncRequested = true;
    return false;
  }
  store._syncing = true;
  store._resyncRequested = false;
  try {
    const client = new ClientClass(cfg);
    const flushed = await client.flushQueue(store.state.offlineQueue);
    applyFlushResult(store, flushed);
    if (flushed.blocked || store.state.offlineQueue.length > 0) {
      store.updateCloud({ status: 'error' });
      store.flash(
        `仍有 ${store.state.offlineQueue.length} 条离线变更未同步，暂不覆盖本地`
      );
      return false;
    }
    const synced = await client.pullWorkspace();
    if (store.state.offlineQueue.length > 0) {
      store._resyncRequested = true;
      return false;
    }
    applyPulledWorkspace(store, synced);
    return synced;
  } catch (err) {
    store.updateCloud({ status: 'error' });
    throw err;
  } finally {
    store._syncing = false;
    if (store._resyncRequested) {
      store._resyncRequested = false;
      syncCloudWorkspaceWith(ClientClass, store, store.cloud).catch(() => {});
    }
  }
}
