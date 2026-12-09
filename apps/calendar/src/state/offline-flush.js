import { toMasterEvent } from '../domain/calendar-model.js';
import {
  BENIGN_RECEIPT_CODES,
  applyLocalAlarmStatus,
  isReceiptEligibleInState,
  sendRawReceiptFrame
} from './alarm-receipts.js';
import {
  hasPendingOfflineItems,
  isOfflineFallbackError,
  normalizeOfflineQueue,
  replaceEntityItem
} from './offline-queue.js';
import {
  captureCloudSession,
  isCloudSessionCurrent
} from './session-guard.js';
import {
  deleteByRevision,
  upsertByRevision
} from './sync-reducer.js';

export function reapplyOfflineOverlay(state) {
  const q = normalizeOfflineQueue(state.offlineQueue);
  if (!hasPendingOfflineItems(q)) {
    return state;
  }
  let masterEvents = [...state.masterEvents];
  let todos = [...state.todos];
  for (const mut of q.mutations) {
    if (mut.entityType === 'event') {
      masterEvents = mut.method === 'event.delete'
        ? deleteByRevision(masterEvents, 'event_id', mut.entityId, null)
        : replaceEntityItem(masterEvents, 'event_id', mut.snapshot);
    } else if (mut.entityType === 'todo') {
      todos = mut.method === 'todo.delete'
        ? deleteByRevision(todos, 'todo_id', mut.entityId, null)
        : replaceEntityItem(todos, 'todo_id', mut.snapshot);
    }
  }
  let overlaid = { ...state, masterEvents, todos };
  for (const rec of q.receipts) {
    if (isReceiptEligibleInState(overlaid, rec.entityType, rec.entityId)) {
      overlaid = applyLocalAlarmStatus(
        overlaid, rec.entityType, rec.entityId, rec.status
      );
    }
  }
  return overlaid;
}

function dropQueueEntry(ctx, kind, targetItem) {
  const q = normalizeOfflineQueue(ctx.state.offlineQueue);
  ctx.state = {
    ...ctx.state,
    offlineQueue: {
      mutations: kind === 'mutation'
        ? q.mutations.filter((m) => m !== targetItem)
        : q.mutations,
      receipts: kind === 'receipt'
        ? q.receipts.filter((r) => r !== targetItem)
        : q.receipts
    }
  };
}

function applyRpcFlushResult(ctx, item, res) {
  if (!res) {
    return;
  }
  if (item.method === 'event.set') {
    ctx.state = {
      ...ctx.state,
      masterEvents: upsertByRevision(
        ctx.state.masterEvents, 'event_id', toMasterEvent(res)
      )
    };
  } else if (item.method === 'todo.set' || item.method === 'todo.toggle') {
    ctx.state = {
      ...ctx.state,
      todos: upsertByRevision(ctx.state.todos, 'todo_id', res)
    };
  }
}

function restoreDeletedSnapshot(ctx, item) {
  if (!item.snapshot) {
    return;
  }
  const isTodo = item.entityType === 'todo';
  const listKey = isTodo ? 'todos' : 'masterEvents';
  const idKey = isTodo ? 'todo_id' : 'event_id';
  const restored = {
    ...item.snapshot,
    revision: (item.snapshot.revision || 1) + 1
  };
  ctx.state = {
    ...ctx.state,
    [listKey]: upsertByRevision(ctx.state[listKey], idKey, restored)
  };
}

function handleMutationFlushError(ctx, item, err, stats) {
  stats.hadConflictOrMissing = true;
  ctx.state = { ...ctx.state, lastSyncConflict: Date.now() };
  const status = Number(err?.status || 0);
  const isDelete = item.method.endsWith('.delete');
  if (isDelete && item.snapshot) {
    restoreDeletedSnapshot(ctx, item);
  }
  const missingDelete = isDelete && (status === 404 ||
    BENIGN_RECEIPT_CODES.includes(err?.code));
  if (status === 409 || missingDelete) {
    dropQueueEntry(ctx, 'mutation', item);
    return 'continue';
  }
  return 'pause';
}

