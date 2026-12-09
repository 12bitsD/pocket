const RELEVANT_ENTITIES = new Set([
  'note',
  'note_proposal',
  'note_comment',
  'event',
  'todo'
]);
const FATAL_WS_CODES = new Set([4401, 4403, 4422]);
const INITIAL_BACKOFF_MS = 800;

export function buildWsUrl(baseUrl, namespace) {
  const clean = String(baseUrl || '').replace(/\/+$/, '');
  const wsBase = clean.replace(/^http/i, 'ws');
  return `${wsBase}/v1/link?namespace=${encodeURIComponent(namespace)}`;
}

export class NotesSyncSocket {
  constructor(client, onPush, initialSeq = 0, onAppUpdate = null) {
    this.client = client;
    this.onPush = onPush;
    this.onAppUpdate = onAppUpdate;
    this.lastSeq = initialSeq;
    this.disposed = false;
    this.suspended = false;
    this.ws = null;
    this.pingTimer = null;
    this.retryTimer = null;
    this.awaitingPong = false;
    this.backoffMs = INITIAL_BACKOFF_MS;
  }

  clearTimers() {
    if (this.pingTimer) {
      globalThis.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.retryTimer) {
      globalThis.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  suspend() {
    this.suspended = true;
    this.clearTimers();
    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      sock.close(1000, 'background');
    }
  }

  resume() {
    if (this.disposed || !this.suspended) {
      return;
    }
    this.suspended = false;
    this.backoffMs = INITIAL_BACKOFF_MS;
    this.connect();
  }

  scheduleReconnect() {
    if (this.retryTimer || this.disposed || this.suspended) {
      return;
    }
    const jitter = Math.round(this.backoffMs * (0.75 + Math.random() * 0.5));
    this.backoffMs = Math.min(30000, this.backoffMs * 2);
    this.retryTimer = globalThis.setTimeout(() => {
      this.retryTimer = null;
      this.connect();
    }, jitter);
  }

  connect() {
    const offline = globalThis.navigator?.onLine === false;
    if (offline) {
      this.suspended = true;
    }
    if (this.disposed || this.suspended || offline) {
      return;
    }
    if (this.ws && (this.ws.readyState === 0 || this.ws.readyState === 1)) {
      return;
    }
    const url = buildWsUrl(this.client.baseUrl, this.client.namespace);
    let ws = null;
    try {
      ws = new globalThis.WebSocket(url);
    } catch {
      this.scheduleReconnect();
      return;
    }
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

  handleHelloAck(frame) {
    this.backoffMs = INITIAL_BACKOFF_MS;
    if (Number.isFinite(frame.latest_seq)) {
      this.lastSeq = Math.max(this.lastSeq, frame.latest_seq);
    }
    if (frame.latest_apps?.notes) {
      this.onAppUpdate?.(frame.latest_apps.notes);
    }
    if (frame.replayed > 0) {
      this.onPush(frame);
    }
  }

  handleSyncPush(frame) {
    if (!RELEVANT_ENTITIES.has(frame.entity_type)) {
      return;
    }
    if (Number.isFinite(frame.seq)) {
      this.lastSeq = Math.max(this.lastSeq, frame.seq);
    }
    this.onPush(frame);
  }

  handleNotesUpdate(frame) {
    const isNotes =
      frame.type === 'NOTES_APP_UPDATE' ||
      (frame.type === 'APP_UPDATE' && frame.app === 'notes');
    if (isNotes && frame.release) {
      this.onAppUpdate?.(frame.release);
    }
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
    } else if (frame.type === 'HELLO_ACK') {
      this.handleHelloAck(frame);
    } else if (frame.type === 'SYNC_PUSH') {
      this.handleSyncPush(frame);
    } else {
      this.handleNotesUpdate(frame);
    }
  }

  handleClose(ws, ev) {
    this.clearTimers();
    if (this.disposed || this.suspended || this.ws !== ws) {
      return;
    }
    this.ws = null;
    if (FATAL_WS_CODES.has(Number(ev?.code || 0))) {
      this.disposed = true;
      return;
    }
    if (globalThis.navigator?.onLine === false) {
      this.suspended = true;
      return;
    }
    this.scheduleReconnect();
  }

  dispose() {
    this.disposed = true;
    this.clearTimers();
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
