import { CloudRpcError } from '../api/cloud-client.js';
import {
  buildEventSetParams,
  toMasterEvent
} from '../domain/calendar-model.js';
import { addDaysIso, localDateIso } from '../domain/date-time.js';
import {
  buildOptimisticEventSave,
  buildOptimisticTodoSave,
  buildOptimisticTodoToggle
} from '../domain/local-mutations.js';
import { buildTodoSetParams } from '../domain/todo-model.js';
import { flushOfflineQueue } from './offline-flush.js';
import {
  callSessionRpc,
  captureCloudSession,
  isCloudSessionCurrent,
  isCurrentSessionFlushActive
} from './session-guard.js';
import {
  isOfflineFallbackError,
  recordOfflineEventDelete,
  recordOfflineEventSave,
  recordOfflineTodoDelete,
  recordOfflineTodoSave,
  recordOfflineTodoToggle,
  shouldBypassRpcOffline
} from './offline-queue.js';
import {
  deleteByRevision,
  mergeTodoList,
  upsertByRevision
} from './sync-reducer.js';

export { refreshMonthRangeAction } from './month-range-actions.js';

const ENTITY_SPECS = Object.freeze({
  event: Object.freeze({
    listKey: 'masterEvents',
    idKey: 'event_id',
    deleteMethod: 'event.delete',
    recordOfflineDelete: recordOfflineEventDelete
  }),
  todo: Object.freeze({
    listKey: 'todos',
    idKey: 'todo_id',
    deleteMethod: 'todo.delete',
    recordOfflineDelete: recordOfflineTodoDelete
  })
});

function commitUpsert(ctx, kind, item) {
  const { listKey, idKey } = ENTITY_SPECS[kind];
  ctx.state = {
    ...ctx.state,
    [listKey]: upsertByRevision(ctx.state[listKey], idKey, item)
  };
  ctx.notify(new Set([listKey]));
  return item;
}

async function callWriteWithConflictSync(ctx, session, method, params) {
  try {
    return await ctx.client.callRpc(method, params, { signal: session.signal });
  } catch (err) {
    if (err?.status === 409 && typeof ctx.resyncSnapshot === 'function') {
      await ctx.resyncSnapshot();
    }
    throw err;
  }
}

function runOfflinePath(ctx, spec) {
  const queuedVal = spec.onOffline();
  if (ctx.state.connectionStatus === 'online' &&
      !isCurrentSessionFlushActive(ctx)) {
    flushOfflineQueue(ctx);
  }
  return { offline: true, value: queuedVal };
}

function restoreEntitySnapshot(ctx, kind, snapshot) {
  if (!snapshot) {
    return;
  }
  const { listKey, idKey } = ENTITY_SPECS[kind];
  const list = ctx.state[listKey];
  const idx = list.findIndex((it) => it[idKey] === snapshot[idKey]);
  const next = idx === -1
    ? [snapshot, ...list]
    : list.map((it, i) => (i === idx ? snapshot : it));
  ctx.state = { ...ctx.state, [listKey]: next };
  ctx.notify(new Set([listKey]));
}

async function runCloudWriteWithOffline(ctx, spec) {
  const session = captureCloudSession(ctx);
  if (shouldBypassRpcOffline(ctx, spec.entityType, spec.entityId)) {
    return { stale: false, ...runOfflinePath(ctx, spec) };
  }
  try {
    const value = await callWriteWithConflictSync(
      ctx, session, spec.method, spec.params
    );
    const stale = !isCloudSessionCurrent(ctx, session);
    return { stale, offline: false, value };
  } catch (err) {
    if (!isCloudSessionCurrent(ctx, session)) {
      return { stale: true, offline: false, value: null };
    }
    if (isOfflineFallbackError(ctx, err)) {
      return { stale: false, ...runOfflinePath(ctx, spec) };
    }
    spec.rollback?.();
    throw err;
  }
}

async function removeScopedLocalEvent(ctx, existing, opts) {
  const date = opts.instance_date || ctx.state.todayIso;
  if (opts.scope === 'single') {
    const excluded = new Set([...(existing.excluded_dates || []), date]);
    return saveEventAction(ctx, {
      event_id: existing.event_id,
      excluded_dates: [...excluded].sort()
    });
  }
  return saveEventAction(ctx, {
    event_id: existing.event_id,
    repeat_until: addDaysIso(date, -1)
  });
}

function resolveScopeParams(opts) {
  if (!opts?.scope || opts.scope === 'all') {
    return {};
  }
  return { scope: opts.scope, instance_date: opts.instance_date };
}

function shouldUseScopedUpdate(kind, existing, opts) {
  return kind === 'event' && Boolean(existing) &&
    Boolean(opts?.scope && opts.scope !== 'all');
}

function removeFromLocalState(ctx, spec, id) {
  ctx.state = {
    ...ctx.state,
    [spec.listKey]: deleteByRevision(
      ctx.state[spec.listKey], spec.idKey, id, null
    )
  };
  ctx.notify(new Set([spec.listKey]));
}

