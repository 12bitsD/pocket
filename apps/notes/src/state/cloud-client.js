import { uid } from '../domain/blocks.js';
import { groupFlatComments } from './collab-ops.js';
import { NotesSyncSocket, buildWsUrl } from './sync-socket.js';

export { buildWsUrl };

const RPC_TIMEOUT_MS = 15000;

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

export function remapParams(params, maps) {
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
    const payload = JSON.stringify(body);
    const allowKeepalive = write && payload.length <= 60000;
    try {
      const resp = await fetch(`${this.baseUrl}/v1/rpc/${method}`, {
        method: 'POST',
        headers: this.headers(),
        body: payload,
        keepalive: allowKeepalive,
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
    const full = await this.rpc('note.get', {
      ref: meta.note_id,
      view: 'blocks'
    });
    const hydrated = {
      ...meta,
      ...(full.note || {}),
      blocks: full.blocks || [],
      commits: meta.commits || [],
      _remote: true
    };
    delete hydrated._stub;
    return { note: hydrated, proposals: [] };
  }

  async pullWorkspace(activeRef = null) {
    const data = await this.rpc('note.workspace', {
      limit: 100,
      active_ref: activeRef || undefined
    });
    const active = data.active_note;
    const notes = (data.notes || []).map((meta) => {
      if (active?.note?.note_id === meta.note_id) {
        return {
          ...meta,
          ...active.note,
          blocks: active.blocks || [],
          commits: [],
          _remote: true
        };
      }
      return { ...meta, blocks: [], commits: [], _stub: true, _remote: true };
    });
    return {
      context: {},
      notes,
      events: data.events || [],
      comments: groupFlatComments(data.comments || []),
      proposals: data.proposals || [],
      syncSeq: Number(data.sync_seq || 0)
    };
  }

  async flushQueue(queue) {
    const items = [...(queue || [])];
    const doneIds = new Set();
    const acked = [];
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
        if (res?.note?.note_id) {
          acked.push({ localRef: params.ref || params.note_id, res });
        }
      } catch (err) {
        if (isPermanentClientError(err)) {
          doneIds.add(item.requestId);
          continue;
        }
        return { doneIds, maps, acked, blocked: true };
      }
    }
    return { doneIds, maps, acked, blocked: false };
  }

  openSyncSocket(onPush, { lastSeq = 0, onAppUpdate = null } = {}) {
    if (typeof globalThis.WebSocket !== 'function' || !this.baseUrl) {
      return null;
    }
    const sock = new NotesSyncSocket(this, onPush, lastSeq, onAppUpdate);
    sock.connect();
    return sock;
  }
}
