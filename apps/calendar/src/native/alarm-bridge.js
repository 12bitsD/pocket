import { ALARM_QUEUED } from '../domain/calendar-model.js';
import {
  isAlarmEvent,
  isSchedulableMeTodo
} from '../domain/local-mutations.js';
import { isRecurringTodo } from '../domain/todo-model.js';
import {
  buildDesiredNativeAlarms,
  normalizePermissions,
  resolveAlarmPlugin
} from './native-alarm-mapper.js';

export {
  buildDesiredNativeAlarms,
  detectNativeAndroid
} from './native-alarm-mapper.js';

function sameAlarmInputs(prev, snap) {
  return Boolean(prev) &&
    prev.todos === snap.todos &&
    prev.masterEvents === snap.masterEvents &&
    prev.todayIso === snap.todayIso;
}

function lookupAlarmStatus(state, entityType, entityId) {
  if (entityType === 'todo') {
    const td = state.todos.find((t) => t.todo_id === entityId);
    return isSchedulableMeTodo(td) ? (td.alarm_status || ALARM_QUEUED) : null;
  }
  const ev = state.masterEvents.find((e) => e.event_id === entityId);
  return isAlarmEvent(ev) ? (ev.alarm_status || ALARM_QUEUED) : null;
}

function shouldReportArmTransition(cur, next) {
  const validNext = next === 'EXECUTED' || next === 'FAILED';
  if (!cur || !validNext) {
    return false;
  }
  if (cur === ALARM_QUEUED) {
    return true;
  }
  return cur !== next && (cur === 'FAILED' || next === 'FAILED');
}

async function applyArmResults(rt, results) {
  for (const item of results || []) {
    const entityType = item.entityType || item.entity_type;
    const entityId = String(item.entityId || item.entity_id || '');
    const status = item.status;
    const cur = lookupAlarmStatus(rt.storeApi.getState(), entityType, entityId);
    if (shouldReportArmTransition(cur, status)) {
      await rt.storeApi
        .sendAlarmReceipt({ entityType, entityId, status })
        .catch((err) => {
          rt.ctx.lastBridgeError = err;
        });
    }
  }
}

function normalizeDrainedEvent(ev) {
  return {
    entityType: ev.entityType || ev.entity_type,
    entityId: String(ev.entityId || ev.entity_id || ''),
    kind: ev.eventKind || ev.event_kind
  };
}

async function applyTodoRingingEvent(storeApi, ev) {
  const td = storeApi.getState().todos.find((t) => t.todo_id === ev.entityId);
  if (!td) {
    return;
  }
  if (ev.kind === 'DISMISSED' && !isRecurringTodo(td) && !td.done) {
    await storeApi.toggleTodo(ev.entityId);
    return;
  }
  if (ev.kind === 'SKIP_CONSUMED' && td.skip_next) {
    await storeApi.saveTodo({ todo_id: ev.entityId, skip_next: false });
  }
}

async function applyDrainedEvent(storeApi, rawEv) {
  const ev = normalizeDrainedEvent(rawEv);
  if (ev.entityType === 'todo' && ev.kind !== 'MISSED') {
    await applyTodoRingingEvent(storeApi, ev);
    return;
  }
  if (ev.kind === 'MISSED' &&
      lookupAlarmStatus(storeApi.getState(), ev.entityType, ev.entityId)) {
    await storeApi.sendAlarmReceipt({
      entityType: ev.entityType,
      entityId: ev.entityId,
      status: 'MISSED'
    });
  }
}

