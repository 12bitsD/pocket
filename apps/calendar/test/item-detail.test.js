import assert from 'node:assert/strict';
import test from 'node:test';

import { isSchedulableMeTodo } from '../src/domain/local-mutations.js';
import { createAppStore } from '../src/state/app-store.js';
import {
  buildItemDetailHtml,
  confirmInlineAlarm,
  defaultAlarmDraft,
  handleItemDetailClick,
  toggleItemExpansion
} from '../src/ui/item-detail.js';
import { handleAppBack } from '../src/ui/mobile-ux.js';

function makeUi(store) {
  let renders = 0;
  const toast = {
    textContent: '',
    innerHTML: '',
    classList: { add() {}, remove() {} }
  };
  return {
    store,
    doc: { querySelector: (sel) => (sel === '#toast' ? toast : null) },
    toast,
    expandedItemKey: '',
    inlineEdit: null,
    render: () => { renders += 1; },
    get renders() { return renders; }
  };
}

function clickDs(selector, dataset) {
  const btn = { dataset };
  return { target: { closest: (sel) => (sel === selector ? btn : null) } };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

test('renders event and @me inline actions with hidden metadata', () => {
  const store = createAppStore({
    clock: () => new Date(2026, 10, 24, 9, 0, 0)
  });
  const st = store.getState();
  const ev = st.masterEvents.find((e) => e.event_id === 'demo_ev_1');
  const evHtml = buildItemDetailHtml('event', ev, st, {});
  assert.ok(evHtml.includes('Room 402'));
  assert.ok(evHtml.includes('data-detail-action="time"'));
  assert.equal(evHtml.includes('data-detail-action="reminder"'), false);
  assert.ok(evHtml.includes('data-detail-action="edit"'));
  assert.ok(evHtml.includes('data-detail-action="delete"'));

  const meTd = st.todos.find((t) => t.todo_id === 'demo_td_1');
  const meHtml = buildItemDetailHtml('todo', meTd, st, {});
  assert.ok(meHtml.includes('data-skip-next'));
  assert.ok(meHtml.includes('本机已锁定'));

  const onceTd = { ...meTd, once_date: '2026-11-25', schedule_kind: null };
  const onceHtml = buildItemDetailHtml('todo', onceTd, st, {});
  assert.equal(onceHtml.includes('data-skip-next'), false);
  store.destroy();
});

test('renders @agent and plain todo actions in inline detail', () => {
  const store = createAppStore({
    clock: () => new Date(2026, 10, 24, 9, 0, 0)
  });
  const st = store.getState();
  const agentTd = st.todos.find((t) => t.todo_id === 'demo_td_2');
  const agentHtml = buildItemDetailHtml(
    'todo', agentTd, { ...st, mode: 'cloud' }, {}
  );
  assert.ok(agentHtml.includes('data-trigger-todo'));
  assert.ok(agentHtml.includes('已生成 4 条要点'));

  const plainTd = st.todos.find((t) => t.todo_id === 'demo_td_3');
  const plainHtml = buildItemDetailHtml(
    'todo', { ...plainTd, tags: ['工作'] }, st, {}
  );
  assert.ok(plainHtml.includes('data-toggle-todo'));
  assert.ok(plainHtml.includes('data-detail-action="alarm"'));
  assert.ok(plainHtml.includes('#工作'));
  store.destroy();
});

test('computes safe alarm slot and rolls to tomorrow at midnight', () => {
  const morning = defaultAlarmDraft(
    new Date(2026, 10, 24, 9, 0, 0).getTime(), '2026-11-24'
  );
  assert.deepEqual(morning, {
    schedule: '指定日期',
    once_date: '2026-11-24',
    time_hhmm: '09:20'
  });
  const late = defaultAlarmDraft(
    new Date(2026, 10, 24, 23, 50, 0).getTime(), '2026-11-24'
  );
  assert.deepEqual(late, {
    schedule: '明天',
    once_date: '2026-11-25',
    time_hhmm: '07:30'
  });
});

test('converts plain todo to @me alarm and rejects past times', async () => {
  const store = createAppStore({
    clock: () => new Date(2026, 10, 24, 9, 0, 0)
  });
  const saved = await store.saveTodo({
    text: '补充文档',
    assignee: 'none',
    tags: ['工作']
  });
  const ui = makeUi(store);
  toggleItemExpansion(ui, 'todo', saved.todo_id);
  assert.equal(ui.expandedItemKey, `todo:${saved.todo_id}`);
  assert.equal(ui.renders, 1);

  const rejected = await confirmInlineAlarm(ui, saved, {
    schedule: '今天',
    once_date: '2026-11-24',
    time_hhmm: '08:00'
  });
  assert.equal(rejected, false);
  const cur = () => store.getState().todos
    .find((t) => t.todo_id === saved.todo_id);
  assert.equal(cur().assignee, 'none');

  const ok = await confirmInlineAlarm(ui, saved, {
    schedule: '明天',
    once_date: '2026-11-25',
    time_hhmm: '07:30'
  });
  assert.equal(ok, true);
  assert.equal(cur().assignee, '@me');
  assert.equal(cur().text, '补充文档');
  assert.deepEqual(cur().tags, ['工作']);
  assert.equal(cur().time_hhmm, '07:30');
  assert.equal(ui.expandedItemKey, '');

  toggleItemExpansion(ui, 'todo', saved.todo_id);
  const navCalls = [];
  assert.equal(handleAppBack(ui, (p) => navCalls.push(p)), true);
  assert.equal(ui.expandedItemKey, '');
  assert.deepEqual(navCalls, []);
  clearTimeout(ui.toastTimer);
  store.destroy();
});

test('reactivates completed todo on alarm and blocks past dates', async () => {
  const store = createAppStore({
    clock: () => new Date(2026, 10, 24, 9, 0, 0)
  });
  const saved = await store.saveTodo({ text: '已完成事项', assignee: 'none' });
  await store.toggleTodo(saved.todo_id);
  const doneItem = store.getState().todos
    .find((t) => t.todo_id === saved.todo_id);
  assert.equal(doneItem.done, true);

  const ui = makeUi(store);
  toggleItemExpansion(ui, 'todo', saved.todo_id);
  const past = await confirmInlineAlarm(ui, doneItem, {
    schedule: '指定日期',
    once_date: '2026-11-23',
    time_hhmm: '12:00'
  });
  assert.equal(past, false);
  assert.match(ui.toast.textContent, /已过/);

  const ok = await confirmInlineAlarm(ui, doneItem, {
    schedule: '明天',
    once_date: '2026-11-25',
    time_hhmm: '07:30'
  });
  assert.equal(ok, true);
  const next = store.getState().todos.find((t) => t.todo_id === saved.todo_id);
  assert.equal(next.done, false);
  assert.equal(next.enabled, true);
  assert.equal(isSchedulableMeTodo(next), true);
  assert.equal(next.alarm_status, 'QUEUED');
  clearTimeout(ui.toastTimer);
  store.destroy();
});

test('commits inline reminder offset and blocks past todo time', async () => {
  const store = createAppStore({
    clock: () => new Date(2026, 10, 24, 9, 0, 0)
  });
  await store.saveEvent({
    event_id: 'demo_ev_2',
    reminder_policy: 'notify',
    reminder_offset_minutes: 25
  });
  const ui = makeUi(store);
  toggleItemExpansion(ui, 'event', 'demo_ev_2');
  handleItemDetailClick(
    ui, clickDs('[data-inline-reminder]', { inlineReminder: 'notify' })
  );
  await tick();
  const ev = store.getState().masterEvents
    .find((e) => e.event_id === 'demo_ev_2');
  assert.equal(ev.reminder_offset_minutes, 10);

  const alarmTd = await store.saveTodo({
    text: '今日响铃',
    assignee: '@me',
    schedule: '指定日期',
    once_date: '2026-11-24',
    time_hhmm: '18:00'
  });
  toggleItemExpansion(ui, 'todo', alarmTd.todo_id);
  handleItemDetailClick(
    ui, clickDs('[data-detail-action]', { detailAction: 'time' })
  );
  ui.inlineEdit.draft.time_hhmm = '08:00';
  handleItemDetailClick(
    ui, clickDs('[data-detail-action]', { detailAction: 'time-confirm' })
  );
  await tick();
  const cur = store.getState().todos
    .find((t) => t.todo_id === alarmTd.todo_id);
  assert.equal(cur.time_hhmm, '18:00');
  assert.match(ui.toast.textContent, /已过/);
  clearTimeout(ui.toastTimer);
  store.destroy();
});
