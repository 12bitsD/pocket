import { uid } from '../domain/blocks.js';
import {
  fetchCommitDiffWith,
  hydrateStubNoteWith,
  revertNoteViaCloudWith,
  syncCloudWorkspaceWith
} from './cloud-sync.js';
import { groupFlatComments } from './collab-ops.js';
import { NotesSyncSocket, buildWsUrl } from './sync-socket.js';

export { buildWsUrl };

const RPC_TIMEOUT_MS = 15000;
const SETTLED_OK = 'fulfilled';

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
  const code = err.code || String(resp.status);
  const msg = err.message || resp.statusText || 'Request failed';
  const out = new Error(`${code}: ${msg}${hint}`);
  out.status = resp.status;
  out.code = code;
  return out;
}

function isPermanentClientError(err) {
  const status = Number(err?.status || 0);
  const retryable = new Set([401, 403, 408, 409, 429]);
  return status >= 400 && status < 500 && !retryable.has(status);
}

function recordCreatedMapping(item, res, maps) {
  const localNote = item.meta?.localNoteId;
  const remoteNote = res?.note?.note_id;
  if (item.method === 'note.create' && localNote && remoteNote) {
    maps.notes.set(localNote, remoteNote);
  }
  const localCmt = item.meta?.localCommentId;
  const remoteCmt = res?.comment?.comment_id;
  if (item.method === 'comment.add' && localCmt && remoteCmt) {
    maps.comments.set(localCmt, remoteCmt);
  }
}

function remapParams(params, maps) {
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
    const ctrl =
      typeof globalThis.AbortController === 'function'
        ? new globalThis.AbortController()
        : null;
    const timer = ctrl
      ? globalThis.setTimeout(() => ctrl.abort(), RPC_TIMEOUT_MS)
      : null;
    try {
      const resp = await fetch(`${this.baseUrl}/v1/rpc/${method}`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify(body),
        signal: ctrl?.signal
      });
      const json = await parseJsonSafe(resp);
      if (!resp.ok || !json) {
        throw buildRpcError(resp, json);
      }
      return json.data;
    } finally {
      if (timer) {
        globalThis.clearTimeout(timer);
      }
    }
  }

  async hydrateNote(meta) {
    const [fullRes, histRes, propsRes] = await Promise.allSettled([
      this.rpc('note.get', { ref: meta.note_id, view: 'blocks' }),
      this.rpc('note.history', { ref: meta.note_id, limit: 20 }),
      this.rpc('proposal.list', { ref: meta.note_id, status: 'open' })
    ]);
    if (fullRes.status === 'rejected') {
      throw fullRes.reason;
    }
    const full = fullRes.value;
    const hist = histRes.status === SETTLED_OK ? histRes.value : {};
    const props = propsRes.status === SETTLED_OK ? propsRes.value : {};
    const commits = (hist.commits || []).map((c) => ({ ...c, _remote: true }));
    const hydrated = {
      ...meta,
      ...(full.note || {}),
      blocks: full.blocks || [],
      commits,
      _remote: true
    };
    delete hydrated._stub;
    return { note: hydrated, proposals: props.proposals || [] };
  }

  async pullWorkspace() {
    const [ctx, list, cmtsRes] = await Promise.all([
      this.rpc('context.today', {}),
      this.rpc('note.list', { limit: 60 }),
      this.rpc('comment.list', {})
    ]);
    const metas = list.notes || [];
    const settled = await Promise.allSettled(
      metas.slice(0, 12).map((meta) => this.hydrateNote(meta))
    );
    const top = settled
      .filter((r) => r.status === SETTLED_OK)
      .map((r) => r.value);
    const tail = metas.slice(12).map((meta) => ({
      ...meta,
      blocks: [],
      commits: [],
      _stub: true,
      _remote: true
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
    const maps = { notes: new Map(), comments: new Map() };
    for (const item of items) {
      const params = remapParams(item.params, maps);
      try {
        const res = await this.rpc(item.method, params, {
          write: true,
          requestId: item.requestId
        });
        doneIds.add(item.requestId);
        recordCreatedMapping(item, res, maps);
      } catch (err) {
        if (isPermanentClientError(err)) {
          doneIds.add(item.requestId);
          continue;
        }
        return { doneIds, maps, blocked: true };
      }
    }
    return { doneIds, maps, blocked: false };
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

export function hydrateStubNote(note, store) {
  return hydrateStubNoteWith(PocketNotesCloudClient, note, store);
}

export function fetchCommitDiff(noteId, commitId, store) {
  return fetchCommitDiffWith(PocketNotesCloudClient, noteId, commitId, store);
}

export function revertNoteViaCloud(commitId, store) {
  return revertNoteViaCloudWith(PocketNotesCloudClient, commitId, store);
}

export function syncCloudWorkspace(store, cfg = store.cloud) {
  return syncCloudWorkspaceWith(PocketNotesCloudClient, store, cfg);
}
