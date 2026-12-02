import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildWsUrl,
  CloudRpcError,
  normalizeBaseUrl,
  normalizeNamespace
} from '../src/api/cloud-client.js';
import { createAppStore } from '../src/state/app-store.js';
import { stripSensitiveUrlParams } from '../src/state/cloud-session.js';
import { loadNamespaceState } from '../src/state/sync-reducer.js';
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
  assert.equal(
    dump[dataKey('http://127.0.0.1:8787', 'bbb')],
    undefined
  );
  const link = JSON.parse(dump['pocket.calendar.link.v1']);
  assert.equal(link.namespace, 'aaa');
  assert.ok(
    dump[dataKey('http://127.0.0.1:8787', 'aaa')].includes('A only')
  );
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
    const keyA = dataKey('http://127.0.0.1:8787', 'aaa');
    const keyB = dataKey('http://127.0.0.1:8787', 'bbb');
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


test('stale cloud write response is not committed after session switch',
  async () => {
    const srvA = createDeviceServerHarness();
    const srvB = createDeviceServerHarness();
    let releaseA;
    const gate = new Promise((resolve) => {
      releaseA = resolve;
    });
    const fetchA = async (url, init) => {
      const method = String(url).split('/v1/rpc/')[1];
      if (method === 'todo.set') {
        await gate;
        return makeJsonResponse(200, {
          data: {
            ...JSON.parse(init.body).params,
            todo_id: 'todo_a',
            revision: 1
          }
        });
      }
      return srvA.fetchImpl(url, init);
    };
    const fetchImpl = (url, init) => (
      String(url).startsWith('https://a.example')
        ? fetchA(url, init)
        : srvB.fetchImpl(url, init)
    );
    const WebSocketImpl = class {
      constructor(url) {
        const srv = String(url).startsWith('wss://a.example') ? srvA : srvB;
        return new srv.socketCtor(url);
      }
    };
    const store = createAppStore({
      fetchImpl,
      WebSocketImpl,
      reconnectBaseMs: 20
    });

    await store.connectCloud({
      baseUrl: 'https://a.example',
      namespace: 'aaa'
    });
    const pendingSave = store.saveTodo({ text: 'A only', assignee: 'none' });
    await new Promise((resolve) => setImmediate(resolve));
    await store.connectCloud({
      baseUrl: 'https://b.example',
      namespace: 'bbb'
    });
    releaseA();
    await pendingSave;

    assert.equal(store.getState().namespace, 'bbb');
    assert.ok(!store.getState().todos.some((todo) => todo.text === 'A only'));
    store.destroy();
  });

test('pending flush from A does not block or contaminate B writes',
  async () => {
    const srvA = createDeviceServerHarness();
    const srvB = createDeviceServerHarness();
    let releaseA;
    let markFlushStarted;
    const gate = new Promise((resolve) => {
      releaseA = resolve;
    });
    const flushStarted = new Promise((resolve) => {
      markFlushStarted = resolve;
    });
    const fetchA = async (url, init) => {
      const method = String(url).split('/v1/rpc/')[1];
      if (method === 'todo.set') {
        markFlushStarted();
        await gate;
        return makeJsonResponse(200, {
          data: {
            ...JSON.parse(init.body).params,
            todo_id: 'todo_a',
            revision: 1
          }
        });
      }
      return srvA.fetchImpl(url, init);
    };
    const fetchImpl = (url, init) => (
      String(url).startsWith('https://a.example')
        ? fetchA(url, init)
        : srvB.fetchImpl(url, init)
    );
    const WebSocketImpl = class {
      constructor(url) {
        const srv = String(url).startsWith('wss://a.example') ? srvA : srvB;
        return new srv.socketCtor(url);
      }
    };
    const plugin = {
      syncAlarms: async () => ({ results: [] }),
      drainRingingEvents: async () => ({ events: [] }),
      checkPermissions: async () => ({})
    };
    const store = createAppStore({
      fetchImpl,
      WebSocketImpl,
      nativeAlarmPlugin: plugin,
      reconnectBaseMs: 10
    });

    await store.connectCloud({
      baseUrl: 'https://a.example',
      namespace: 'aaa'
    });
    store.setPowerState({ offline: true });
    await store.saveTodo({ text: 'A queued', assignee: 'none' });
    assert.equal(store.getState().offlineQueue.mutations.length, 1);
    store.setPowerState({ offline: false });
    await flushStarted;

    await store.connectCloud({
      baseUrl: 'https://b.example',
      namespace: 'bbb'
    });
    await store.saveTodo({ text: 'B live', assignee: 'none' });
    assert.equal(store.getState().offlineQueue.mutations.length, 0);
    assert.ok(store.getState().todos.some((todo) => todo.text === 'B live'));

    releaseA();
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.ok(!store.getState().todos.some((todo) => todo.text === 'A queued'));
    assert.equal(store.getState().offlineQueue.mutations.length, 0);
    store.destroy();
  });

