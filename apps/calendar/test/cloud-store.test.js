import assert from 'node:assert/strict';
import test from 'node:test';

import { CloudRpcError } from '../src/api/cloud-client.js';
import { createAppStore } from '../src/state/app-store.js';

function createMemoryStorage(initialObj) {
  const map = new Map();
  if (initialObj) {
    map.set('pocket.calendar.link.v1', JSON.stringify({
      mode: 'cloud',
      baseUrl: 'http://127.0.0.1:8787',
      namespace: 'default',
      theme: 'white'
    }));
    map.set(
      'pocket.calendar.ns.v2.http%3A%2F%2F127.0.0.1%3A8787.default',
      JSON.stringify(initialObj)
    );
  }
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, val) => map.set(key, String(val))
  };
}

function makeJsonRes(status, payload) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload
  };
}

function routeMockRpc(method, body, state) {
  if (method === 'sync.bootstrap') {
    return makeJsonRes(200, {
      data: {
        identity: { kind: 'web', label: 'UnitWeb', scopes: ['*'] },
        latest_seq: state.serverSeq,
        events: state.eventsPayload,
        todos: state.todosPayload,
        agents: state.agentsPayload,
        integrations: []
      }
    });
  }
  if (method === 'event.list') {
    return makeJsonRes(200, { data: { events: state.eventsPayload } });
  }
  if (method === 'todo.list') {
    return makeJsonRes(200, { data: { todos: state.todosPayload } });
  }
  if (method === 'agent.list') {
    return makeJsonRes(200, { data: { agents: state.agentsPayload } });
  }
  if (method === 'todo.set' && body.params.todo_id === 'todo_locked') {
    state.todosPayload = [{
      todo_id: 'todo_locked',
      text: 'Server Authoritative',
      assignee: '@me',
      schedule_kind: 'once',
      time_hhmm: '07:00',
      once_date: '2026-11-25',
      locked: true,
      alarm_status: 'QUEUED',
      revision: 5
    }];
    return makeJsonRes(409, {
      error: { code: 'CLOUD_LOCKED', message: 'Todo is locked on device' }
    });
  }
  return makeJsonRes(200, { data: {} });
}

function createMockSocketClass(sockets, getServerSeq) {
  return class MockWebSocket {
    constructor(url) {
      this.url = url;
      this.sent = [];
      this.listeners = { open: [], message: [], close: [], error: [] };
      sockets.push(this);
      queueMicrotask(() => this.emit('open', {}));
    }

    addEventListener(type, fn) {
      this.listeners[type]?.push(fn);
    }

    emit(type, ev) {
      for (const fn of this.listeners[type] || []) {
        fn(ev);
      }
    }

    send(raw) {
      const msg = JSON.parse(raw);
      this.sent.push(msg);
      if (msg.type === 'HELLO') {
        queueMicrotask(() => {
          this.emit('message', {
            data: JSON.stringify({
              type: 'HELLO_ACK',
              latest_seq: getServerSeq(),
              replayed: 0
            })
          });
        });
      }
    }

    close(code, reason) {
      queueMicrotask(() => {
        this.emit('close', { code: code || 1000, reason: reason || '' });
      });
    }
  };
}

function createMockHarness(initialSeq) {
  const sockets = [];
  const rpcCalls = [];
  const state = {
    serverSeq: initialSeq ?? 10,
    agentsPayload: [{
      agent_id: '@bot',
      name: 'Bot',
      endpoint_url: 'https://bot.example.com',
      active: true,
      updated_at: ''
    }],
    eventsPayload: [{
      event_id: 'evt_1',
      event_date: '2026-11-24',
      instance_date: '2026-11-24',
      start_hhmm: '09:00',
      end_hhmm: '10:00',
      title: 'Boot Event',
      location: 'Desk',
      repeat_rule: 'none',
      reminder_policy: 'alarm',
      reminder_offset_minutes: 15,
      alarm_status: 'QUEUED',
      source: 'web',
      revision: 1,
      updated_at: '2026-11-24T00:00:00Z'
    }],
    todosPayload: []
  };
  const socketCtor = createMockSocketClass(sockets, () => state.serverSeq);
  const fetchImpl = async (url, init) => {
    const method = url.split('/v1/rpc/')[1];
    const body = JSON.parse(init.body);
    rpcCalls.push({ method, body });
    return routeMockRpc(method, body, state);
  };
  return { sockets, rpcCalls, state, socketCtor, fetchImpl };
}

function sendSyncPush(ws, spec) {
  const idKey = `${spec.entityType}_id`;
  ws.emit('message', {
    data: JSON.stringify({
      type: 'SYNC_PUSH',
      seq: spec.seq,
      entity_type: spec.entityType,
      entity_id: spec.payload[idKey],
      action: spec.action,
      revision: spec.payload.revision || 1,
      payload: spec.payload
    })
  });
}

