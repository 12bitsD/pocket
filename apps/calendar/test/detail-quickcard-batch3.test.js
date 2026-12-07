import assert from 'node:assert/strict';
import test from 'node:test';

import { createAppStore } from '../src/state/app-store.js';
import { handleContentClick } from '../src/ui/dom-handlers.js';
import {
  buildItemDetailHtml,
  handleInlineDelete,
  handleItemDetailClick,
  parseItemKey,
  toggleItemExpansion
} from '../src/ui/item-detail.js';
import {
  handleTimeWheelKeyDown,
  handleTimeWheelClick
} from '../src/ui/pickers.js';
import {
  buildDatePanelHtml,
  buildTimeWheelHtml
} from '../src/ui/picker-views.js';
import {
  closeQuickCard,
  handleQuickCardSubmit,
  openQuickCard
} from '../src/ui/quick-card.js';
import { buildQuickCardModel } from '../src/ui/quick-card-draft.js';
import { formatReminderSummary } from '../src/ui/quick-card-more.js';

const tick = () => new Promise((resolve) => setImmediate(resolve));

function makeToastUi(store, extra = {}) {
  const toast = {
    textContent: '',
    classList: { add() {}, remove() {} }
  };
  return {
    store,
    doc: {
      querySelector: (sel) => (sel === '#toast' ? toast : null),
      activeElement: null
    },
    toast,
    expandedItemKey: '',
    inlineEdit: null,
    prefs: {},
    render() {},
    ...extra
  };
}

test('parses item keys with @ inside external IDs using trailing date', () => {
  assert.deepEqual(parseItemKey('event:feishu@room@2026-12-07'), {
    kind: 'event',
    id: 'feishu@room',
    date: '2026-12-07'
  });
  assert.deepEqual(parseItemKey('todo:td_1'), {
    kind: 'todo',
    id: 'td_1',
    date: ''
  });
});

test('undo delete restores original todo_id and event_id', async () => {
  const store = createAppStore({
    clock: () => new Date(2026, 11, 7, 9, 0, 0)
  });
  const td = await store.saveTodo({ text: '保留原ID', assignee: 'none' });
  const ev = await store.saveEvent({
    title: '保留日程ID',
    event_date: '2026-12-07',
    start_hhmm: '10:00',
    end_hhmm: '11:00'
  });
  const ui = makeToastUi(store);
  toggleItemExpansion(ui, 'todo', td.todo_id);
  const delBtn = { dataset: { detailAction: 'delete' } };
  handleItemDetailClick(ui, {
    target: {
      closest: (s) => (s === '[data-detail-action]' ? delBtn : null)
    }
  });
  await tick();
  await ui.undoAction();
  assert.ok(store.getState().todos.some((t) => t.todo_id === td.todo_id));

  await handleInlineDelete(ui, { kind: 'event', item: ev }, null);
  await ui.undoAction();
  const kept = store.getState().masterEvents;
  assert.ok(kept.some((e) => e.event_id === ev.event_id));
  clearTimeout(ui.toastTimer);
  store.destroy();
});

test('detail names conflicting event and disables offline trigger', () => {
  const store = createAppStore({
    clock: () => new Date(2026, 11, 7, 9, 0, 0)
  });
  const st = {
    ...store.getState(),
    mode: 'cloud',
    connectionStatus: 'offline',
    todayEvents: [
      {
        event_id: 'a', instance_date: '2026-12-07',
        start_hhmm: '09:00', end_hhmm: '10:00', title: '产品评审'
      },
      {
        event_id: 'b', instance_date: '2026-12-07',
        start_hhmm: '09:30', end_hhmm: '10:30', title: '站会', has_conflict: true
      }
    ],
    todos: [{
      todo_id: 'ag1', text: 'Agent 任务', assignee: '@bot',
      schedule_kind: 'daily', time_hhmm: '12:00', enabled: true
    }]
  };
  const evHtml = buildItemDetailHtml('event', st.todayEvents[1], st, {});
  assert.ok(evHtml.includes('产品评审'));
  assert.match(evHtml, /与 09:00 产品评审 重叠/);
  const tdHtml = buildItemDetailHtml('todo', st.todos[0], st, {});
  assert.match(tdHtml, /data-trigger-todo="ag1"[^>]*disabled/);
  store.destroy();
});

