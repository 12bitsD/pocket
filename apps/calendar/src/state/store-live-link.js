import { createCloudClient } from '../api/cloud-client.js';
import { applyIncomingRelease } from '../native/update-bridge.js';
import { handleHelloAckSession } from './cloud-session.js';
import { reapplyOfflineOverlay } from './offline-flush.js';
import { applySyncFrame } from './sync-reducer.js';

function flushScheduledNotify(ctx, notify) {
  ctx.syncScheduled = false;
  const keys = ctx.pendingNotifyKeys;
  ctx.pendingNotifyKeys = new Set();
  if (ctx.state.mode !== 'cloud' && !keys.has('mode')) {
    return;
  }
  notify(ctx, keys);
  ctx.persistence.flushNow();
}

function scheduleStoreNotify(ctx, notify, keys) {
  for (const key of keys) {
    ctx.pendingNotifyKeys.add(key);
  }
  if (!ctx.syncScheduled) {
    ctx.syncScheduled = true;
    queueMicrotask(() => flushScheduledNotify(ctx, notify));
  }
}

function applyLiveSyncFrame(ctx, notify, frame) {
  if (Array.isArray(ctx.syncBuffer)) {
    ctx.syncBuffer.push(frame);
    return;
  }
  const prevEvents = ctx.state.masterEvents;
  const prevTodos = ctx.state.todos;
  ctx.state = reapplyOfflineOverlay(applySyncFrame(ctx.state, frame));
  const keys = new Set(['lastSeq']);
  if (ctx.state.masterEvents !== prevEvents) {
    keys.add('masterEvents');
  }
  if (ctx.state.todos !== prevTodos) {
    keys.add('todos');
  }
  scheduleStoreNotify(ctx, notify, keys);
}

function handleClientStatusChange(ctx, notify, ev) {
  if (ctx.state.mode !== 'cloud') {
    return;
  }
  const prev = ctx.state.connectionStatus;
  const attempt = Number(ev.attempt || 0);
  if (prev === ev.status && (ctx.state.reconnectAttempt || 0) === attempt) {
    return;
  }
  ctx.state = {
    ...ctx.state,
    connectionStatus: ev.status,
    reconnectAttempt: attempt
  };
  const affectsBanner = ev.status === 'offline' || prev === 'offline';
  notify(
    ctx,
    affectsBanner
      ? undefined
      : new Set(['connectionStatus', 'reconnectAttempt'])
  );
}

export function attachStoreClient(ctx, options, notify) {
  ctx.client = createCloudClient({
    fetchImpl: options?.fetchImpl,
    WebSocketImpl: options?.WebSocketImpl,
    reconnectBaseMs: options?.reconnectBaseMs,
    getSession: () => ({
      baseUrl: ctx.state.baseUrl,
      namespace: ctx.state.namespace,
      source: ctx.state.identity?.source || (ctx.isNative ? 'local' : 'web'),
      lastSeq: ctx.helloCursor ?? ctx.state.lastSeq,
      signal: ctx.sessionAbort.signal
    }),
    onSyncFrame: (frame) => {
      if (ctx.state.mode === 'cloud') {
        applyLiveSyncFrame(ctx, notify, frame);
      }
    },
    onAppUpdate: (release) => {
      applyIncomingRelease(ctx, release).catch(() => {});
    },
    onHelloAck: (ack) => {
      if (ack?.latest_app) {
        applyIncomingRelease(ctx, ack.latest_app).catch(() => {});
      }
      handleHelloAckSession(ctx, ack).catch((err) => {
        ctx.lastBootError = err;
      });
    },
    onStatusChange: (ev) => handleClientStatusChange(ctx, notify, ev)
  });
}
