export function buildWsUrl(baseUrl, namespace) {
  const clean = String(baseUrl || '').replace(/\/+$/, '');
  const wsBase = clean.replace(/^http/i, 'ws');
  return `${wsBase}/v1/link?namespace=${encodeURIComponent(namespace)}`;
}

export class NotesSyncSocket {
  constructor(client, onPush, initialSeq) {
    this.client = client;
    this.onPush = onPush;
    this.lastSeq = initialSeq;
    this.disposed = false;
    this.ws = null;
    this.pingTimer = null;
    this.retryTimer = null;
    this.backoffMs = 1500;
  }

  connect() {
    if (this.disposed) {
      return;
    }
    const url = buildWsUrl(this.client.baseUrl, this.client.namespace);
    const ws = new globalThis.WebSocket(url);
    this.ws = ws;
    ws.addEventListener('open', () => this.handleOpen(ws));
    ws.addEventListener('message', (ev) => this.handleMessage(ev));
    ws.addEventListener('close', () => this.handleClose(ws));
  }

  handleOpen(ws) {
    this.backoffMs = 1500;
    const hello = { type: 'HELLO', source: 'web', last_seq: this.lastSeq };
    if (this.client.token) {
      hello.token = this.client.token;
    }
    ws.send(JSON.stringify(hello));
    this.pingTimer = globalThis.setInterval(() => {
      if (!this.disposed && ws.readyState === 1) {
        ws.send(JSON.stringify({ type: 'PING' }));
      }
    }, 25000);
  }

  handleMessage(ev) {
    let frame = null;
    try {
      frame = JSON.parse(String(ev.data || '{}'));
    } catch {
      return;
    }
    if (frame.type === 'HELLO_ACK' && Number.isFinite(frame.latest_seq)) {
      this.lastSeq = Math.max(this.lastSeq, frame.latest_seq);
      if (frame.replayed > 0) {
        this.onPush(frame);
      }
      return;
    }
    if (frame.type === 'SYNC_PUSH' && frame.entity_type === 'note') {
      if (Number.isFinite(frame.seq)) {
        this.lastSeq = Math.max(this.lastSeq, frame.seq);
      }
      this.onPush(frame);
    }
  }

  handleClose(ws) {
    if (this.pingTimer) {
      globalThis.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.disposed || this.ws !== ws) {
      return;
    }
    const delay = this.backoffMs;
    this.backoffMs = Math.min(30000, this.backoffMs * 2);
    this.retryTimer = globalThis.setTimeout(() => this.connect(), delay);
  }

  dispose() {
    this.disposed = true;
    if (this.pingTimer) {
      globalThis.clearInterval(this.pingTimer);
    }
    if (this.retryTimer) {
      globalThis.clearTimeout(this.retryTimer);
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
