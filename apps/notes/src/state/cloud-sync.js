import { applyIncomingNotesRelease } from './app-update.js';
import { PocketNotesCloudClient, remapParams } from './cloud-client.js';
import { mergeSyncedNotes } from './collab-ops.js';
import {
  createPushHandler,
  hasQueuedFor,
  hydrateStubNote,
  locksFor
} from './notes-live.js';

function remapIdsByKey(items, map, key) {
  for (const item of items || []) {
    if (map.has(item[key])) {
      item[key] = map.get(item[key]);
    }
  }
}

function remapSpaceMemory(store, noteMap) {
  const memory = store.state.lastNoteIdBySpace || {};
  for (const key of Object.keys(memory)) {
    if (noteMap.has(memory[key])) {
      memory[key] = noteMap.get(memory[key]);
    }
  }
}

function remapNoteIds(store, noteMap) {
  if (noteMap.size === 0) {
    return;
  }
  const created = store.state.notes.filter((n) => noteMap.has(n.note_id));
  remapIdsByKey(store.state.notes, noteMap, 'note_id');
  remapIdsByKey(store.state.comments, noteMap, 'note_id');
  for (const note of created) {
    delete note._localOnly;
  }
  if (noteMap.has(store.state.activeNoteId)) {
    store.state.activeNoteId = noteMap.get(store.state.activeNoteId);
  }
  remapSpaceMemory(store, noteMap);
}

function applyAckedNotes(store, acked, maps) {
  for (const { localRef, res } of acked || []) {
    const ref = maps.notes.get(localRef) || localRef;
    const note = store.noteById(res.note.note_id) || store.noteById(ref);
    if (note) {
      note._serverHead = res.commit_id || res.note.head_commit_id;
      note._serverRevision = Number(res.note.revision || 0);
      note.revision = note._serverRevision;
    }
  }
}

export function applyFlushResult(store, { doneIds, maps, acked }) {
  store.state.offlineQueue = (store.state.offlineQueue || [])
    .filter((q) => !doneIds.has(q.requestId))
    .map((q) => ({ ...q, params: remapParams(q.params, maps) }));
  remapNoteIds(store, maps.notes);
  remapIdsByKey(store.state.comments, maps.comments, 'comment_id');
  applyAckedNotes(store, acked, maps);
}

function setCloudStatus(store, status) {
  if (store.cloud.status !== status) {
    store.updateCloud({ status });
  }
}

export async function flushPending(store) {
  const locks = locksFor(store);
  const queue = store.state.offlineQueue || [];
  if (!store.cloud.baseUrl || locks.flushing || queue.length === 0) {
    return true;
  }
  locks.flushing = true;
  try {
    const client = new PocketNotesCloudClient(store.cloud);
    const flushed = await client.flushQueue(queue);
    applyFlushResult(store, flushed);
    setCloudStatus(store, flushed.blocked ? 'error' : 'online');
    return !flushed.blocked;
  } catch {
    setCloudStatus(store, 'error');
    return false;
  } finally {
    locks.flushing = false;
  }
}

function activeRefFor(store) {
  if (store.ui.view !== 'editor') {
    return null;
  }
  const note = store.activeNote();
  if (!note || note._localOnly) {
    return store.state.space === 'record' ? 'today' : null;
  }
  return note.note_id;
}

function preserveQueuedBodies(store, incomingNotes) {
  const byId = new Map(store.state.notes.map((n) => [n.note_id, n]));
  return incomingNotes.map((n) => {
    const prev = byId.get(n.note_id);
    return prev && hasQueuedFor(store, n.note_id) ? prev : n;
  });
}

function markPulledHeads(notes) {
  for (const note of notes) {
    if (!note._stub && !note._localOnly) {
      note._serverHead = note.head_commit_id;
      note._serverRevision = Number(note.revision || 0);
    }
  }
}

function ensureActiveNoteId(state) {
  const found = state.notes.some((n) => n.note_id === state.activeNoteId);
  if (!found && state.notes.length > 0) {
    state.activeNoteId = state.notes[0].note_id;
  }
}

function applyPulledWorkspace(store, synced) {
  const merged = mergeSyncedNotes(store.state.notes, synced.notes);
  store.state.notes = preserveQueuedBodies(store, merged);
  ensureActiveNoteId(store.state);
  store.state.calendarEvents = synced.events || [];
  store.state.comments = synced.comments || [];
  store.state.proposals = synced.proposals || [];
  if (synced.syncSeq) {
    store.state.syncSeq = Math.max(store.state.syncSeq || 0, synced.syncSeq);
  }
  markPulledHeads(store.state.notes);
  store.updateCloud({ status: 'online' });
}

export async function switchCloudTarget(store, cfg) {
  const client = new PocketNotesCloudClient(cfg);
  const synced = await client.pullWorkspace(activeRefFor(store));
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
    if (!(await flushPending(store))) {
      store.flash('仍有离线变更未同步，暂不覆盖本地');
      return false;
    }
    const synced = await new PocketNotesCloudClient(cfg).pullWorkspace(
      activeRefFor(store)
    );
    applyPulledWorkspace(store, synced);
    return synced;
  } catch (err) {
    setCloudStatus(store, 'error');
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
    this.pullTimer = null;
  }

  scheduleFlush = () => {
    if (!this.store.cloud.baseUrl || this.flushTimer) {
      return;
    }
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      flushPending(this.store);
    }, 350);
  };

  schedulePull = () => {
    if (!this.store.cloud.baseUrl || this.pullTimer) {
      return;
    }
    this.pullTimer = setTimeout(() => {
      this.pullTimer = null;
      syncCloudWorkspace(this.store).catch(() => {});
    }, 500);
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
    const onPush = createPushHandler(this.store, this.schedulePull);
    this.socket = client.openSyncSocket(onPush, {
      lastSeq: this.store.state.syncSeq || 0,
      onAppUpdate: (rel) => {
        applyIncomingNotesRelease(this.store, rel).catch(() => {});
      }
    });
    if (typeof document !== 'undefined' && document.hidden) {
      this.socket?.suspend();
    }
  };

  bindLifecycle() {
    if (typeof document === 'undefined' || this._lifecycleBound) {
      return;
    }
    this._lifecycleBound = true;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.socket?.suspend();
        flushPending(this.store);
      } else {
        this.socket?.resume();
      }
    });
    globalThis.addEventListener?.('pagehide', () => flushPending(this.store));
    globalThis.addEventListener?.('online', () => {
      this.socket?.resume();
      syncCloudWorkspace(this.store).catch(() => {});
    });
  }

  start() {
    this.store.setQueueHandler(this.scheduleFlush);
    this.store.setStubLoader((note) => hydrateStubNote(note, this.store));
    this.bindLifecycle();
    if (this.store.cloud.baseUrl) {
      syncCloudWorkspace(this.store).catch(() => {});
      this.reconnect();
    }
  }
}