async function flushNextMutation(ctx, item, stats, session) {
  let res = null;
  try {
    res = await ctx.client.callRpc(item.method, item.params, {
      signal: session.signal
    });
  } catch (err) {
    if (!isCloudSessionCurrent(ctx, session)) {
      stats.stale = true;
      return 'pause';
    }
    if (isOfflineFallbackError(ctx, err)) {
      return 'pause';
    }
    return handleMutationFlushError(ctx, item, err, stats);
  }
  if (!isCloudSessionCurrent(ctx, session)) {
    stats.stale = true;
    return 'pause';
  }
  if (item.kind === 'rpc') {
    applyRpcFlushResult(ctx, item, res);
  }
  dropQueueEntry(ctx, 'mutation', item);
  return 'continue';
}

async function flushNextReceipt(ctx, rec, stats, session) {
  if (!isCloudSessionCurrent(ctx, session)) {
    stats.stale = true;
    return 'pause';
  }
  if (!isReceiptEligibleInState(ctx.state, rec.entityType, rec.entityId)) {
    dropQueueEntry(ctx, 'receipt', rec);
    return 'continue';
  }
  try {
    await sendRawReceiptFrame(ctx, rec);
  } catch (err) {
    if (!isCloudSessionCurrent(ctx, session)) {
      stats.stale = true;
      return 'pause';
    }
    if (isOfflineFallbackError(ctx, err)) {
      return 'pause';
    }
    dropQueueEntry(ctx, 'receipt', rec);
    return 'continue';
  }
  if (!isCloudSessionCurrent(ctx, session)) {
    stats.stale = true;
    return 'pause';
  }
  dropQueueEntry(ctx, 'receipt', rec);
  ctx.state = applyLocalAlarmStatus(
    ctx.state, rec.entityType, rec.entityId, rec.status
  );
  return 'continue';
}

async function drainOfflineQueueItems(ctx, stats, session) {
  while (hasPendingOfflineItems(ctx.state.offlineQueue)) {
    if (!isCloudSessionCurrent(ctx, session) ||
        ctx.state.connectionStatus !== 'online') {
      stats.stale = !isCloudSessionCurrent(ctx, session);
      return;
    }
    const q = normalizeOfflineQueue(ctx.state.offlineQueue);
    const nextMut = q.mutations[0] || null;
    const step = nextMut
      ? await flushNextMutation(ctx, nextMut, stats, session)
      : await flushNextReceipt(ctx, q.receipts[0], stats, session);
    if (step === 'pause') {
      return;
    }
  }
}

export function flushOfflineQueue(ctx) {
  if (!hasPendingOfflineItems(ctx.state.offlineQueue) ||
      ctx.state.mode !== 'cloud') {
    return Promise.resolve();
  }
  const runFlush = async () => {
    const session = captureCloudSession(ctx);
    if (!isCloudSessionCurrent(ctx, session) ||
        ctx.state.connectionStatus !== 'online') {
      return;
    }
    const stats = { hadConflictOrMissing: false, stale: false };
    ctx.flushingOffline = true;
    ctx.activeFlushSession = session;
    try {
      await drainOfflineQueueItems(ctx, stats, session);
    } finally {
      if (ctx.activeFlushSession === session) {
        ctx.flushingOffline = false;
        ctx.activeFlushSession = null;
      }
      if (!stats.stale && isCloudSessionCurrent(ctx, session)) {
        ctx.state = reapplyOfflineOverlay(ctx.state);
        ctx.notify();
      }
    }
    const shouldResync = !stats.stale && stats.hadConflictOrMissing &&
      typeof ctx.resyncSnapshot === 'function';
    if (shouldResync) {
      await ctx.resyncSnapshot();
    }
  };
  ctx.flushChain = (ctx.flushChain || Promise.resolve()).then(
    runFlush, runFlush
  );
  return ctx.flushChain;
}
