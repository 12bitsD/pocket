import {
  isAlarmEvent,
  isSchedulableMeTodo
} from '../domain/local-mutations.js';
import {
  canUseOfflineQueue,
  dropEntityReceipts,
  findQueuedMutation,
  isOfflineFallbackError,
  normalizeOfflineQueue
} from './offline-queue.js';
import {
  captureCloudSession,
  isCloudSessionCurrent,
  isCurrentSessionFlushActive
} from './session-guard.js';

export const BENIGN_RECEIPT_CODES = Object.freeze([
  'NOT_ALARM_ENTITY',
  'NOT_FOUND',
  'TODO_NOT_FOUND',
  'EVENT_NOT_FOUND'
]);

export function isReceiptEligibleInState(state, entityType, entityId) {
  if (entityType === 'todo') {
    const td = state.todos.find((item) => item.todo_id === entityId);
    return isSchedulableMeTodo(td);
  }
  if (entityType === 'event') {
    const ev = state.masterEvents.find((item) => item.event_id === entityId);
    return isAlarmEvent(ev);
  }
  return false;
}

export function applyLocalAlarmStatus(state, entityType, entityId, status) {
  const isTodo = entityType === 'todo';
  const listKey = isTodo ? 'todos' : 'masterEvents';
  const idKey = isTodo ? 'todo_id' : 'event_id';
  const list = state[listKey];
  const idx = list.findIndex((item) => item[idKey] === entityId);
  if (idx === -1 || list[idx].alarm_status === status) {
    return state;
  }
  const nextList = [...list];
  nextList[idx] = { ...nextList[idx], alarm_status: status };
  return { ...state, [listKey]: nextList };
}

function enqueueAlarmReceipt(ctx, rec) {
  const q = normalizeOfflineQueue(ctx.state.offlineQueue);
  const filtered = dropEntityReceipts(q.receipts, rec.entityType, rec.entityId);
  filtered.push(rec);
  ctx.state = {
    ...applyLocalAlarmStatus(
      ctx.state, rec.entityType, rec.entityId, rec.status
    ),
    offlineQueue: { mutations: q.mutations, receipts: filtered }
  };
  ctx.notify();
  if (ctx.state.connectionStatus === 'online' &&
      !isCurrentSessionFlushActive(ctx)) {
    ctx.flushOffline?.();
  }
  return {
    type: 'QUEUED_OFFLINE',
    entity_type: rec.entityType,
    entity_id: rec.entityId,
    status: rec.status
  };
}

function shouldHoldReceiptInQueue(ctx, rec) {
  const hasMut = Boolean(
    findQueuedMutation(ctx.state.offlineQueue, rec.entityType, rec.entityId)
  );
  if (hasMut || isCurrentSessionFlushActive(ctx)) {
    return true;
  }
  return !ctx.client.isConnected() || ctx.state.connectionStatus !== 'online';
}

function normalizeReceiptInput(rawRec) {
  return {
    entityType: rawRec.entityType || rawRec.entity_type,
    entityId: String(rawRec.entityId || rawRec.entity_id || ''),
    status: rawRec.status
  };
}

export function sendRawReceiptFrame(ctx, rec) {
  return ctx.client.sendWsFrame({
    type: 'ALARM_RECEIPT',
    entity_type: rec.entityType,
    entity_id: rec.entityId,
    status: rec.status
  });
}

async function sendLiveReceiptOrFallback(ctx, rec) {
  const session = captureCloudSession(ctx);
  try {
    return await sendRawReceiptFrame(ctx, rec);
  } catch (err) {
    if (!isCloudSessionCurrent(ctx, session)) {
      return { type: 'STALE_SESSION', status: rec.status };
    }
    if (isOfflineFallbackError(ctx, err)) {
      return enqueueAlarmReceipt(ctx, rec);
    }
    if (BENIGN_RECEIPT_CODES.includes(err.code)) {
      return { type: 'SKIPPED_STALE', code: err.code };
    }
    throw err;
  }
}

export async function dispatchOrQueueAlarmReceipt(ctx, rawRec) {
  const rec = normalizeReceiptInput(rawRec);
  const eligible = isReceiptEligibleInState(
    ctx.state, rec.entityType, rec.entityId
  );
  if (!eligible) {
    return { type: 'SKIPPED_INACTIVE', status: rec.status };
  }
  const prevState = ctx.state;
  ctx.state = applyLocalAlarmStatus(
    ctx.state, rec.entityType, rec.entityId, rec.status
  );
  if (ctx.state !== prevState) {
    ctx.notify();
  }
  if (ctx.state.mode !== 'cloud') {
    return { type: 'LOCAL_RECEIPT', status: rec.status };
  }
  if (shouldHoldReceiptInQueue(ctx, rec) && canUseOfflineQueue(ctx)) {
    return enqueueAlarmReceipt(ctx, rec);
  }
  return sendLiveReceiptOrFallback(ctx, rec);
}
