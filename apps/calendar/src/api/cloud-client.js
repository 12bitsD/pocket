import {
  disconnectLinkSocket,
  openLinkSocket,
  scheduleSocketReconnect,
  sendLinkFrame,
  setLinkPowerState
} from './link-socket.js';

const READ_METHODS = Object.freeze([
  'auth.status',
  'sync.bootstrap',
  'agent.list',
  'event.list',
  'todo.list'
]);

const NAMESPACE_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;

export function normalizeNamespace(raw) {
  const ns = String(raw || '').trim().toLowerCase();
  if (!NAMESPACE_RE.test(ns)) {
    throw new CloudRpcError(
      400,
      'INVALID_NAMESPACE',
      'Namespace 需为小写字母/数字开头，可含 _ 和 -，最长 32 位'
    );
  }
  return ns;
}

export class CloudRpcError extends Error {
  constructor(status, code, message) {
    super(message || code || 'Cloud RPC failed');
    this.name = 'CloudRpcError';
    this.status = status;
    this.code = code || 'RPC_ERROR';
  }
}

function makeRpcError(status, code, message) {
  return new CloudRpcError(status, code, message);
}

function isLocalOrLanHost(host) {
  const name = String(host || '').toLowerCase();
  return name === 'localhost' ||
    name.endsWith('.local') ||
    /^127\./.test(name) ||
    /^10\./.test(name) ||
    /^192\.168\./.test(name) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(name);
}

export function normalizeBaseUrl(rawUrl) {
  let trimmed = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) {
    return '';
  }
  if (!/^https?:\/\//i.test(trimmed)) {
    if (!/^[a-z0-9.-]+(:\d+)?$/i.test(trimmed)) {
      throw new CloudRpcError(400, 'INVALID_URL', '云端地址需为 http(s) 链接');
    }
    const host = trimmed.split(':')[0];
    const scheme = isLocalOrLanHost(host) ? 'http' : 'https';
    trimmed = `${scheme}://${trimmed}`;
  }
  return trimmed;
}

const RPC_TIMEOUT_MS = 15000;

export function buildWsUrl(baseUrl, namespace) {
  const clean = normalizeBaseUrl(baseUrl);
  if (!clean) {
    throw new CloudRpcError(400, 'INVALID_URL', 'Cloud URL must be http(s)');
  }
  const url = new URL(`${clean}/v1/link`);
  url.protocol = url.protocol.replace('http', 'ws');
  url.searchParams.set('namespace', namespace || '');
  return url.toString();
}

function createTimeoutSignal(parentSignal, timeoutMs) {
  const controller = new AbortController();
  const onAbort = () => controller.abort(parentSignal?.reason);
  if (parentSignal?.aborted) {
    controller.abort(parentSignal.reason);
  } else {
    parentSignal?.addEventListener?.('abort', onAbort, { once: true });
  }
  const timer = setTimeout(() => {
    const err = new Error('Request timed out');
    err.name = 'TimeoutError';
    controller.abort(err);
  }, timeoutMs);
  timer?.unref?.();
  return {
    signal: controller.signal,
    dispose: () => {
      clearTimeout(timer);
      parentSignal?.removeEventListener?.('abort', onAbort);
    }
  };
}

function makeRequestId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `req_${crypto.randomUUID()}`;
  }
  return `req_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

async function parseJsonSafe(response) {
  let parsed = null;
  try {
    parsed = await response.json();
  } catch {
    parsed = null;
  }
  return parsed;
}

function buildRpcInit(method, params, session, callOpts) {
  const headers = { 'Content-Type': 'application/json' };
  const namespace = callOpts?.namespace ?? session.namespace;
  if (namespace) {
    headers['X-Pocket-Namespace'] = namespace;
  }
  const body = {
    params: params || {},
    source: callOpts?.source || session.source || 'web'
  };
  if (!READ_METHODS.includes(method)) {
    body.request_id = callOpts?.requestId || makeRequestId();
  }
  return { method: 'POST', headers, body: JSON.stringify(body) };
}

function toRequestError(err) {
  if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
    const reason = err?.message === 'Request timed out'
      ? '请求超时，请检查网络后重试'
      : err.message;
    return new CloudRpcError(408, 'REQUEST_TIMEOUT', reason);
  }
  return err;
}

async function executeRpc(ctx, method, params, callOpts) {
  const session = ctx.getSession();
  const baseUrl = normalizeBaseUrl(callOpts?.baseUrl ?? session.baseUrl);
  const init = buildRpcInit(method, params, session, callOpts);
  const parent = callOpts?.signal ?? session.signal;
  const timed = createTimeoutSignal(parent, RPC_TIMEOUT_MS);
  init.signal = timed.signal;
  try {
    const res = await ctx.fetchImpl(`${baseUrl}/v1/rpc/${method}`, init);
    const payload = await parseJsonSafe(res);
    if (!res.ok) {
      const code = payload?.error?.code || 'HTTP_ERROR';
      const message = payload?.error?.message || `HTTP ${res.status}`;
      throw new CloudRpcError(res.status, code, message);
    }
    return payload?.data;
  } catch (err) {
    if (parent?.aborted) {
      throw err;
    }
    throw toRequestError(err);
  } finally {
    timed.dispose();
  }
}

async function executeGetLatestApp(ctx) {
  const session = ctx.getSession();
  const baseUrl = normalizeBaseUrl(session.baseUrl);
  const headers = {};
  if (session.namespace) {
    headers['X-Pocket-Namespace'] = session.namespace;
  }
  const res = await ctx.fetchImpl(`${baseUrl}/v1/app/latest`, {
    method: 'GET',
    headers,
    signal: session.signal
  });
  const payload = await parseJsonSafe(res);
  if (!res.ok) {
    const code = payload?.error?.code || 'HTTP_ERROR';
    const message = payload?.error?.message || `HTTP ${res.status}`;
    throw new CloudRpcError(res.status, code, message);
  }
  return payload?.data || null;
}

export function createCloudClient(options) {
  const ctx = {
    fetchImpl: options?.fetchImpl || globalThis.fetch?.bind(globalThis),
    WebSocketImpl: options?.WebSocketImpl ?? globalThis.WebSocket ?? null,
    getSession: options?.getSession || (() => ({})),
    onSyncFrame: options?.onSyncFrame || null,
    onAppUpdate: options?.onAppUpdate || null,
    onHelloAck: options?.onHelloAck || null,
    onStatusChange: options?.onStatusChange || null,
    baseDelayMs: options?.reconnectBaseMs ?? 500,
    ws: null,
    ready: false,
    stopped: false,
    revoked: false,
    suspended: false,
    wantSuspend: false,
    netOffline: false,
    attempt: 0,
    timer: null,
    lastError: null,
    pendingAcks: []
  };
  return Object.freeze({
    callRpc: (method, params, opts) => executeRpc(ctx, method, params, opts),
    fetchLatestApp: () => executeGetLatestApp(ctx),
    connectWs: () => openLinkSocket(ctx, makeRpcError, buildWsUrl),
    disconnect: () => disconnectLinkSocket(ctx, makeRpcError),
    scheduleRetry: () => {
      ctx.stopped = false;
      scheduleSocketReconnect(ctx, makeRpcError, buildWsUrl);
    },
    setPowerState: (patch) => setLinkPowerState(
      ctx, patch, makeRpcError, buildWsUrl
    ),
    sendWsFrame: (frame) => sendLinkFrame(ctx, frame, makeRpcError, buildWsUrl),
    isConnected: () => Boolean(ctx.ws && ctx.ready),
    isSuspended: () => Boolean(ctx.suspended)
  });
}
