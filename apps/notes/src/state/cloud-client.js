import { uid } from '../domain/blocks.js';

export function buildCalendarDeepLink(entityKind, entityId) {
  return `pocket-calendar://${entityKind}/${encodeURIComponent(entityId)}`;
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

  async rpc(method, params = {}, { write = false } = {}) {
    if (!this.baseUrl) {
      throw new Error('Cloud URL is not configured');
    }
    const body = { params, source: 'web' };
    if (write) {
      body.request_id = uid('req');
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
    return { context: ctx, notes: list.notes || [] };
  }
}