async function removeEntityAction(ctx, kind, rawId, opts) {
  const spec = ENTITY_SPECS[kind];
  const id = String(rawId);
  const existing = ctx.state[spec.listKey].find(
    (item) => item[spec.idKey] === id
  );
  if (shouldUseScopedUpdate(kind, existing, opts)) {
    return removeScopedLocalEvent(ctx, existing, opts);
  }
  removeFromLocalState(ctx, spec, id);
  if (ctx.state.mode !== 'cloud') {
    return;
  }
  await runCloudWriteWithOffline(ctx, {
    entityType: kind,
    entityId: id,
    method: spec.deleteMethod,
    params: {
      [spec.idKey]: id,
      base_revision: existing?.revision,
      ...resolveScopeParams(opts)
    },
    onOffline: () => spec.recordOfflineDelete(ctx, id),
    rollback: () => restoreEntitySnapshot(ctx, kind, existing)
  });
}

export async function saveEventAction(ctx, draft) {
  const editId = draft.event_id || draft.id || null;
  const existing = editId
    ? ctx.state.masterEvents.find((e) => e.event_id === String(editId))
    : null;
  const params = buildEventSetParams(draft, existing);
  if (ctx.state.mode !== 'cloud') {
    const localEv = buildOptimisticEventSave(params, existing, {
      idPrefix: 'demo_ev'
    });
    return commitUpsert(ctx, 'event', localEv);
  }
  const out = await runCloudWriteWithOffline(ctx, {
    entityType: 'event',
    entityId: existing?.event_id || null,
    method: 'event.set',
    params,
    onOffline: () => recordOfflineEventSave(ctx, params, existing)
  });
  if (out.stale || out.offline) {
    return out.value;
  }
  commitUpsert(ctx, 'event', toMasterEvent(out.value));
  return out.value;
}

export function removeEventAction(ctx, eventId, opts) {
  return removeEntityAction(ctx, 'event', eventId, opts);
}

export async function saveTodoAction(ctx, draft) {
  const editId = draft.todo_id || draft.id || null;
  const existing = editId
    ? ctx.state.todos.find((t) => t.todo_id === String(editId))
    : null;
  const params = buildTodoSetParams(draft, existing, {
    todayIso: localDateIso(0, ctx.clock()),
    timezone: ctx.timezone
  });
  if (ctx.state.mode !== 'cloud') {
    const localTd = buildOptimisticTodoSave(params, existing, 'demo_td');
    return commitUpsert(ctx, 'todo', localTd);
  }
  const out = await runCloudWriteWithOffline(ctx, {
    entityType: 'todo',
    entityId: existing?.todo_id || null,
    method: 'todo.set',
    params,
    onOffline: () => recordOfflineTodoSave(ctx, params, existing)
  });
  if (out.stale || out.offline) {
    return out.value;
  }
  return commitUpsert(ctx, 'todo', out.value);
}

export async function toggleTodoAction(ctx, todoId) {
  const id = String(todoId);
  const existing = ctx.state.todos.find((t) => t.todo_id === id);
  if (!existing) {
    return null;
  }
  if (ctx.state.mode !== 'cloud') {
    return commitUpsert(ctx, 'todo', buildOptimisticTodoToggle(existing));
  }
  const optimistic = {
    ...buildOptimisticTodoToggle(existing),
    revision: existing.revision
  };
  commitUpsert(ctx, 'todo', optimistic);
  const out = await runCloudWriteWithOffline(ctx, {
    entityType: 'todo',
    entityId: id,
    method: 'todo.toggle',
    params: { todo_id: id, base_revision: existing.revision },
    onOffline: () => recordOfflineTodoToggle(ctx, existing),
    rollback: () => restoreEntitySnapshot(ctx, 'todo', existing)
  });
  if (out.offline) {
    return out.value;
  }
  if (!out.stale) {
    commitUpsert(ctx, 'todo', out.value);
  }
  return out.value;
}

export async function toggleSkipNextAction(ctx, todoId) {
  const existing = ctx.state.todos.find((t) => t.todo_id === String(todoId));
  if (!existing) {
    return null;
  }
  return saveTodoAction(ctx, {
    todo_id: existing.todo_id,
    skip_next: !existing.skip_next
  });
}

export function removeTodoAction(ctx, todoId) {
  return removeEntityAction(ctx, 'todo', todoId);
}

export async function triggerAgentTodoAction(ctx, todoId) {
  if (ctx.state.mode !== 'cloud') {
    throw new CloudRpcError(400, 'DEMO_MODE', 'Connect Pocket Cloud first');
  }
  const id = String(todoId);
  const session = captureCloudSession(ctx);
  const result = await callSessionRpc(ctx, session, 'todo.trigger', {
    todo_id: id
  });
  if (!result) {
    return result;
  }
  const tdRes = await callSessionRpc(ctx, session, 'todo.list', {});
  if (!tdRes) {
    return result;
  }
  ctx.state = {
    ...ctx.state,
    todos: mergeTodoList(ctx.state.todos, tdRes.todos)
  };
  ctx.notify();
  return result;
}
