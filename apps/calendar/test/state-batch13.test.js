import assert from 'node:assert/strict';
import test from 'node:test';

import { createAppStore } from '../src/state/app-store.js';
import {
  describeQueuedMutations,
  describeSnapshotFreshness,
  isItemQueued
} from '../src/ui/sync-honesty.js';
import {
  buildItemDetailHtml,
  shouldConfirmLockedDelete,
  switchPageExpansion,
  toggleItemExpansion
} from '../src/ui/item-detail.js';
import {
  describeTodoToggleFeedback,
  sortPlainTodos
} from '../src/ui/todo-feedback.js';
import { buildExternalCalendarsFoldHtml } from '../src/ui/settings-sections.js';

function makeState(patch = {}) {
  const store = createAppStore({
    clock: () => new Date(2026, 11, 7, 9, 0, 0)
  });
  const st = { ...store.getState(), ...patch };
  store.destroy();
  return st;
}

test('offline snapshot label shows freshness or honest empty state', () => {
  const stamp = '2026-12-07T08:45:00+08:00';
  const dt = new Date(stamp);
  const hhmm = `${String(dt.getHours()).padStart(2, '0')}:` +
    String(dt.getMinutes()).padStart(2, '0');
  const offline = makeState({
    mode: 'cloud',
    connectionStatus: 'offline',
    lastSyncedAt: stamp,
    masterEvents: [{ event_id: 'e1' }]
  });
  assert.equal(
    describeSnapshotFreshness(offline),
    `离线快照 · 更新于 ${hhmm}`
  );
  const empty = makeState({
    mode: 'cloud', connectionStatus: 'offline', masterEvents: []
  });
  assert.equal(describeSnapshotFreshness(empty), '离线且暂无缓存数据');
  assert.equal(describeSnapshotFreshness(makeState()), '');
});

test('queued mutations are listed in Chinese and mark items pending', () => {
  const st = makeState({
    offlineQueue: {
      receipts: [],
      mutations: [
        {
          method: 'todo.set', entityType: 'todo', entityId: 't1',
          createdOffline: true, snapshot: { text: '买牛奶' }
        },
        {
          method: 'event.delete', entityType: 'event', entityId: 'e9',
          createdOffline: false, snapshot: { title: '旧会议' }
        }
      ]
    }
  });
  const list = describeQueuedMutations(st);
  assert.equal(list.count, 2);
  assert.match(list.lines[0], /新建待办「买牛奶」/);
  assert.match(list.lines[1], /删除日程「旧会议」/);
  assert.equal(isItemQueued(st, 'todo', 't1'), true);
  assert.equal(isItemQueued(st, 'todo', 't2'), false);
});

test('locked items require explicit confirmation only on local device', () => {
  assert.equal(shouldConfirmLockedDelete({ locked: true }, true), true);
  assert.equal(shouldConfirmLockedDelete({ locked: true }, false), false);
  assert.equal(shouldConfirmLockedDelete({ locked: false }, true), false);
});

test('inline title edit renders input in detail without opening modal', () => {
  const st = makeState();
  const ev = {
    event_id: 'e1', title: '站会', instance_date: '2026-12-07',
    start_hhmm: '10:00', end_hhmm: '10:30'
  };
  const ui = {
    inlineEdit: {
      key: 'event:e1', mode: 'title', draft: { title: '每日站会' }
    }
  };
  const html = buildItemDetailHtml('event', ev, st, ui);
  assert.match(html, /id="inline-title-input"/);
  assert.match(html, /value="每日站会"/);
  assert.match(html, /data-detail-action="title-confirm"/);
});

test('expansion is remembered per page and records focus return target', () => {
  let page = 'agenda';
  let renders = 0;
  const ui = {
    store: { getState: () => ({ page }) },
    doc: { querySelector: () => null, querySelectorAll: () => [] },
    render: () => { renders += 1; },
    expandedItemKey: ''
  };
  toggleItemExpansion(ui, 'todo', 't1');
  assert.equal(ui.expandedItemKey, 'todo:t1');
  assert.equal(ui.expandedByPage.agenda, 'todo:t1');
  switchPageExpansion(ui, 'todo');
  page = 'todo';
  assert.equal(ui.expandedItemKey, '');
  toggleItemExpansion(ui, 'todo', 't2');
  switchPageExpansion(ui, 'agenda');
  page = 'agenda';
  assert.equal(ui.expandedItemKey, 'todo:t1');
  toggleItemExpansion(ui, 'todo', 't1');
  assert.equal(ui.expandedItemKey, '');
  assert.equal(ui.returnFocusItemKey, 'todo:t1');
  assert.ok(renders >= 3);
});

test('todo sorting and alarm completion feedback', () => {
  const items = [
    { todo_id: 'b', text: '乙', created_at: '2026-12-02', tags: ['生活'] },
    { todo_id: 'a', text: '甲', created_at: '2026-12-01', tags: ['工作'] }
  ];
  assert.equal(sortPlainTodos(items, 'created')[0].todo_id, 'b');
  assert.equal(sortPlainTodos(items, 'tag')[0].todo_id, 'a');

  const alarm = {
    assignee: '@me', schedule_kind: 'once', done: false,
    once_date: '2099-01-01', time_hhmm: '08:00'
  };
  assert.equal(
    describeTodoToggleFeedback(alarm, true),
    '已完成，已取消该次响铃'
  );
  assert.equal(describeTodoToggleFeedback(alarm, false), '');
});

test('feishu expired auth offers direct re-authorize action', () => {
  const html = buildExternalCalendarsFoldHtml(makeState({
    mode: 'cloud',
    connectionStatus: 'online',
    integrations: [{
      provider: 'feishu', connected: false, configured: true,
      last_error: 'token expired (401)'
    }]
  }), new Set(['sync']));
  assert.match(html, /授权已过期/);
  assert.match(html, /data-feishu-connect[^>]*>重新授权/);
});
