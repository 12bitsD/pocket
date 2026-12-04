import assert from 'node:assert/strict';
import test from 'node:test';

import { normalizeBaseUrl } from '../src/api/cloud-client.js';
import { describeConnection } from '../src/domain/calendar-model.js';
import { createAppStore } from '../src/state/app-store.js';
import { syncBottomNavDom } from '../src/ui/underlay.js';
import { buildTopbarMeta } from '../src/ui/underlay.js';

test('online cloud status uses dot-only label without NAMESPACE noise', () => {
  const conn = describeConnection({
    mode: 'cloud',
    connectionStatus: 'online',
    identity: { kind: 'namespace' }
  });
  assert.equal(conn.dotClass, 'ok');
  assert.equal(conn.label, '');
  const meta = buildTopbarMeta({
    mode: 'cloud',
    connectionStatus: 'online',
    page: 'agenda',
    todayIso: '2026-12-04',
    todos: [],
    offlineQueue: { mutations: [], receipts: [] }
  });
  assert.equal(meta.statusText, '');
  assert.equal(meta.statusDot, 'ok');
});

test('degraded cloud statuses use concise Chinese labels', () => {
  const cases = [
    ['reconnecting', '重连中'],
    ['revoked', '凭证失效'],
    ['suspended', '省电挂起'],
    ['offline', '离线']
  ];
  for (const [status, label] of cases) {
    const meta = buildTopbarMeta({
      mode: 'cloud',
      connectionStatus: status,
      page: 'todo',
      todayIso: '2026-12-04',
      todos: [],
      offlineQueue: { mutations: [], receipts: [] }
    });
    assert.equal(meta.statusText, label);
  }
  const queued = buildTopbarMeta({
    mode: 'cloud',
    connectionStatus: 'offline',
    page: 'todo',
    todayIso: '2026-12-04',
    todos: [],
    offlineQueue: { mutations: [{}, {}], receipts: [{}] }
  });
  assert.equal(queued.statusText, '离线 · 待同步 3');
});

test('public hosts default to https while loopback/lan stays http', () => {
  assert.equal(normalizeBaseUrl('43.143.237.222'), 'https://43.143.237.222');
  assert.equal(normalizeBaseUrl('pocket.example.com'), 'https://pocket.example.com');
  assert.equal(normalizeBaseUrl('127.0.0.1:8787'), 'http://127.0.0.1:8787');
  assert.equal(normalizeBaseUrl('localhost:8787'), 'http://localhost:8787');
  assert.equal(normalizeBaseUrl('192.168.1.10:8787'), 'http://192.168.1.10:8787');
});

test('cloud-configured cold boot does not flash demo seed events', () => {
  const map = new Map([
    [
      'pocket.calendar.link.v1',
      JSON.stringify({
        mode: 'cloud',
        baseUrl: 'https://pocket.example.com',
        namespace: 'default',
        theme: 'white'
      })
    ]
  ]);
  const storage = {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, String(v))
  };
  const store = createAppStore({
    storage,
    clock: () => new Date(2026, 11, 4, 9, 0, 0),
    fetchImpl: () => new Promise(() => {}),
    WebSocketImpl: class { close() {} addEventListener() {} }
  });
  assert.deepEqual(store.getState().masterEvents, []);
  assert.deepEqual(store.getState().todos, []);
  store.destroy();
});

test('bottom nav reuses DOM nodes and toggles aria-current in place', () => {
  const buttons = [];
  const nav = {
    innerHTML: '',
    querySelectorAll: (sel) => (sel === '[data-page]' ? buttons : [])
  };
  for (const id of ['agenda', 'month', 'todo']) {
    buttons.push({
      dataset: { page: id },
      attrs: {},
      setAttribute(k, v) { this.attrs[k] = v; },
      removeAttribute(k) { delete this.attrs[k]; }
    });
  }
  const cache = { navPage: 'agenda' };
  syncBottomNavDom({ querySelector: () => nav }, cache, 'agenda');
  syncBottomNavDom({ querySelector: () => nav }, cache, 'month');
  assert.equal(nav.innerHTML, '', 'does not rebuild innerHTML when primed');
  assert.equal(buttons[1].attrs['aria-current'], 'page');
  assert.equal(buttons[0].attrs['aria-current'], undefined);
});
