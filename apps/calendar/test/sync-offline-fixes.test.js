import assert from 'node:assert/strict';
import test from 'node:test';

import { buildWsUrl } from '../src/api/cloud-client.js';
import { createAppStore } from '../src/state/app-store.js';
import { isChromeOnlyUpdate } from '../src/ui/dom-reconcile.js';
import { describeSnapshotFreshness } from '../src/ui/sync-honesty.js';
import { makeJsonResponse } from './helpers/store-test-kit.js';

function makeDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createOnlineHarness(rpcImpl, getServerTodos = () => []) {
  let sock = null;
  class FakeWs {
    constructor(url) {
      this.url = url;
      this.l = {};
      sock = this;
      queueMicrotask(() => this.l.open?.({}));
    }
    addEventListener(t, fn) { this.l[t] = fn; }
    send() {
      queueMicrotask(() => this.l.message?.({
        data: JSON.stringify({ type: 'HELLO_ACK', latest_seq: 1 })
      }));
    }
    close() {
      queueMicrotask(() => this.l.close?.({ code: 1006 }));
    }
  }
  const fetchImpl = async (url, init) => {
    if (url.includes('sync.bootstrap')) {
      return makeJsonResponse(200, {
        data: {
          identity: { scopes: ['*'], source: 'local' },
          latest_seq: 1,
          events: [],
          todos: getServerTodos(),
          agents: []
        }
      });
    }
    return rpcImpl(url, init);
  };
  return {
    fetchImpl,
    FakeWs,
    getSocket: () => sock
  };
}

test('tracks reconnect attempt count and keeps reconnect banner quiet',
  async () => {
    const h = createOnlineHarness(async () => makeJsonResponse(200, {
      data: {}
    }));
    const store = createAppStore({
      isNativeAndroid: true,
      fetchImpl: h.fetchImpl,
      WebSocketImpl: h.FakeWs,
      reconnectBaseMs: 20
    });
    await store.connectCloud({ baseUrl: 'https://a.test', namespace: 'ns' });
    await new Promise((r) => setTimeout(r, 10));
    h.getSocket().l.close?.({ code: 1006 });
    assert.equal(store.getState().connectionStatus, 'reconnecting');
    assert.equal(store.getState().reconnectAttempt, 1);
    assert.equal(describeSnapshotFreshness(store.getState()), '');
    assert.equal(
      describeSnapshotFreshness({
        ...store.getState(),
        connectionStatus: 'offline',
        lastSyncedAt: '',
        masterEvents: [{}]
      }),
      '离线快照'
    );
    store.destroy();
  });

test('cloud todo toggle is optimistic and rolls back on hard error',
  async () => {
    const deferred = makeDeferred();
    let mode = 'hang';
    const h = createOnlineHarness(async (url) => {
      if (url.includes('todo.set')) {
        return makeJsonResponse(200, {
          data: {
            todo_id: 't1', text: '任务', assignee: 'none',
            done: false, enabled: true, revision: 1
          }
        });
      }
      if (mode === 'hang') {
        return deferred.promise;
      }
      return makeJsonResponse(403, {
        error: { code: 'FORBIDDEN', message: 'Denied' }
      });
    });
    const store = createAppStore({
      isNativeAndroid: true,
      fetchImpl: h.fetchImpl,
      WebSocketImpl: h.FakeWs
    });
    await store.connectCloud({ baseUrl: 'https://a.test', namespace: 'ns' });
    await store.saveTodo({ text: '任务', assignee: 'none' });

    const p1 = store.toggleTodo('t1');
    assert.equal(store.getState().todos[0].done, true, 'instant toggle');
    deferred.resolve(makeJsonResponse(200, {
      data: {
        todo_id: 't1', text: '任务',
        done: true, enabled: true, revision: 2
      }
    }));
    await p1;

    mode = 'fail';
    await assert.rejects(() => store.toggleTodo('t1'));
    assert.equal(store.getState().todos[0].done, true, 'rolled back');
    store.destroy();
  });

