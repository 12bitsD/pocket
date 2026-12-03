import assert from 'node:assert/strict';
import test from 'node:test';

import { createAppStore } from '../src/state/app-store.js';
import { runSafely } from '../src/ui/mobile-ux.js';
import {
  createDeviceServerHarness,
  makeJsonResponse,
  makeMemoryStorage,
  waitForStore
} from './helpers/store-test-kit.js';

const CLOCK = () => new Date(2026, 10, 24, 8, 0, 0);
const dataKey = (baseUrl, namespace) =>
  `pocket.calendar.ns.v2.${encodeURIComponent(baseUrl)}.` +
  `${encodeURIComponent(namespace)}`;

function abortError() {
  return new DOMException('The operation was aborted.', 'AbortError');
}

function createDeferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function waitForAbort(signal, gate) {
  if (signal?.aborted) {
    return Promise.reject(abortError());
  }
  return Promise.race([
    gate,
    new Promise((_, reject) => {
      signal?.addEventListener('abort', () => reject(abortError()), {
        once: true
      });
    })
  ]);
}

function createAbortAwareFetch(srv, firstCallGate, signals) {
  let callCount = 0;
  return async (url, init) => {
    callCount += 1;
    signals.push(init?.signal ?? null);
    if (callCount === 1) {
      await waitForAbort(init?.signal, firstCallGate.promise);
    }
    return srv.fetchImpl(url, init);
  };
}

function createRoutedSocket(srvA, srvB) {
  return class RoutedWebSocket {
    constructor(url) {
      const srv = String(url).startsWith('wss://a.example') ? srvA : srvB;
      return new srv.socketCtor(url);
    }
  };
}

test('switching session aborts in-flight bootstrap fetch with AbortSignal',
  async () => {
    const srv = createDeviceServerHarness();
    const gate = createDeferred();
    const signals = [];
    const store = createAppStore({
      fetchImpl: createAbortAwareFetch(srv, gate, signals),
      WebSocketImpl: srv.socketCtor,
      reconnectBaseMs: 25
    });

    const firstBoot = store.connectCloud({
      baseUrl: 'https://a.example',
      namespace: 'aaa'
    });
    const firstRejection = assert.rejects(
      firstBoot,
      (err) => err?.name === 'AbortError'
    );
    await new Promise((resolve) => setImmediate(resolve));

    await store.connectCloud({
      baseUrl: 'https://a.example',
      namespace: 'bbb'
    });
    gate.resolve();
    await firstRejection;

    assert.ok(signals[0], 'first RPC must receive an AbortSignal');
    assert.equal(signals[0].aborted, true);
    await waitForStore(
      store,
      (st) => st.connectionStatus === 'online',
      'bbb comes online without stale AbortError marking it offline'
    );
    assert.equal(store.getState().namespace, 'bbb');
    store.destroy();
  });

test('disconnect aborts session signal and runSafely ignores AbortError',
  async () => {
    const srv = createDeviceServerHarness();
    const gate = createDeferred();
    const signals = [];
    const store = createAppStore({
      fetchImpl: createAbortAwareFetch(srv, gate, signals),
      WebSocketImpl: srv.socketCtor,
      reconnectBaseMs: 25
    });
    const toasts = [];
    const toastEl = {
      classList: { add() {}, remove() {} },
      set textContent(msg) { toasts.push(msg); }
    };
    const ui = {
      doc: {
        querySelector: (sel) => (sel === '#toast' ? toastEl : null)
      },
      toastTimer: null
    };

    const pendingBoot = store.connectCloud({
      baseUrl: 'https://a.example',
      namespace: 'aaa'
    });
    const safe = runSafely(ui, pendingBoot, 'connected');
    await new Promise((resolve) => setImmediate(resolve));
    store.disconnectCloud();
    gate.resolve();
    const result = await safe;

    assert.equal(result, null);
    assert.equal(signals[0]?.aborted, true);
    assert.deepEqual(toasts, []);
    assert.equal(store.getState().mode, 'demo');
    clearTimeout(ui.toastTimer);
    store.destroy();
  });

function createColdBootRaceFetch(srvA, srvB, gates) {
  return async (url, init) => {
    const isA = String(url).startsWith('https://a.example');
    const srv = isA ? srvA : srvB;
    const method = String(url).split('/v1/rpc/')[1];
    if (!isA && method === 'sync.bootstrap') {
      await gates.boot.promise;
    }
    if (isA && method === 'todo.set') {
      gates.writeStarted.resolve();
      await gates.write.promise;
      return makeJsonResponse(200, {
        data: {
          ...JSON.parse(init.body).params,
          todo_id: 'todo_a_race',
          revision: 1
        }
      });
    }
    return srv.fetchImpl(url, init);
  };
}

test('write during next cold bootstrap is not committed to target session',
  async () => {
    const srvA = createDeviceServerHarness();
    const srvB = createDeviceServerHarness();
    const gates = {
      boot: createDeferred(),
      write: createDeferred(),
      writeStarted: createDeferred()
    };
    const storage = makeMemoryStorage();
    const store = createAppStore({
      storage,
      clock: CLOCK,
      reconnectBaseMs: 20,
      WebSocketImpl: createRoutedSocket(srvA, srvB),
      fetchImpl: createColdBootRaceFetch(srvA, srvB, gates)
    });

    await store.connectCloud({ baseUrl: 'https://a.example', namespace: 'aaa' });
    const switchToB = store.connectCloud({
      baseUrl: 'https://b.example',
      namespace: 'bbb'
    });
    await new Promise((resolve) => setImmediate(resolve));
    const pendingWrite = store.saveTodo({
      text: 'A during B boot',
      assignee: 'none'
    });
    await gates.writeStarted.promise;

    gates.boot.resolve();
    await switchToB;
    gates.write.resolve();
    await pendingWrite;
    store.flushPersistence();

    const todos = store.getState().todos;
    assert.equal(store.getState().namespace, 'bbb');
    assert.ok(!todos.some((t) => t.text === 'A during B boot'));
    const cachedB = storage.dump()[dataKey('https://b.example', 'bbb')] || '';
    assert.ok(!cachedB.includes('A during B boot'));
    store.destroy();
  });

test('store actions resolve stale instead of rejecting AbortError on switch',
  async () => {
    const srv = createDeviceServerHarness();
    const actionGate = createDeferred();
    const actionStarted = createDeferred();
    let holdAction = false;
    const store = createAppStore({
      clock: CLOCK,
      reconnectBaseMs: 20,
      WebSocketImpl: srv.socketCtor,
      fetchImpl: async (url, init) => {
        const method = String(url).split('/v1/rpc/')[1];
        if (holdAction && method === 'event.list') {
          actionStarted.resolve();
          await waitForAbort(init?.signal, actionGate.promise);
        }
        return srv.fetchImpl(url, init);
      }
    });
    await store.connectCloud({ baseUrl: 'https://a.example', namespace: 'aaa' });
    holdAction = true;

    const pendingRead = store.refreshMonthRange(2026, 11, '2026-12-01');
    await actionStarted.promise;
    await store.connectCloud({ baseUrl: 'https://a.example', namespace: 'bbb' });
    actionGate.resolve();

    await assert.doesNotReject(pendingRead);
    assert.equal(store.getState().namespace, 'bbb');
    store.destroy();
  });