test('namespace cache is scoped by normalized base URL', async () => {
  const srvA = createDeviceServerHarness();
  const srvB = createDeviceServerHarness();
  const storage = makeMemoryStorage();
  const fetchImpl = (url, init) => (
    String(url).startsWith('https://a.example')
      ? srvA.fetchImpl(url, init)
      : srvB.fetchImpl(url, init)
  );
  const WebSocketImpl = class {
    constructor(url) {
      const srv = String(url).startsWith('wss://a.example') ? srvA : srvB;
      return new srv.socketCtor(url);
    }
  };
  const store = createAppStore({
    storage,
    fetchImpl,
    WebSocketImpl,
    reconnectBaseMs: 20
  });

  await store.connectCloud({
    baseUrl: 'https://a.example',
    namespace: 'same'
  });
  await store.saveTodo({ text: 'A only', assignee: 'none' });
  await waitForStore(
    store,
    (st) => st.offlineQueue.mutations.length === 0,
    'A queue flushed'
  );
  srvA.sockets.at(-1).send(JSON.stringify({
    type: 'LOCK_OVERRIDE',
    todo: {
      todo_id: 'todo_locked_a',
      text: 'A locked',
      assignee: '@me',
      schedule_kind: 'once',
      time_hhmm: '09:00',
      once_date: '2026-11-24',
      enabled: true,
      revision: 1
    }
  }));
  await waitForStore(
    store,
    (st) => st.lastSeq > 1,
    'A sync push applied'
  );
  store.flushPersistence();
  const seqA = store.getState().lastSeq;
  assert.ok(seqA > 1);

  await store.connectCloud({
    baseUrl: 'https://b.example',
    namespace: 'same'
  });
  assert.ok(store.getState().lastSeq < seqA);
  assert.ok(!store.getState().todos.some((todo) => todo.text === 'A only'));
  const dump = storage.dump();
  assert.ok(dump[dataKey('https://a.example', 'same')]);
  assert.ok(dump[dataKey('https://b.example', 'same')]);
  store.destroy();
});

test('legacy namespace cache migrates only for the linked endpoint pair',
  () => {
    const storage = makeMemoryStorage();
    storage.setItem('pocket.calendar.link.v1', JSON.stringify({
      mode: 'cloud',
      baseUrl: 'https://a.example',
      namespace: 'bbb',
      theme: 'white'
    }));
    storage.setItem('pocket.calendar.ns.v1.bbb', JSON.stringify({
      lastSeq: 9,
      offlineQueue: { mutations: [], receipts: [] }
    }));

    assert.equal(
      loadNamespaceState(storage, 'https://a.example', 'aaa'),
      null
    );
    const migrated = loadNamespaceState(
      storage,
      'https://a.example',
      'bbb'
    );
    assert.equal(migrated.lastSeq, 9);
    assert.equal(storage.dump()['pocket.calendar.ns.v1.bbb'], undefined);
    assert.ok(storage.dump()[dataKey('https://a.example', 'bbb')]);
  });


test('namespace or cloud URL params are stripped independently', () => {
  const originalWindow = globalThis.window;
  const calls = [];
  globalThis.window = {
    location: { search: '?namespace=secret-ns' },
    history: {
      replaceState: (...args) => calls.push(args)
    }
  };
  try {
    stripSensitiveUrlParams('agenda');
  } finally {
    if (originalWindow === undefined) {
      delete globalThis.window;
    } else {
      globalThis.window = originalWindow;
    }
  }
  assert.deepEqual(calls, [[{ page: 'agenda' }, '', '?page=agenda']]);
});
