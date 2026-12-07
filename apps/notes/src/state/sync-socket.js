const RELEVANT_ENTITIES = new Set([
  'note',
  'note_proposal',
  'note_comment',
  'event',
  'todo'
]);
const FATAL_WS_CODES = new Set([4401, 4403, 4422]);

export function buildWsUrl(baseUrl, namespace) {
  const clean = String(baseUrl || '').replace(/\/+$/, '');
  const wsBase = clean.replace(/^http/i, 'ws');
  return `${wsBase}/v1/link?namespace=${encodeURIComponent(namespace)}`;
}

export class NotesSyncSocket {
  constructor(client, onPush, initialSeq = 0) {
    this.client = client;
    this.onPush = onPush;
    this.lastSeq = initialSeq;
    this.disposed = false;
    this.ws = null;
    this.pingTimer = null;
    this.retryTimer = null;
    this.awaitingPong = false;
    this.backoffMs = 1500;
  }

  connect() {
    if (this.disposed) {
      return;
    }
    if (this.ws && (this.ws.readyState === 0 || this.ws.readyState === 1)) {
      return;
    }
    const url = buildWsUrl(this.client.baseUrl, this.client.namespace);
    const ws = new globalThis.WebSocket(url);
    this.ws = ws;
    ws.addEventListener('open', () => this.handleOpen(ws));
    ws.addEventListener('message', (ev) => this.handleMessage(ev));
    ws.addEventListener('close', (ev) => this.handleClose(ws, ev));
  }

  handleOpen(ws) {
    this.awaitingPong = false;
    const hello = { type: 'HELLO', source: 'web', last_seq: this.lastSeq };
    if (this.client.token) {
      hello.token = this.client.token;
    }
    ws.send(JSON.stringify(hello));
    this.pingTimer = globalThis.setInterval(() => {
      if (this.disposed || ws.readyState !== 1) {
        return;
      }
      if (this.awaitingPong) {
        ws.close(4000, 'ping timeout');
        return;
      }
      this.awaitingPong = true;
      ws.send(JSON.stringify({ type: 'PING' }));
    }, 25000);
  }

  handleMessage(ev) {
    let frame = null;
    try {
      frame = JSON.parse(String(ev.data || '{}'));
    } catch {
      return;
    }
    if (frame.type === 'PONG') {
      this.awaitingPong = false;
      return;
    }
    if (frame.type === 'HELLO_ACK') {
      this.backoffMs = 1500;
      if (Number.isFinite(frame.latest_seq)) {
        this.lastSeq = Math.max(this.lastSeq, frame.latest_seq);
      }
      if (frame.replayed > 0) {
        this.onPush(frame);
      }
      return;
    }
    if (
      frame.type === 'SYNC_PUSH' &&
      RELEVANT_ENTITIES.has(frame.entity_type)
    ) {
      if (Number.isFinite(frame.seq)) {
        this.lastSeq = Math.max(this.lastSeq, frame.seq);
      }
      this.onPush(frame);
    }
  }

  handleClose(ws, ev) {
    if (this.pingTimer) {
      globalThis.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.disposed || this.ws !== ws) {
      return;
    }
    this.ws = null;
    if (FATAL_WS_CODES.has(Number(ev?.code || 0))) {
      this.disposed = true;
      return;
    }
    const jitter = Math.round(this.backoffMs * (0.75 + Math.random() * 0.5));
    this.backoffMs = Math.min(30000, this.backoffMs * 2);
    this.retryTimer = globalThis.setTimeout(() => this.connect(), jitter);
  }

  dispose() {
    this.disposed = true;
    if (this.pingTimer) {
      globalThis.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.retryTimer) {
      globalThis.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
