import {
  normalizeBaseUrl,
  normalizeNamespace
} from '../api/cloud-client.js';
import {
  dateViewPatch,
  localDateIso
} from '../domain/date-time.js';
import { loadColdBootstrap } from './bootstrap-rpc.js';
import { createDemoSeed } from './demo-seed.js';
import {
  flushOfflineQueue,
  reapplyOfflineOverlay
} from './offline-flush.js';
import { captureSessionGuard, isSessionGuardCurrent } from './session-guard.js';
import {
  EMPTY_OFFLINE_QUEUE,
  normalizeOfflineQueue
} from './offline-queue.js';
import {
  applySyncBatch,
  hasScope,
  loadNamespaceState,
  loadPersistedBundle,
  parseUrlBootstrap
} from './sync-reducer.js';

export { fetchCloudSnapshot } from './bootstrap-rpc.js';

export function stripSensitiveUrlParams(page) {
  if (typeof window === 'undefined' || !window.history?.replaceState) {
    return;
  }
  window.history.replaceState({ page }, '', `?page=${page}`);
}

async function openAndSyncLink(ctx, epoch, cursor) {
  if (!hasScope(ctx.state.identity, '*')) {
    ctx.state = { ...ctx.state, connectionStatus: 'online' };
    ctx.notify();
    return;
  }
  const guard = captureSessionGuard(ctx);
  ctx.helloCursor = cursor;
  let ack = null;
  try {
    ack = await ctx.client.connectWs();
  } catch (err) {
    if (err?.code !== 'SUSPENDED') {
      throw err;
    }
    return;
  }
  if (!isSessionGuardCurrent(ctx, guard)) {
    return;
  }
  if (ctx.pendingHelloTask) {
    await ctx.pendingHelloTask;
  } else if (ack) {
    ctx.state = { ...ctx.state, lastSeq: ack.latest_seq };
    ctx.notify();
  }
}

function canResumeWarmSession(ctx, opts, same) {
  return Boolean(
    opts?.resumeCached &&
    same &&
    ctx.state.identity &&
    hasScope(ctx.state.identity, '*') &&
    ctx.state.lastSeq > 0
  );
}

function applyColdSessionState(ctx, { auth, boot, same, cachedTarget }) {
  const prevSeq = same
    ? ctx.state.lastSeq
    : Number(cachedTarget?.lastSeq || 0);
  const initSeq = boot.hasLatestSeq
    ? Math.max(prevSeq, boot.latestSeq)
    : prevSeq;
  const baseState = {
    ...ctx.state,
    mode: 'cloud',
    connectionStatus: 'connecting',
    baseUrl: auth.baseUrl,
    namespace: auth.namespace,
    identity: boot.identity,
    lastSeq: initSeq,
    offlineQueue: same
      ? ctx.state.offlineQueue
      : normalizeOfflineQueue(cachedTarget?.offlineQueue),
    ...boot.snapshot
  };
  ctx.state = reapplyOfflineOverlay(baseState);
  return initSeq;
}

function isSameCloudSession(state, baseUrl, namespace) {
  return state.baseUrl === baseUrl && state.namespace === namespace;
}

