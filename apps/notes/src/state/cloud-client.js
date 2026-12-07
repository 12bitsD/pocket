import { uid } from '../domain/blocks.js';
import {
  groupFlatComments,
  mergeProposalsById,
  mergeSyncedNotes
} from './collab-ops.js';
import { NotesSyncSocket, buildWsUrl } from './sync-socket.js';

export { buildWsUrl };

export function buildCalendarDeepLink(entityKind, entityId) {
  const kind = encodeURIComponent(String(entityKind || 'event'));
  return `pocket-calendar://${kind}/${encodeURIComponent(entityId || '')}`;
}

async function parseJsonSafe(resp) {
  try {
    return await resp.json();
  } catch {
    return null;
  }
}

function buildRpcError(resp, json) {
  const err = json?.error || {};
  const hint = err.hint ? ` (${err.hint})` : '';
  const code = err.code || resp.status;
  const msg = err.message || resp.statusText || 'Request failed';
  const out = new Error(`${code}: ${msg}${hint}`);
  out.status = resp.status;
  return out;
}

function isPermanentClientError(err) {
  const status = Number(err?.status || 0);
  return status >= 400 && status < 500 && status !== 408 && status !== 429;
}

function recordCreatedMapping(item, res, idMap) {
  const localId = item.meta?.localNoteId;
  const remoteId = res?.note?.note_id;
  if (item.method === 'note.create' && localId && remoteId) {
    idMap.set(localId, remoteId);
  }
}

function remapParamsRef(params, idMap) {
  if (!params || typeof params !== 'object' || !params.ref) {
    return params;
  }
  const mapped = idMap.get(params.ref);
  return mapped ? { ...params, ref: mapped } : params;
}

export class PocketNotesCloudClient {
  constructor({ baseUrl, namespace = 'default', token = '' }) {
    this.baseUrl = String(baseUrl || '').replace(/\/+$/, '');
    this.namespace = String(namespace || 'default').trim().toLowerCase();
    this.token = String(token || '').trim();
  }

  headers() {
    const out = {
      'Content-Type': 'application/json',
      'X-Pocket-Namespace': this.namespace
    };
    if (this.token) {
      out.Authorization = `Bearer ${this.token}`;
    }
    return out;
  }

  async rpc(method, params = {}, { write = false, requestId = null } = {}) {
    if (!this.baseUrl) {
      throw new Error('Cloud URL is not configured');
    }
    const body = { params, source: 'web' };
    if (write) {
      body.request_id = requestId || uid('req');
    }
    const resp = await fetch(`${this.baseUrl}/v1/rpc/${method}`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(body)
    });
    const json = await parseJsonSafe(resp);
    if (!resp.ok || !json) {
      throw buildRpcError(resp, json);
    }
    return json.data;
  }

  async hydrateNote(meta) {
    const [full, hist, propsRes] = await Promise.all([
      this.rpc('note.get', { ref: meta.note_id, view: 'blocks' }),
      this.rpc('note.history', { ref: meta.note_id, limit: 20 }),
      this.rpc('proposal.list', { ref: meta.note_id, status: 'open' })
    ]);
    const commits = (hist.commits || []).map((c) => ({ ...c, _remote: true }));
    const hydrated = {
      ...meta,
      ...(full.note || {}),
      blocks: full.blocks || [],
      commits
    };
    delete hydrated._stub;
    return { note: hydrated, proposals: propsRes.proposals || [] };
  }

  async pullWorkspace() {
    const [ctx, list, cmtsRes] = await Promise.all([
      this.rpc('context.today', {}),
      this.rpc('note.list', { limit: 60 }),
      this.rpc('comment.list', {})
    ]);
    const metas = list.notes || [];
    const top = await Promise.all(
      metas.slice(0, 12).map((meta) => this.hydrateNote(meta))
    );
    const tail = metas.slice(12).map((meta) => ({
      ...meta,
      blocks: [],
      commits: [],
      _stub: true
    }));
    const rawComments = cmtsRes.comments || ctx.open_comments || [];
    return {
      context: ctx,
      notes: [...top.map((t) => t.note), ...tail],
      events: ctx.events || [],
      comments: groupFlatComments(rawComments),
      proposals: top.flatMap((t) => t.proposals)
    };
  }

  async flushQueue(queue) {
    const items = [...(queue || [])];
    const doneIds = new Set();
    const idMap = new Map();
    for (const item of items) {
      const params = remapParamsRef(item.params, idMap);
      try {
        const res = await this.rpc(item.method, params, {
          write: true,
          requestId: item.requestId
        });
        doneIds.add(item.requestId);
        recordCreatedMapping(item, res, idMap);
      } catch (err) {
        if (isPermanentClientError(err)) {
          doneIds.add(item.requestId);
          continue;
        }
        return { doneIds, idMap, blocked: true };
      }
    }
    return { doneIds, idMap, blocked: false };
  }

  openSyncSocket(onPush, { lastSeq = 0 } = {}) {
    if (typeof globalThis.WebSocket !== 'function' || !this.baseUrl) {
      return null;
    }
    const sock = new NotesSyncSocket(this, onPush, lastSeq);
    sock.connect();
    return sock;
  }
}

function applyFlushResult(store, { doneIds, idMap }) {
  store.state.offlineQueue = (store.state.offlineQueue || []).filter(
    (q) => !doneIds.has(q.requestId)
  );
  if (idMap.size > 0) {
    for (const note of store.state.notes) {
      if (idMap.has(note.note_id)) {
        delete note._localOnly;
      }
    }
    if (idMap.has(store.state.activeNoteId)) {
      store.state.activeNoteId = idMap.get(store.state.activeNoteId);
    }
  }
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

export async function revertNoteViaCloud(commitId, store) {
  const note = store.activeNote();
  if (!note || !store.cloud.baseUrl) {
    store.flash('该版本缺少本地快照，请先连接云端');
    return;
  }
  try {
    const client = new PocketNotesCloudClient(store.cloud);
    await client.rpc(
      'note.revert',
      { ref: note.note_id, commit_id: commitId },
      { write: true }
    );
    const fresh = await client.hydrateNote(note);
    Object.assign(note, fresh.note);
    store.emit();
    store.flash(`已从云端回滚至 ${commitId.slice(0, 8)}`);
  } catch (err) {
    store.flash(`回滚失败: ${err.message}`);
  }
}

export async function syncCloudWorkspace(store, cfg = store.cloud) {
  if (!cfg.baseUrl || store._syncing) {
    return false;
  }
  store._syncing = true;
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
    if (synced.notes.length > 0) {
      store.state.notes = mergeSyncedNotes(store.state.notes, synced.notes);
      const hasActive = store.state.notes.some(
        (n) => n.note_id === store.state.activeNoteId
      );
      if (!hasActive) {
        store.state.activeNoteId = store.state.notes[0].note_id;
      }
    }
    store.state.calendarEvents = synced.events || [];
    store.state.comments = synced.comments || [];
    store.state.proposals = mergeProposalsById([], synced.proposals);
    store.updateCloud({ status: 'online' });
    return synced;
  } finally {
    store._syncing = false;
  }
}
