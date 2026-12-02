import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildWsUrl,
  CloudRpcError,
  normalizeBaseUrl,
  normalizeNamespace
} from '../src/api/cloud-client.js';
import { createAppStore } from '../src/state/app-store.js';
import {
  createDeviceServerHarness,
  makeMemoryStorage,
  waitForStore
} from './helpers/store-test-kit.js';

const CLOCK = () => new Date(2026, 10, 24, 8, 0, 0);

test('normalizeBaseUrl accepts bare host:port and keeps http(s) URLs', () => {
  assert.equal(normalizeBaseUrl('127.0.0.1:8787'), 'http://127.0.0.1:8787');
  assert.equal(normalizeBaseUrl('pocket.local:9000/'), 'http://pocket.local:9000');
  assert.equal(
    normalizeBaseUrl('https://pocket.example.com/'),
    'https://pocket.example.com'
  );
  assert.equal(normalizeBaseUrl(''), '');
  assert.throws(
    () => normalizeBaseUrl('ftp://x.example.com'),
    (err) => err instanceof CloudRpcError && err.code === 'INVALID_URL'
  );
});

test('normalizeNamespace lowercases and validates the pattern', () => {
  assert.equal(normalizeNamespace('Team-A'), 'team-a');
  assert.equal(normalizeNamespace(' family_1 '), 'family_1');
  assert.equal(normalizeNamespace('a'.repeat(32)), 'a'.repeat(32));
  for (const bad of ['', '-x', '1/2', 'a b', 'a'.repeat(33), 'ns!']) {
    assert.throws(
      () => normalizeNamespace(bad),
      (err) => err.code === 'INVALID_NAMESPACE',
      `expected rejection for ${JSON.stringify(bad)}`
    );
  }
  assert.equal(
    buildWsUrl('http://127.0.0.1:8787', 'team-a'),
    'ws://127.0.0.1:8787/v1/link?namespace=team-a'
  );
});

test('rpc and websocket carry namespace without any bearer token', async () => {
  const srv = createDeviceServerHarness();
  const store = createAppStore({
    fetchImpl: srv.fetchImpl,
    WebSocketImpl: srv.socketCtor,
    clock: CLOCK,
    reconnectBaseMs: 25
  });
  await store.connectCloud({
    baseUrl: '127.0.0.1:8787',
    namespace: 'Team-A'
  });
  assert.equal(store.getState().baseUrl, 'http://127.0.0.1:8787');
  assert.equal(store.getState().namespace, 'team-a');
  assert.ok(srv.rpcLog.length > 0);
  for (const call of srv.rpcLog) {
    assert.equal(call.namespace, 'team-a');
  }
  assert.ok(
    srv.sockets[0].url.endsWith('/v1/link?namespace=team-a'),
    `unexpected ws url: ${srv.sockets[0].url}`
  );
  const hello = srv.wsFrames.find((f) => f.type === 'HELLO');
  assert.ok(hello);
  assert.equal(hello.token, undefined);
  store.disconnectCloud();
  assert.equal(store.getState().namespace, '');
  assert.equal(store.getState().mode, 'demo');
  store.destroy();
});

test('failed switch to B never persists A data into B keys', async () => {
  const srv = createDeviceServerHarness();
  const storage = makeMemoryStorage();
  const fetchImpl = async (url, init) => {
    if (init.headers?.['X-Pocket-Namespace'] === 'bbb') {
      throw new TypeError('Network unreachable');
    }
    return srv.fetchImpl(url, init);
  };
  const store = createAppStore({
    storage,
    fetchImpl,
    WebSocketImpl: srv.socketCtor,
    clock: CLOCK,
    reconnectBaseMs: 25
  });
  await store.connectCloud({
    baseUrl: 'http://127.0.0.1:8787',
    namespace: 'aaa'
  });
  const todoA = await store.saveTodo({ text: 'A only', assignee: 'none' });
  await waitForStore(
    store,
    (st) => st.connectionStatus === 'online' &&
      st.offlineQueue.mutations.length === 0,
    'aaa online with empty queue'
  );
  store.flushPersistence();

  await assert.rejects(
    () => store.connectCloud({
      baseUrl: 'http://127.0.0.1:8787',
      namespace: 'bbb'
    })
  );

  const dump = storage.dump();
  assert.equal(dump['pocket.calendar.ns.v1.bbb'], undefined);
  const link = JSON.parse(dump['pocket.calendar.link.v1']);
  assert.equal(link.namespace, 'aaa');
  assert.ok(dump['pocket.calendar.ns.v1.aaa'].includes('A only'));
  const st = store.getState();
  assert.equal(st.namespace, 'aaa');
  assert.equal(st.baseUrl, 'http://127.0.0.1:8787');
  assert.ok(st.todos.some((t) => t.todo_id === todoA.todo_id));
  store.destroy();
});

test('switching namespace isolates memory, queue, cache and storage',
  async () => {
    const srv = createDeviceServerHarness();
    const storage = makeMemoryStorage();
    const store = createAppStore({
      storage,
      fetchImpl: srv.fetchImpl,
      WebSocketImpl: srv.socketCtor,
      clock: CLOCK,
      reconnectBaseMs: 25
    });
    await store.connectCloud({
      baseUrl: 'http://127.0.0.1:8787',
      namespace: 'aaa'
    });
    const todoA = await store.saveTodo({ text: 'A only', assignee: 'none' });
    await waitForStore(
      store,
      (st) => st.connectionStatus === 'online' &&
        st.offlineQueue.mutations.length === 0,
      'aaa online with empty queue'
    );

    await store.connectCloud({
      baseUrl: 'http://127.0.0.1:8787',
      namespace: 'bbb'
    });
    const stB = store.getState();
    assert.equal(stB.namespace, 'bbb');
    assert.ok(!stB.todos.some((t) => t.todo_id === todoA.todo_id));
    assert.equal(stB.offlineQueue.mutations.length, 0);
    assert.equal(stB.offlineQueue.receipts.length, 0);
    assert.ok(srv.rpcLog.some((r) => r.namespace === 'bbb'));

    const dump = storage.dump();
    const keyA = 'pocket.calendar.ns.v1.aaa';
    const keyB = 'pocket.calendar.ns.v1.bbb';
    assert.ok(dump[keyA].includes('A only'));
    assert.ok(!dump[keyB].includes('A only'));
    const link = JSON.parse(dump['pocket.calendar.link.v1']);
    assert.equal(link.namespace, 'bbb');

    await store.connectCloud({
      baseUrl: 'http://127.0.0.1:8787',
      namespace: 'aaa'
    });
    const stA = store.getState();
    assert.equal(stA.namespace, 'aaa');
    assert.ok(stA.todos.some((t) => t.todo_id === todoA.todo_id));
    store.destroy();
  });
