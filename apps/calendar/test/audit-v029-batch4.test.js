import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { renderTodoView } from '../src/ui/todo-view.js';
import { buildPendingQueueDialogHtml } from '../src/ui/sync-honesty.js';
import {
  buildDiagnosticsText,
  buildPermissionsCardHtml
} from '../src/ui/settings-device.js';
import { dropQueuedItemAction } from '../src/state/offline-queue.js';

const TODAY = '2026-12-07';

function readProject(rel) {
  return readFileSync(new URL(rel, import.meta.url), 'utf8');
}

function readKt(name) {
  return readProject(
    `../android/app/src/main/java/com/pocket/calendar/${name}`
  );
}

function makeState(overrides = {}) {
  return {
    mode: 'demo',
    page: 'todo',
    todayIso: TODAY,
    masterEvents: [],
    todos: [],
    agents: [],
    ...overrides
  };
}

test('todo rows label non-today once alarms with date prefix', () => {
  const st = makeState({
    todos: [
      {
        todo_id: 't1',
        text: '明天早起',
        assignee: '@me',
        schedule_kind: 'once',
        once_date: '2026-12-08',
        time_hhmm: '07:30',
        enabled: true,
        done: false
      },
      {
        todo_id: 't2',
        text: '下周复诊',
        assignee: '@me',
        schedule_kind: 'once',
        once_date: '2026-12-14',
        time_hhmm: '10:30',
        enabled: true,
        done: false
      }
    ]
  });
  const html = renderTodoView(st, null, {}, {});
  assert.ok(html.includes('明天 07:30'));
  assert.ok(html.includes('12月14日 10:30'));
});

test('recurring todo toggle uses switch semantics and svg clear icon', () => {
  const st = makeState({
    todos: [{
      todo_id: 'w1',
      text: '晨间唤醒',
      assignee: '@me',
      schedule_kind: 'daily',
      time_hhmm: '07:30',
      tags: ['生活'],
      enabled: true,
      done: false
    }]
  });
  const html = renderTodoView(st, null, { todoTagFilter: '生活' }, {});
  assert.match(html, /role="switch"[^>]*aria-checked="true"/);
  assert.equal(html.includes(' ✕'), false);
  assert.match(html, /aria-label="清除筛选"[^>]*>[\s\S]*?<svg/);
});

test('pending queue dialog renders per-item drop action', () => {
  const st = makeState({
    offlineQueue: {
      mutations: [{
        method: 'event.set',
        entityType: 'event',
        entityId: 'ev_1',
        createdOffline: true,
        snapshot: { title: '离线新建' }
      }],
      receipts: []
    }
  });
  const html = buildPendingQueueDialogHtml(st);
  assert.match(html, /data-drop-queued="event:ev_1"/);
});

test('dropQueuedItemAction removes target mutation and its receipts', () => {
  let notified = 0;
  const ctx = {
    state: {
      offlineQueue: {
        mutations: [
          { entityType: 'event', entityId: 'ev_1', method: 'event.set' },
          { entityType: 'todo', entityId: 'td_1', method: 'todo.set' }
        ],
        receipts: [{ entityType: 'event', entityId: 'ev_1' }]
      }
    },
    notify: () => { notified += 1; }
  };
  dropQueuedItemAction(ctx, 'event', 'ev_1');
  assert.equal(ctx.state.offlineQueue.mutations.length, 1);
  assert.equal(ctx.state.offlineQueue.mutations[0].entityId, 'td_1');
  assert.equal(ctx.state.offlineQueue.receipts.length, 0);
  assert.equal(notified, 1);
});

test('diagnostics copy redacts namespace credentials', () => {
  const text = buildDiagnosticsText(makeState({
    mode: 'cloud',
    connectionStatus: 'online',
    namespace: 'family-secret'
  }), '0.2.9');
  assert.equal(text.includes('family-secret'), false);
  assert.ok(text.includes('fa***'));
});

test('detail location links use explicit external url hook', () => {
  const src = readProject('../src/ui/item-detail-view.js');
  assert.match(src, /data-external-url=/);
  const bindings = readProject('../src/ui/app-event-bindings.js') +
    readProject('../src/ui/dom-handlers.js') +
    readProject('../src/ui/settings-actions.js');
  assert.match(bindings, /data-external-url|\.detail-link/);
  assert.match(bindings, /openExternalUrl/);
});

test('permission card offers delayed lockscreen ring test', () => {
  const html = buildPermissionsCardHtml(
    { exactAlarm: true, notifications: true },
    new Set(['perms'])
  );
  assert.match(html, /data-perm-test-lockscreen/);
  assert.ok(html.includes('锁屏测试'));
  const plugin = readKt('PocketAlarmPlugin.kt');
  const fn = /fun testRing[\s\S]*?\n    }/.exec(plugin)?.[0] || '';
  assert.match(fn, /delaySeconds/);
  assert.match(fn, /ExactAlarmScheduler\.scheduleAlarm/);
});
