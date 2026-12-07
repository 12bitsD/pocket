const ACK_TYPES = Object.freeze(['RECEIPT_ACK', 'OVERRIDE_ACK', 'PONG']);
const MAX_RECONNECT_DELAY_MS = 30000;

export function parseFrameSafe(raw) {
  let parsed = null;
  try {
    parsed = JSON.parse(String(raw));
  } catch {
    parsed = null;
  }
  return parsed;
}

export function bindSocketEvents(ws, handlers) {
  if (typeof ws.addEventListener === 'function') {
    ws.addEventListener('open', handlers.onOpen);
    ws.addEventListener('message', handlers.onMessage);
    ws.addEventListener('close', handlers.onClose);
    ws.addEventListener('error', handlers.onError);
    return;
  }
  ws.onopen = handlers.onOpen;
  ws.onmessage = handlers.onMessage;
  ws.onclose = handlers.onClose;
  ws.onerror = handlers.onError;
}

function settleNextPending(ctx, frame, deps) {
  const waiter = ctx.pendingAcks.shift();
  if (!waiter) {
    return;
  }
  clearTimeout(waiter.timer);
  if (frame.type === 'ERROR') {
    waiter.reject(deps.makeError(400, frame.code, frame.message));
  } else {
    waiter.resolve(frame);
  }
  if (ctx.wantSuspend && ctx.pendingAcks.length === 0) {
    deps.onDrain();
  }
}

function handleHelloAck(ctx, frame, handshake) {
  ctx.attempt = 0;
  ctx.ready = true;
  ctx.onStatusChange?.({ status: 'online' });
  const ackInfo = {
    ...frame,
    catchupFrames: handshake.catchupFrames
  };
  ctx.onHelloAck?.(ackInfo);
  handshake.resolve(ackInfo);
}

function handleCalendarUpdate(ctx, frame) {
  if ((frame.app || frame.release?.app || 'calendar') === 'calendar') {
    ctx.onAppUpdate?.(frame.release || null);
  }
}

export function handleIncomingFrame(ctx, frame, deps) {
  if (!frame || typeof frame !== 'object') {
    return;
  }
  if (frame.type === 'SYNC_PUSH') {
    if (!ctx.ready) {
      deps.handshake.catchupFrames.push(frame);
      return;
    }
    ctx.onSyncFrame?.(frame);
    return;
  }
  if (frame.type === 'APP_UPDATE') {
    handleCalendarUpdate(ctx, frame);
    return;
  }
  if (frame.type === 'HELLO_ACK') {
    handleHelloAck(ctx, frame, deps.handshake);
    return;
  }
  if (ACK_TYPES.includes(frame.type) || frame.type === 'ERROR') {
    settleNextPending(ctx, frame, deps);
  }
}

export function computeReconnectDelay(baseDelayMs, attempt) {
  const raw = Math.min(MAX_RECONNECT_DELAY_MS, baseDelayMs * (2 ** attempt));
  if (attempt < 2) {
    return raw;
  }
  const jitter = 0.85 + (Math.random() * 0.3);
  return Math.min(MAX_RECONNECT_DELAY_MS, Math.round(raw * jitter));
}

export function createHandshakeState(sentLastSeq, resolve, reject) {
  let settled = false;
  const once = (fn) => (val) => {
    if (!settled) {
      settled = true;
      fn(val);
    }
  };
  return {
    sentLastSeq,
    catchupFrames: [],
    resolve: once(resolve),
    reject: once(reject)
  };
}