test('applies live SYNC_PUSH and survives async socket replace', async () => {
  const harness = createMockHarness(12);
  const store = createAppStore({
    storage: createMemoryStorage(),
    fetchImpl: harness.fetchImpl,
    WebSocketImpl: harness.socketCtor,
    clock: () => new Date(2026, 10, 24, 8, 0, 0),
    reconnectBaseMs: 30
  });
  await store.connectCloud({
    baseUrl: 'http://127.0.0.1:8787/',
    namespace: 'alpha'
  });
  await store.connectCloud({
    baseUrl: 'http://127.0.0.1:8787/',
    namespace: 'alpha'
  });
  await new Promise((resolve) => setTimeout(resolve, 15));
  assert.equal(store.getState().connectionStatus, 'online');
  assert.equal(harness.sockets.length, 2);

  const countBefore = harness.rpcCalls.length;
  const activeWs = harness.sockets.at(-1);
  sendSyncPush(activeWs, {
    seq: 13,
    entityType: 'event',
    action: 'upsert',
    payload: {
      event_id: 'evt_live',
      event_date: '2026-11-24',
      start_hhmm: '09:30',
      end_hhmm: '10:30',
      title: 'Live Overlap',
      repeat_rule: 'weekdays',
      reminder_policy: 'notify',
      source: 'agent',
      revision: 1
    }
  });
  assert.equal(harness.rpcCalls.length, countBefore);
  assert.equal(store.getState().todayEvents.length, 2);

  await store.refreshMonthRange(2026, 11);
  assert.equal(store.getState().selectedDate, '2026-12-01');
  store.destroy();
});

test('refreshes on 409 conflict with server-authoritative todo', async () => {
  const harness = createMockHarness(20);
  const store = createAppStore({
    storage: createMemoryStorage(),
    fetchImpl: harness.fetchImpl,
    WebSocketImpl: harness.socketCtor,
    clock: () => new Date(2026, 10, 24, 8, 0, 0)
  });
  await store.connectCloud({
    baseUrl: 'http://127.0.0.1:8787',
    namespace: 'alpha'
  });
  sendSyncPush(harness.sockets.at(-1), {
    seq: 21,
    entityType: 'todo',
    action: 'upsert',
    payload: {
      todo_id: 'todo_locked',
      text: 'Phone Alarm',
      assignee: '@me',
      schedule_kind: 'once',
      time_hhmm: '07:00',
      once_date: '2026-11-25',
      locked: true,
      alarm_status: 'QUEUED',
      revision: 1
    }
  });

  await assert.rejects(
    () => store.saveTodo({ todo_id: 'todo_locked', text: 'Overwrite' }),
    (err) => err instanceof CloudRpcError && err.code === 'CLOUD_LOCKED'
  );
  assert.equal(store.getState().todos[0].revision, 5);
  store.destroy();
});

test('applies delete push over stale cache', async () => {
  const harness = createMockHarness(3);
  harness.state.eventsPayload = [];
  const storage = createMemoryStorage({
    mode: 'cloud',
    baseUrl: 'http://127.0.0.1:8787',
    token: 'pck_saved',
    identity: { kind: 'web', label: 'Saved', scopes: ['*'], source: 'web' },
    lastSeq: 50,
    masterEvents: [{
      event_id: 'stale_ev',
      event_date: '2026-11-24',
      start_hhmm: '08:00',
      end_hhmm: '09:00',
      title: 'Stale',
      repeat_rule: 'none',
      reminder_policy: 'none',
      revision: 9
    }],
    todos: []
  });
  const store = createAppStore({
    storage,
    fetchImpl: harness.fetchImpl,
    WebSocketImpl: harness.socketCtor,
    clock: () => new Date(2026, 10, 24, 8, 0, 0),
    reconnectBaseMs: 25
  });

  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(store.getState().namespace, 'default');
  assert.equal(store.getState().lastSeq, 3);
  harness.sockets.at(-1).emit('message', {
    data: JSON.stringify({
      type: 'SYNC_PUSH',
      seq: 4,
      entity_type: 'event',
      entity_id: 'stale_ev',
      action: 'delete',
      revision: 10
    })
  });
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(store.getState().masterEvents.length, 0);
  assert.equal(store.getState().lastSeq, 4);
  store.destroy();
});

test('halts reconnect on 4401', async () => {
  const harness = createMockHarness(3);
  const store = createAppStore({
    storage: createMemoryStorage(),
    fetchImpl: harness.fetchImpl,
    WebSocketImpl: harness.socketCtor,
    reconnectBaseMs: 25
  });
  await store.connectCloud({
    baseUrl: 'http://127.0.0.1:8787',
    namespace: 'alpha'
  });
  const countBefore = harness.sockets.length;
  harness.sockets.at(-1).emit('close', { code: 4401, reason: 'Revoked' });
  assert.equal(store.getState().connectionStatus, 'revoked');
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(harness.sockets.length, countBefore);
  store.destroy();
});


test('agent CRUD does not send unpersisted scope flags', async () => {
  const harness = createMockHarness(20);
  const store = createAppStore({
    storage: createMemoryStorage(),
    fetchImpl: harness.fetchImpl,
    WebSocketImpl: harness.socketCtor,
    clock: () => new Date(2026, 10, 24, 8, 0, 0)
  });
  await store.connectCloud({
    baseUrl: 'http://127.0.0.1:8787',
    namespace: 'alpha'
  });

  await store.saveAgent({
    agentId: '@bot',
    name: 'Bot Renamed',
    endpointUrl: 'https://bot.example.com',
    credential: ''
  });
  const agentSet = harness.rpcCalls.find((call) => call.method === 'agent.set');
  assert.equal(agentSet.body.params.can_read, undefined);
  assert.equal(agentSet.body.params.can_write, undefined);
  assert.equal(store.getState().agents[0].agent_id, '@bot');
  store.destroy();
});