test('quick card guards IME, skips no-op edits, warns honestly', async () => {
  const store = createAppStore({
    clock: () => new Date(2026, 11, 7, 9, 0, 0)
  });
  const ev = await store.saveEvent({
    title: '周会',
    event_date: '2026-12-07',
    start_hhmm: '10:00',
    end_hhmm: '11:00'
  });
  let calls = 0;
  const spyStore = {
    ...store,
    saveEvent: (...args) => {
      calls += 1;
      return store.saveEvent(...args);
    }
  };
  const ui = makeToastUi(spyStore, {
    doc: {
      querySelector: (sel) => (sel === '#toast' ? ui.toast : null),
      activeElement: null
    }
  });
  openQuickCard(ui, 'event', ev.event_id);
  const imeRes = handleQuickCardSubmit(ui, {
    preventDefault() {},
    isComposing: true
  });
  assert.equal(imeRes, null, 'IME composition Enter does not submit');

  const noOp = await handleQuickCardSubmit(ui, { preventDefault() {} });
  assert.equal(noOp, 'unchanged', 'no-op edit closes without RPC');
  assert.equal(calls, 0);
  assert.equal(ui.quickCard, null);

  openQuickCard(ui, 'todo', null, '@me');
  ui.quickCard.draft.title = '早起';
  ui.quickCard.draft.date = '2026-12-08';
  ui.quickCard.draft.start = '07:30';
  store.setViewState({
    nativePermissions: {
      exactAlarm: false, notifications: true, fullScreenIntent: true
    }
  });
  await handleQuickCardSubmit(ui, { preventDefault() {} });
  assert.match(ui.toast.textContent, /权限/);
  clearTimeout(ui.toastTimer);
  store.destroy();
});

test('reminder copy reads naturally and todo default route is plain', () => {
  assert.equal(
    formatReminderSummary({ reminder: 'notify', reminderOffset: 10 }),
    '提前 10 分钟通知'
  );
  assert.equal(
    formatReminderSummary({ reminder: 'alarm', reminderOffset: 15 }),
    '提前 15 分钟响铃'
  );
  const card = buildQuickCardModel(
    { todayIso: '2026-12-07', page: 'todo', todos: [], agents: [] },
    'todo',
    null,
    'none'
  );
  assert.equal(card.draft.route, 'none');
});

test('pickers expose roles, disable past days, and arrow-step', () => {
  const wheel = buildTimeWheelHtml('t1', '08:00');
  assert.match(wheel, /role="listbox" aria-label="小时"/);
  assert.match(wheel, /role="listbox" aria-label="分钟"/);

  const cal = buildDatePanelHtml('d1', '2026-12-07', '2026-12-07', {
    minDate: '2026-12-07'
  });
  assert.match(cal, /data-pick-cal-day="2026-12-05"[^>]*disabled/);
  assert.doesNotMatch(cal, /data-pick-cal-day="2026-12-08"[^>]*disabled/);

  const changes = [];
  const opt = { dataset: { pickHour: '08', pickerTarget: 't1' } };
  const col = {
    dataset: { wheel: 'hour' },
    closest: () => null
  };
  const root = {
    querySelector: () => null,
    querySelectorAll: () => []
  };
  const ev = {
    key: 'ArrowDown',
    target: { closest: (sel) => (sel.includes('data-pick-hour') ? opt : col) },
    preventDefault() {}
  };
  const onChange = (_tid, v) => changes.push(v);
  const handled = handleTimeWheelKeyDown(root, ev, () => '08:00', onChange);
  assert.equal(handled, true);
  assert.deepEqual(changes, ['09:00']);
});

test('smooth wheel click does not patch private fields onto DOM nodes', () => {
  const col = {
    clientHeight: 136,
    dataset: { wheel: 'hour' },
    querySelectorAll: () => [
      { dataset: { pickHour: '08' }, offsetTop: 51, offsetHeight: 34 }
    ],
    scrollTo() {}
  };
  const root = {
    querySelector: (sel) => (sel.includes('data-wheel="hour"') ? col : null),
    querySelectorAll: () => []
  };
  const btn = { dataset: { pickHour: '08', pickerTarget: 't1' } };
  const ev = {
    target: {
      closest: (s) => (s.includes('data-pick-hour') ? btn : null)
    }
  };
  handleTimeWheelClick(root, ev, () => '07:00', () => {});
  assert.equal('_smoothUntil' in col, false);
});

test('destructive cloud disconnect and clear-done require confirmation', () => {
  let disconnected = 0;
  const store = {
    getState: () => ({
      mode: 'cloud',
      todos: [{ todo_id: 'd1', done: true, assignee: 'none' }],
      offlineQueue: { mutations: [{}], receipts: [] }
    }),
    disconnectCloud: () => { disconnected += 1; },
    removeTodo: async () => {}
  };
  const ui = makeToastUi(store);
  const click = (sel) => handleContentClick(ui, {
    target: { closest: (s) => (s === sel ? { dataset: {} } : null) }
  });
  click('[data-disconnect-cloud]');
  assert.equal(disconnected, 0, 'first click asks for confirmation');
  assert.ok(ui.pendingActionConfirm);
  click('[data-action-confirm-ok]');
  assert.equal(disconnected, 1, 'confirm executes disconnect');
  closeQuickCard(ui);
});