export async function connectCloudSession(ctx, opts) {
  const baseUrl = normalizeBaseUrl(opts?.baseUrl);
  const namespace = normalizeNamespace(opts?.namespace);
  ctx.sessionEpoch += 1;
  const epoch = ctx.sessionEpoch;
  ctx.client.disconnect();
  const same = isSameCloudSession(ctx.state, baseUrl, namespace);
  if (canResumeWarmSession(ctx, opts, same)) {
    ctx.state = { ...ctx.state, mode: 'cloud', connectionStatus: 'connecting' };
    ctx.notify();
    await openAndSyncLink(ctx, epoch, ctx.state.lastSeq);
    return ctx.getPublicState();
  }
  const cachedTarget = same
    ? null
    : loadNamespaceState(ctx.storage, baseUrl, namespace);
  // Cold bootstrap must not touch ctx.state: until the target snapshot is
  // applied, state (and any persistence it triggers) still belongs to the
  // previous namespace. The namespace rides on callOpts instead.
  let boot = null;
  try {
    boot = await loadColdBootstrap(ctx, baseUrl, namespace, opts);
  } catch (err) {
    if (ctx.sessionEpoch === epoch && ctx.state.mode === 'cloud' &&
        ctx.state.baseUrl === baseUrl && ctx.state.namespace === namespace &&
        ctx.state.identity) {
      ctx.client.scheduleRetry();
    }
    throw err;
  }
  if (ctx.sessionEpoch !== epoch) {
    return ctx.getPublicState();
  }
  const cursor = applyColdSessionState(ctx, {
    auth: { baseUrl, namespace },
    boot,
    same,
    cachedTarget
  });
  ctx.notify();
  await openAndSyncLink(ctx, epoch, cursor);
  return ctx.getPublicState();
}

function trackPendingHelloTask(ctx, promise) {
  const task = promise.finally(() => {
    if (ctx.pendingHelloTask === task) {
      ctx.pendingHelloTask = null;
    }
  });
  ctx.pendingHelloTask = task;
  return task;
}

export function handleHelloAckSession(ctx, ack) {
  if (ctx.state.mode !== 'cloud' || !ctx.state.identity) {
    return Promise.resolve();
  }
  ctx.helloCursor = null;
  const baseState = {
    ...ctx.state,
    lastSeq: ack.latest_seq,
    connectionStatus: 'online'
  };
  ctx.state = reapplyOfflineOverlay(
    applySyncBatch(baseState, ack.catchupFrames || [])
  );
  ctx.notify();
  return trackPendingHelloTask(ctx, flushOfflineQueue(ctx));
}

export function disconnectCloudSession(ctx) {
  ctx.sessionEpoch += 1;
  ctx.syncBuffer = null;
  ctx.pendingHelloTask = null;
  ctx.client.disconnect();
  const demo = createDemoSeed(localDateIso(0, ctx.clock()));
  ctx.state = {
    ...ctx.state,
    mode: 'demo',
    connectionStatus: 'demo',
    baseUrl: '',
    namespace: '',
    identity: null,
    lastSeq: 0,
    integrations: [],
    appUpdate: null,
    appUpdateDismissed: false,
    offlineQueue: EMPTY_OFFLINE_QUEUE,
    ...demo
  };
  ctx.notify();
}

function selectCachedConnection(bundle) {
  const link = bundle?.link;
  const data = bundle?.data;
  if (link?.mode === 'cloud' && link.baseUrl && link.namespace) {
    return {
      mode: 'cloud',
      connectionStatus: 'offline',
      baseUrl: link.baseUrl,
      namespace: link.namespace,
      identity: data?.identity || null,
      lastSeq: Number(data?.lastSeq || 0)
    };
  }
  return {
    mode: 'demo',
    connectionStatus: 'demo',
    baseUrl: '',
    namespace: '',
    identity: null,
    lastSeq: 0
  };
}

export function buildInitialState(options, clock) {
  const todayIso = localDateIso(0, clock());
  const bundle = loadPersistedBundle(options?.storage);
  const query = parseUrlBootstrap(options?.initialQuery);
  const demo = createDemoSeed(todayIso);
  const conn = selectCachedConnection(bundle);
  const cached = bundle?.data;
  return {
    query,
    state: {
      ...conn,
      theme: query.theme || bundle?.link?.theme || 'white',
      motionOff: query.motionOff,
      page: query.page,
      lastMainPage: query.page === 'settings' ? 'agenda' : query.page,
      ...dateViewPatch(todayIso),
      masterEvents: cached?.masterEvents || demo.masterEvents,
      todos: cached?.todos || demo.todos,
      agents: cached?.agents || demo.agents,
      integrations: [],
      offlineQueue: normalizeOfflineQueue(cached?.offlineQueue),
      nativePermissions: null
    }
  };
}
