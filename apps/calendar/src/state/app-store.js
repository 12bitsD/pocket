import { createCloudClient } from '../api/cloud-client.js';
import { dateViewPatch } from '../domain/date-time.js';
import {
  attachNativeAlarmBridge,
  detectNativeAndroid
} from '../native/alarm-bridge.js';
import { attachSurfaceBridge } from '../native/surface-bridge.js';
import {
  applyIncomingRelease,
  checkAppUpdateAction,
  dismissAppUpdateAction,
  installAppUpdateAction
} from '../native/update-bridge.js';
import {
  refreshAdminLists,
  revokeAgentAction,
  saveAgentAction
} from './admin-actions.js';
import {
  buildInitialState,
  connectCloudSession,
  disconnectCloudSession,
  fetchCloudSnapshot,
  handleHelloAckSession,
  stripSensitiveUrlParams
} from './cloud-session.js';
import {
  configureFeishuAction,
  refreshIntegrationsAction,
  startFeishuOAuthAction,
  syncFeishuNowAction,
  unbindFeishuAction
} from './integration-actions.js';
import {
  dispatchOrQueueAlarmReceipt,
  reapplyOfflineOverlay
} from './offline-flush.js';
import { dropQueuedItemAction } from './offline-queue.js';
import {
  bindRuntimePowerListeners,
  createPersistenceScheduler,
  createSelectorCache,
  selectPublicState
} from './state-cache.js';
import {
  abortCloudSession,
  captureCloudSession,
  isCloudSessionCurrent
} from './session-guard.js';
import {
  refreshMonthRangeAction,
  removeEventAction,
  removeTodoAction,
  saveEventAction,
  saveTodoAction,
  toggleSkipNextAction,
  toggleTodoAction,
  triggerAgentTodoAction
} from './store-actions.js';
import {
  applySyncFrame,
  hasScope
} from './sync-reducer.js';

function detectTimezone() {
  let zone = 'Asia/Shanghai';
  try {
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone || zone;
  } catch {
    zone = 'Asia/Shanghai';
  }
  return zone;
}

function notifySubscribers(ctx, changedKeys) {
  ctx.persistence.schedule(ctx.state);
  const snapshot = selectPublicState(ctx);
  for (const fn of ctx.listeners) {
    fn(snapshot, changedKeys);
  }
}

function attachStoreClient(ctx, options) {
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
      if (ctx.state.mode !== 'cloud') {
        return;
      }
      if (Array.isArray(ctx.syncBuffer)) {
        ctx.syncBuffer.push(frame);
        return;
      }
      ctx.state = reapplyOfflineOverlay(applySyncFrame(ctx.state, frame));
      notifySubscribers(ctx);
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
    onStatusChange: (ev) => {
      if (ctx.state.mode === 'cloud' &&
          ctx.state.connectionStatus !== ev.status) {
        ctx.state = { ...ctx.state, connectionStatus: ev.status };
        notifySubscribers(ctx, new Set(['connectionStatus']));
      }
    }
  });
}

function hasPatchChanges(state, patch) {
  for (const [key, val] of Object.entries(patch)) {
    if (state[key] !== val) {
      return true;
    }
  }
  return false;
}

function updateViewPatch(ctx, patch) {
  const dateFields = patch.focusDate
    ? dateViewPatch(patch.focusDate)
    : {};
  const cleanPatch = { ...patch, ...dateFields };
  delete cleanPatch.focusDate;
  if (!hasPatchChanges(ctx.state, cleanPatch)) {
    return;
  }
  const nextPage = cleanPatch.page || ctx.state.page;
  const isSubPage = ['settings', 'search', 'components'].includes(nextPage);
  const lastMain = isSubPage ? ctx.state.lastMainPage : nextPage;
  ctx.state = { ...ctx.state, ...cleanPatch, lastMainPage: lastMain };
  notifySubscribers(ctx, new Set([...Object.keys(cleanPatch), 'lastMainPage']));
}

const BOUND_ACTIONS = Object.freeze({
  saveEvent: saveEventAction,
  removeEvent: removeEventAction,
  saveTodo: saveTodoAction,
  toggleTodo: toggleTodoAction,
  toggleSkipNext: toggleSkipNextAction,
  removeTodo: removeTodoAction,
  triggerAgentTodo: triggerAgentTodoAction,
  connectCloud: connectCloudSession,
  disconnectCloud: disconnectCloudSession,
  saveAgent: saveAgentAction,
  revokeAgent: revokeAgentAction,
  sendAlarmReceipt: dispatchOrQueueAlarmReceipt,
  dropQueuedItem: dropQueuedItemAction,
  refreshAdminSnapshot: refreshAdminLists,
  refreshIntegrations: refreshIntegrationsAction,
  configureFeishu: configureFeishuAction,
  startFeishuOAuth: startFeishuOAuthAction,
  syncFeishuNow: syncFeishuNowAction,
  unbindFeishu: unbindFeishuAction
});

function bindActions(ctx) {
  const out = {};
  for (const [name, fn] of Object.entries(BOUND_ACTIONS)) {
    out[name] = fn.bind(null, ctx);
  }
  return out;
}

function destroyStoreRuntime(ctx) {
  abortCloudSession(ctx);
  ctx.unbindPower?.();
  ctx.persistence.dispose();
  ctx.alarmBridge?.destroy();
  ctx.surfaceBridge?.destroy();
  ctx.client.disconnect();
  ctx.listeners.clear();
}

