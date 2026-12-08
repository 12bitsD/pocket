import { applyIncomingNotesRelease } from './app-update.js';
import { PocketNotesCloudClient, remapParams } from './cloud-client.js';
import { mergeProposalsById, mergeSyncedNotes } from './collab-ops.js';

const SYNC_LOCKS = new WeakMap();

function locksFor(store) {
  let state = SYNC_LOCKS.get(store);
  if (!state) {
    state = { syncing: false, resyncRequested: false, reverting: false };
    SYNC_LOCKS.set(store, state);
  }
  return state;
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
    .map((q) => ({ ...q, params: remapParams(q.params, maps) }));
  remapNoteIds(store, maps.notes);
  remapCommentIds(store, maps.comments);
}

export async function hydrateStubNote(note, store) {
  if (!note?._stub || !store.cloud.baseUrl) {
    return;
  }
  try {
    const client = new PocketNotesCloudClient(store.cloud);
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

export async function fetchCommitDiff(noteId, commitId, store) {
  const cacheKey = `${noteId}:${commitId}`;
  if (!store.cloud.baseUrl || store.ui.cloudDiffCache.has(cacheKey)) {
    return;
  }
  try {
    const client = new PocketNotesCloudClient(store.cloud);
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

export async function revertNoteViaCloud(commitId, store) {
  const locks = locksFor(store);
  const note = store.activeNote();
  if (!note || !store.cloud.baseUrl || locks.reverting) {
    if (!locks.reverting) {
      store.flash('该版本缺少本地快照，请先连接云端');
    }
    return;
  }
  locks.reverting = true;
  try {
    const client = new PocketNotesCloudClient(store.cloud);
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
    locks.reverting = false;
  }
}

export async function fetchEventsWindow(store, startIso, endIso) {
  if (!store.cloud.baseUrl) {
    return;
  }
  try {
    const client = new PocketNotesCloudClient(store.cloud);
    const data = await client.rpc('event.list', {
      start_date: startIso,
      end_date: endIso
    });
    const byKey = new Map();
    const merged = [
      ...(store.state.calendarEvents || []),
      ...(data?.events || [])
    ];
    for (const ev of merged) {
      const day = ev.instance_date || ev.event_date || '';
      byKey.set(`${ev.event_id}:${day}`, ev);
    }
    store.state.calendarEvents = [...byKey.values()];
    store.emitUi();
  } catch {
    store.flash('日程拉取失败，已展示本地缓存');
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

export async function switchCloudTarget(store, cfg) {
  const client = new PocketNotesCloudClient(cfg);
  const synced = await client.pullWorkspace();
  store.resetLocalForCloudSwitch();
  store.updateCloud({ ...cfg, status: 'online' });
  applyPulledWorkspace(store, synced);
  return synced;
}

export async function syncCloudWorkspace(store, cfg = store.cloud) {
  if (!cfg.baseUrl) {
    return false;
  }
  const locks = locksFor(store);
  if (locks.syncing) {
    locks.resyncRequested = true;
    return false;
  }
  locks.syncing = true;
  locks.resyncRequested = false;
  try {
    const client = new PocketNotesCloudClient(cfg);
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
      locks.resyncRequested = true;
      return false;
    }
    applyPulledWorkspace(store, synced);
    return synced;
  } catch (err) {
    store.updateCloud({ status: 'error' });
    throw err;
  } finally {
    locks.syncing = false;
    if (locks.resyncRequested) {
      locks.resyncRequested = false;
      syncCloudWorkspace(store, store.cloud).catch(() => {});
    }
  }
}

export class CloudSyncCoordinator {
  constructor(store) {
    this.store = store;
    this.socket = null;
    this.flushTimer = null;
  }

  scheduleSync = () => {
    if (!this.store.cloud.baseUrl || this.flushTimer) {
      return;
    }
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      syncCloudWorkspace(this.store).catch(() => {});
    }, 450);
  };

  reconnect = () => {
    if (this.socket) {
      this.socket.dispose();
      this.socket = null;
    }
    if (!this.store.cloud.baseUrl) {
      return;
    }
    const client = new PocketNotesCloudClient(this.store.cloud);
    this.socket = client.openSyncSocket(this.scheduleSync, {
      onAppUpdate: (rel) => {
        applyIncomingNotesRelease(this.store, rel).catch(() => {});
      }
    });
  };

  start() {
    this.store.setQueueHandler(this.scheduleSync);
    if (this.store.cloud.baseUrl) {
      this.scheduleSync();
      this.reconnect();
    }
  }
}
