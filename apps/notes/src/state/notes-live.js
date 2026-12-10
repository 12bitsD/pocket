import { PocketNotesCloudClient } from './cloud-client.js';

const SYNC_LOCKS = new WeakMap();
const NOTE_META_KEYS = [
  'note_id', 'kind', 'slug', 'title', 'anchor_date', 'collection',
  'tags', 'summary', 'write_policy', 'pinned', 'revision', 'updated_at',
  'block_count', 'excerpt'
];

export function locksFor(store) {
  let state = SYNC_LOCKS.get(store);
  if (!state) {
    state = {
      syncing: false,
      flushing: false,
      resyncRequested: false,
      reverting: false,
      noteTimers: new Map()
    };
    SYNC_LOCKS.set(store, state);
  }
  return state;
}

export function hasQueuedFor(store, noteId) {
  return (store.state.offlineQueue || []).some(
    (q) => (q.params?.ref || q.meta?.localNoteId) === noteId
  );
}

async function runQuietRpc(store, label, fn) {
  if (!store.cloud.baseUrl) {
    return null;
  }
  try {
    return await fn(new PocketNotesCloudClient(store.cloud));
  } catch (err) {
    store.flash(`${label}: ${err.message}`);
    return null;
  }
}

function markServerHead(note) {
  note._serverHead = note.head_commit_id;
  note._serverRevision = Number(note.revision || 0);
}

export async function hydrateStubNote(note, store) {
  if (!note?._stub) {
    return;
  }
  const fresh = await runQuietRpc(store, '加载文档失败', (c) =>
    c.hydrateNote(note)
  );
  if (fresh) {
    Object.assign(note, fresh.note);
    delete note._stub;
    markServerHead(note);
    store.emit();
  }
}

export async function ensureNoteHistory(store, noteId) {
  const note = store.noteById(noteId);
  if (!note?._remote || !store.cloud.baseUrl || note._historyLoaded) {
    return;
  }
  note._historyLoaded = true;
  const data = await runQuietRpc(store, '', (c) =>
    c.rpc('note.history', { ref: noteId, limit: 20 })
  );
  if (!data) {
    note._historyLoaded = false;
    return;
  }
  const remote = (data.commits || [])
    .map((c) => ({ ...c, _remote: true }))
    .reverse();
  const remoteIds = new Set(remote.map((c) => c.commit_id));
  const pending = (note.commits || []).filter(
    (c) => !c._remote && !remoteIds.has(c.commit_id)
  );
  note.commits = [...remote, ...pending];
  const latest = note.commits[note.commits.length - 1];
  if (store.ui.drawer === 'history') {
    store.emitUi();
    if (latest) {
      fetchCommitDiff(noteId, latest.commit_id, store);
    }
  }
}

export async function fetchCommitDiff(noteId, commitId, store) {
  const cacheKey = `${noteId}:${commitId}`;
  if (store.ui.cloudDiffCache.has(cacheKey)) {
    return;
  }
  const data = await runQuietRpc(store, '拉取云端 Diff 失败', (c) =>
    c.rpc('note.diff', { ref: noteId, to_commit_id: commitId })
  );
  if (data) {
    store.ui.cloudDiffCache.set(cacheKey, data.changes || []);
    store.emitUi();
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
  const fresh = await runQuietRpc(store, '回滚失败', async (c) => {
    await c.rpc(
      'note.revert',
      { ref: note.note_id, commit_id: commitId },
      { write: true }
    );
    return c.hydrateNote(note);
  });
  locks.reverting = false;
  const current = fresh && store.noteById(note.note_id);
  if (current) {
    Object.assign(current, fresh.note);
    markServerHead(current);
    store.emit();
    store.flash(`已从云端回滚至 ${commitId.slice(0, 8)}`);
  }
}

export async function fetchEventsWindow(store, startIso, endIso) {
  const data = await runQuietRpc(store, '日程拉取失败', (c) =>
    c.rpc('event.list', { start_date: startIso, end_date: endIso })
  );
  if (!data) {
    return;
  }
  const byKey = new Map();
  const prev = store.state.calendarEvents || [];
  for (const ev of [...prev, ...(data.events || [])]) {
    const day = ev.instance_date || ev.event_date || '';
    byKey.set(`${ev.event_id}:${day}`, ev);
  }
  store.state.calendarEvents = [...byKey.values()];
  store.emitUi();
}

function applyNotePushMeta(store, frame) {
  const payload = frame.payload || {};
  const existing = store.noteById(frame.entity_id);
  if (!existing) {
    if (frame.action !== 'delete') {
      store.state.notes.unshift({
        ...payload,
        blocks: [],
        commits: [],
        _stub: true,
        _remote: true,
        _serverRevision: Number(frame.revision || 0)
      });
    }
    return null;
  }
  for (const key of NOTE_META_KEYS) {
    if (payload[key] !== undefined) {
      existing[key] = payload[key];
    }
  }
  existing._serverRevision = Number(frame.revision || 0);
  return existing;
}

async function refreshNoteBody(store, noteId) {
  const note = store.noteById(noteId);
  if (!note || hasQueuedFor(store, noteId)) {
    return;
  }
  const fresh = await runQuietRpc(store, '', (c) => c.hydrateNote(note));
  const current = fresh && store.noteById(noteId);
  if (current && !hasQueuedFor(store, noteId)) {
    Object.assign(current, fresh.note);
    markServerHead(current);
    store.emitUi();
  }
}

function scheduleNoteRefresh(store, noteId) {
  const locks = locksFor(store);
  if (locks.noteTimers.has(noteId)) {
    return;
  }
  const timer = setTimeout(() => {
    locks.noteTimers.delete(noteId);
    refreshNoteBody(store, noteId);
  }, 220);
  locks.noteTimers.set(noteId, timer);
}

function isEchoPush(local, frame) {
  if (!local) {
    return false;
  }
  const knownRev = local._serverRevision || local.revision || 0;
  return Boolean(local._localOnly || frame.revision <= knownRev);
}

function removeLocalNote(store, noteId) {
  if (hasQueuedFor(store, noteId)) {
    return false;
  }
  store.state.notes = store.state.notes.filter((n) => n.note_id !== noteId);
  return true;
}

function handleNotePush(store, frame) {
  const noteId = frame.entity_id;
  const local = store.noteById(noteId);
  if (isEchoPush(local, frame)) {
    return false;
  }
  if (frame.action === 'delete') {
    return removeLocalNote(store, noteId);
  }
  const needsBody =
    local &&
    !local._stub &&
    local.head_commit_id !== frame.payload?.head_commit_id &&
    !hasQueuedFor(store, noteId);
  applyNotePushMeta(store, frame);
  if (needsBody) {
    scheduleNoteRefresh(store, noteId);
  }
  return true;
}

export function createPushHandler(store, schedulePull) {
  return (frame) => {
    if (frame.entity_type === 'note') {
      if (handleNotePush(store, frame)) {
        store.emitUi();
      }
      return;
    }
    if (frame.entity_type) {
      schedulePull();
    }
  };
}