function buildNativeBridgeActions(ctx) {
  return {
    refreshNativePermissions: async () => {
      await ctx.surfaceBridge.syncState();
      return ctx.alarmBridge.refreshPermissions();
    },
    openNativePermission: (target) => ctx.alarmBridge.openPermission(target),
    drainNativeRingingEvents: () => ctx.alarmBridge.drainRingingEvents(),
    triggerTestAlarm: (delaySeconds) => ctx.alarmBridge.testRing(delaySeconds),
    toggleFluidPreview: () => ctx.surfaceBridge.togglePreview(),
    requestPinWidget: () => ctx.surfaceBridge.requestPinWidget()
  };
}

function buildStoreApi(ctx) {
  return Object.freeze({
    ...bindActions(ctx),
    ...buildNativeBridgeActions(ctx),
    getState: () => selectPublicState(ctx),
    now: () => ctx.clock().getTime(),
    subscribe: (fn) => {
      ctx.listeners.add(fn);
      return () => ctx.listeners.delete(fn);
    },
    destroy: () => destroyStoreRuntime(ctx),
    setViewState: (patch) => updateViewPatch(ctx, patch),
    setTheme: (theme) => {
      if (ctx.state.theme === theme) {
        return;
      }
      ctx.state = { ...ctx.state, theme };
      notifySubscribers(ctx, new Set(['theme']));
    },
    refreshMonthRange: (year, month, selectedDate) => refreshMonthRangeAction(
      ctx, { year, month, selectedDate }
    ),
    setPowerState: (patch) => {
      if (patch?.hidden) {
        ctx.persistence.flushNow();
      }
      ctx.client.setPowerState(patch);
    },
    flushPersistence: () => ctx.persistence.flushNow(),
    checkAppUpdate: () => checkAppUpdateAction(ctx),
    installAppUpdate: () => installAppUpdateAction(ctx),
    dismissAppUpdate: () => dismissAppUpdateAction(ctx)
  });
}

function handleBootFailure(ctx, err) {
  ctx.lastBootError = err;
  if (ctx.state.mode !== 'cloud' ||
      err?.name === 'AbortError' ||
      err?.code === 'SUSPENDED' ||
      err?.code === 'DISCONNECTED' ||
      err?.code === 'SUPERSEDED') {
    return;
  }
  if (err?.status === 401 || err?.status === 403) {
    ctx.state = { ...ctx.state, connectionStatus: 'revoked' };
    notifySubscribers(ctx);
    return;
  }
  ctx.state = { ...ctx.state, connectionStatus: 'offline' };
  notifySubscribers(ctx);
  if (ctx.state.identity && hasScope(ctx.state.identity, '*')) {
    ctx.client.scheduleRetry();
  }
}

function startInitialCloudBoot(ctx, query) {
  if (query.cloudUrl || query.namespace) {
    stripSensitiveUrlParams(query.page);
  }
  if (query.cloudUrl && query.namespace) {
    ctx.bootPromise = connectCloudSession(ctx, {
      baseUrl: query.cloudUrl,
      namespace: query.namespace
    }).catch((err) => handleBootFailure(ctx, err));
    return;
  }
  if (ctx.state.mode === 'cloud') {
    ctx.bootPromise = connectCloudSession(ctx, {
      baseUrl: ctx.state.baseUrl,
      namespace: ctx.state.namespace,
      source: ctx.state.identity?.source,
      resumeCached: true
    }).catch((err) => handleBootFailure(ctx, err));
  }
}

async function resyncCloudSnapshot(ctx) {
  if (ctx.state.mode !== 'cloud' || !ctx.state.identity) {
    return;
  }
  const session = captureCloudSession(ctx);
  const snap = await fetchCloudSnapshot(ctx, session)
    .catch(() => null);
  if (snap && isCloudSessionCurrent(ctx, session)) {
    ctx.state = reapplyOfflineOverlay({ ...ctx.state, ...snap });
    notifySubscribers(ctx);
  }
}

export function createAppStore(options) {
  const clock = options?.clock || (() => new Date());
  const boot = buildInitialState(options, clock);
  const storage = options?.storage ?? null;
  const ctx = {
    storage,
    clock,
    timezone: options?.defaultTimezone || detectTimezone(),
    isNative: detectNativeAndroid(options),
    listeners: new Set(),
    state: boot.state,
    selectorCache: createSelectorCache(),
    persistence: createPersistenceScheduler(storage, boot.state),
    unbindPower: null,
    client: null,
    alarmBridge: null,
    surfaceBridge: null,
    updatePlugin: options?.nativeAlarmPlugin ||
      globalThis?.Capacitor?.Plugins?.PocketAlarm || null,
    sessionAbort: new AbortController(),
    helloCursor: null,
    syncBuffer: null,
    pendingHelloTask: null,
    lastBootError: null,
    lastBridgeError: null,
    flushingOffline: false,
    activeFlushSession: null,
    flushChain: Promise.resolve(),
    notify: () => notifySubscribers(ctx),
    getPublicState: () => selectPublicState(ctx),
    resyncSnapshot: () => resyncCloudSnapshot(ctx)
  };
  attachStoreClient(ctx, options);
  ctx.unbindPower = bindRuntimePowerListeners(
    (patch) => ctx.client.setPowerState(patch),
    () => ctx.persistence.flushNow()
  );
  const api = buildStoreApi(ctx);
  ctx.alarmBridge = attachNativeAlarmBridge(ctx, api, options);
  ctx.surfaceBridge = attachSurfaceBridge(ctx, options);
  startInitialCloudBoot(ctx, boot.query);
  return api;
}