test('cloud delete removes locally first; scoped delete keeps series',
  async () => {
    const h = createOnlineHarness(async (url, init) => {
      const params = JSON.parse(init.body).params;
      if (url.includes('event.set')) {
        return makeJsonResponse(200, {
          data: {
            ...params,
            event_id: params.event_id || 'ev_1',
            revision: 2
          }
        });
      }
      return makeJsonResponse(200, { data: { deleted: true } });
    });
    const store = createAppStore({
      isNativeAndroid: true,
      fetchImpl: h.fetchImpl,
      WebSocketImpl: h.FakeWs
    });
    await store.connectCloud({ baseUrl: 'https://a.test', namespace: 'ns' });
    const ev = await store.saveEvent({
      title: '每日晨会', event_date: '2026-12-09',
      start_hhmm: '09:00', end_hhmm: '09:30', repeat: '每天'
    });
    await store.removeEvent(ev.event_id, {
      scope: 'single', instance_date: '2026-12-10'
    });
    const kept = store.getState().masterEvents.find(
      (e) => e.event_id === ev.event_id
    );
    assert.ok(kept, 'series remains after single-occurrence delete');
    assert.ok(kept.excluded_dates.includes('2026-12-10'));

    const delPromise = store.removeEvent(ev.event_id);
    assert.equal(store.getState().masterEvents.length, 0, 'optimistic');
    await delPromise;
    store.destroy();
  });

test('offline replay keeps 4xx saves and restores failed deletes', async () => {
  let mode = 'online';
  const serverTodos = () => (mode === 'online' ? [] : [{
    todo_id: 'td_keep', text: '已有待办', assignee: 'none',
    done: false, enabled: true, revision: 2
  }]);
  const h = createOnlineHarness(async (url, init) => {
    if (mode === 'online') {
      const params = JSON.parse(init.body).params;
      return makeJsonResponse(200, {
        data: {
          ...params,
          todo_id: params.todo_id || 'td_keep',
          revision: 1
        }
      });
    }
    if (mode === 'bad-save' && url.includes('todo.set')) {
      return makeJsonResponse(400, {
        error: { code: 'INVALID', message: 'Bad field' }
      });
    }
    return makeJsonResponse(409, {
      error: { code: 'REVISION_CONFLICT', message: 'Conflict' }
    });
  }, serverTodos);
  const store = createAppStore({
    isNativeAndroid: true,
    fetchImpl: h.fetchImpl,
    WebSocketImpl: h.FakeWs
  });
  await store.connectCloud({ baseUrl: 'https://a.test', namespace: 'ns' });
  await store.saveTodo({ text: '已有待办', assignee: 'none', todo_id: 'td_keep' });
  store.setPowerState({ offline: true });
  await store.removeTodo('td_keep');
  await store.saveTodo({ text: '离线新建', assignee: 'none' });
  assert.equal(store.getState().offlineQueue.mutations.length, 2);

  mode = 'bad-save';
  store.setPowerState({ offline: false });
  await new Promise((r) => setTimeout(r, 40));
  const st = store.getState();
  assert.ok(st.offlineQueue.mutations.length >= 1, '4xx save not dropped');
  assert.ok(st.todos.some((t) => t.todo_id === 'td_keep'), 'delete restored');
  store.destroy();
});

test('subpath deployments keep prefix in WS URL and chrome keys skip DOM',
  () => {
    const ws = buildWsUrl('https://example.com/pocket', 'family');
    assert.ok(ws.startsWith('wss://example.com/pocket/v1/link?'));
    assert.equal(
      isChromeOnlyUpdate(new Set(['reconnectAttempt']), 'month'),
      true
    );
    assert.equal(isChromeOnlyUpdate(new Set(['installedApp']), 'agenda'), true);
    assert.equal(
      isChromeOnlyUpdate(new Set(['installedApp']), 'settings'),
      false
    );
  });
