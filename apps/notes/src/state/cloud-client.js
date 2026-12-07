import { uid } from '../domain/blocks.js';

export function buildCalendarDeepLink(entityKind, entityId) {
  return `pocket-calendar://${entityKind}/${encodeURIComponent(entityId)}`;
}

export function buildWsUrl(baseUrl, namespace) {
  const clean = String(baseUrl || '').replace(/\/+$/, '');
  const wsBase = clean.replace(/^http/i, 'ws');
  return `${wsBase}/v1/link?namespace=${encodeURIComponent(namespace)}`;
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
    const json = await resp.json();
    if (!resp.ok) {
      const err = json?.error || {};
      const hint = err.hint ? ` (${err.hint})` : '';
      const code = err.code || resp.status;
      throw new Error(`${code}: ${err.message || ''}${hint}`);
    }
    return json.data;
  }

  async pullWorkspace() {
    const [ctx, list] = await Promise.all([
      this.rpc('context.today', {}),
      this.rpc('note.list', { limit: 60 })
    ]);
    const metas = list.notes || [];
    const hydrated = await Promise.all(
      metas.slice(0, 12).map(async (meta) => {
        const [full, hist] = await Promise.all([
          this.rpc('note.get', { ref: meta.note_id, view: 'blocks' }),
          this.rpc('note.history', { ref: meta.note_id, limit: 20 })
        ]);
        return {
          ...meta,
          blocks: full.blocks || [],
          commits: hist.commits || []
        };
      })
    );
    return {
      context: ctx,
      notes: hydrated,
      events: ctx.events || [],
      comments: ctx.open_comments || []
    };
  }

  async flushQueue(queue) {
    const remaining = [];
    for (const item of queue || []) {
      try {
        await this.rpc(item.method, item.params, {
          write: true,
          requestId: item.requestId
        });
      } catch {
        remaining.push(item);
      }
    }
    return remaining;
  }

  openSyncSocket(onPush) {
    if (typeof globalThis.WebSocket !== 'function' || !this.baseUrl) {
      return null;
    }
    const ws = new globalThis.WebSocket(
      buildWsUrl(this.baseUrl, this.namespace)
    );
    ws.addEventListener('message', (ev) => {
      try {
        const frame = JSON.parse(String(ev.data || '{}'));
        if (frame.type === 'SYNC_PUSH' && frame.entity_type === 'note') {
          onPush(frame);
        }
      } catch {
        return;
      }
    });
    return ws;
  }
}