function bindResumeListeners(onResume) {
  const cleanups = [];
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('focus', onResume);
    cleanups.push(() => window.removeEventListener('focus', onResume));
  }
  if (typeof document !== 'undefined' && document.addEventListener) {
    const onVis = () => {
      if (document.visibilityState !== 'hidden') {
        onResume();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    cleanups.push(
      () => document.removeEventListener('visibilitychange', onVis)
    );
  }
  return () => {
    for (const fn of cleanups) {
      fn();
    }
  };
}

const PERMISSION_KEYS = Object.freeze([
  'exactAlarm',
  'notifications',
  'fullScreenIntent',
  'batteryOptimization',
  'liveUpdatesSupported',
  'liveUpdates'
]);

function samePermissions(a, b) {
  if (!a || !b) {
    return false;
  }
  return PERMISSION_KEYS.every((key) => Boolean(a[key]) === Boolean(b[key]));
}

async function executePermissionRefresh(rt) {
  if (rt.disposed || typeof rt.plugin.checkPermissions !== 'function') {
    return rt.ctx.state.nativePermissions;
  }
  const raw = await rt.plugin.checkPermissions();
  if (!rt.disposed) {
    const perms = normalizePermissions(raw);
    if (!samePermissions(perms, rt.ctx.state.nativePermissions)) {
      rt.ctx.state = { ...rt.ctx.state, nativePermissions: perms };
      rt.ctx.notify();
    }
  }
  return rt.ctx.state.nativePermissions;
}

async function executeRingingDrain(rt) {
  if (rt.disposed || typeof rt.plugin.drainRingingEvents !== 'function') {
    return [];
  }
  const res = await rt.plugin.drainRingingEvents();
  const events = res?.events || [];
  for (const item of events) {
    if (!rt.disposed) {
      await applyDrainedEvent(rt.storeApi, item);
    }
  }
  return events;
}

async function executeAlarmSync(rt, force = false) {
  if (rt.disposed || typeof rt.plugin.syncAlarms !== 'function') {
    return;
  }
  const snap = rt.storeApi.getState();
  const alarms = buildDesiredNativeAlarms(snap, rt.ctx.timezone);
  const nextHash = JSON.stringify(alarms);
  if (nextHash === rt.lastSpecHash && !force) {
    return;
  }
  const res = await rt.plugin.syncAlarms({ alarms });
  rt.lastSpecHash = nextHash;
  if (!rt.disposed) {
    await applyArmResults(rt, res?.results);
  }
}

async function executeLaunchActionDrain(rt) {
  if (rt.disposed ||
      !rt.onLaunchAction ||
      typeof rt.plugin.consumeLaunchAction !== 'function') {
    return;
  }
  const res = await rt.plugin.consumeLaunchAction();
  const action = String(res?.action || '').trim();
  if (action && !rt.disposed) {
    rt.onLaunchAction(action);
  }
}

function recordBridgeError(rt) {
  return (err) => {
    rt.ctx.lastBridgeError = err;
  };
}

function createResumeScheduler(rt, enqueue, scheduleSync, onErr) {
  let scheduled = false;
  return () => {
    if (rt.disposed || scheduled) {
      return;
    }
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      const drain = enqueue(() => executeLaunchActionDrain(rt));
      const perms = enqueue(() => executePermissionRefresh(rt));
      const events = enqueue(() => executeRingingDrain(rt))
        .then(() => scheduleSync(true));
      const surface = rt.ctx.surfaceBridge?.syncState?.() || null;
      Promise.all([drain, perms, events, surface]).catch(onErr);
    });
  };
}

function createBridgeRuntime(ctx, storeApi, plugin, options) {
  const rt = {
    ctx,
    storeApi,
    plugin,
    onLaunchAction: options?.onLaunchAction || null,
    disposed: false,
    syncScheduled: false,
    lastSpecHash: '',
    chain: Promise.resolve()
  };
  const onErr = recordBridgeError(rt);
  const enqueue = (fn) => {
    rt.chain = rt.chain.then(fn, fn);
    return rt.chain;
  };
  const scheduleSync = (force = false) => {
    rt.forceSync = rt.forceSync || Boolean(force);
    if (rt.disposed || rt.syncScheduled) {
      return;
    }
    rt.syncScheduled = true;
    queueMicrotask(() => {
      rt.syncScheduled = false;
      const shouldForce = Boolean(rt.forceSync);
      rt.forceSync = false;
      enqueue(() => executeAlarmSync(rt, shouldForce)).catch(onErr);
    });
  };
  return {
    rt,
    scheduleSync,
    scheduleResumePass: createResumeScheduler(rt, enqueue, scheduleSync, onErr),
    refreshPermissions: () => enqueue(() => executePermissionRefresh(rt)),
    drainRingingEvents: () => enqueue(() => executeRingingDrain(rt)),
    drainLaunchAction: () => enqueue(() => executeLaunchActionDrain(rt))
  };
}

function bindAlarmInputSubscription(storeApi, ctrl) {
  let prev = null;
  return storeApi.subscribe((snap) => {
    if (sameAlarmInputs(prev, snap)) {
      return;
    }
    prev = {
      todos: snap.todos,
      masterEvents: snap.masterEvents,
      todayIso: snap.todayIso
    };
    ctrl.scheduleSync();
  });
}

export function attachNativeAlarmBridge(ctx, storeApi, options) {
  const plugin = resolveAlarmPlugin(options);
  if (!plugin) {
    return Object.freeze({
      refreshPermissions: async () => null,
      openPermission: async () => null,
      drainRingingEvents: async () => [],
      drainLaunchAction: async () => null,
      testRing: async () => null,
      destroy: () => {}
    });
  }
  const ctrl = createBridgeRuntime(ctx, storeApi, plugin, options);
  const unsubStore = bindAlarmInputSubscription(storeApi, ctrl);
  const unbindResume = bindResumeListeners(ctrl.scheduleResumePass);
  ctrl.scheduleResumePass();

  return Object.freeze({
    refreshPermissions: ctrl.refreshPermissions,
    drainLaunchAction: ctrl.drainLaunchAction,
    openPermission: async (target) => {
      if (ctrl.rt.disposed ||
          typeof plugin.openPermissionSettings !== 'function') {
        return null;
      }
      return plugin.openPermissionSettings({ target });
    },
    drainRingingEvents: ctrl.drainRingingEvents,
    testRing: async () => {
      if (ctrl.rt.disposed || typeof plugin.testRing !== 'function') {
        return null;
      }
      return plugin.testRing();
    },
    destroy: () => {
      ctrl.rt.disposed = true;
      unsubStore();
      unbindResume();
    }
  });
}
