import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildTodoSetParams,
  todoAppliesOnDate
} from '../src/domain/todo-model.js';
import {
  describeTodoStatus,
  todoScheduleUiValue
} from '../src/domain/todo-presenters.js';
import { createAppStore } from '../src/state/app-store.js';
import {
  renderAgendaView,
  renderMonthView
} from '../src/ui/agenda-month-view.js';
import { buildQuickCardModel } from '../src/ui/quick-card-draft.js';
import {
  buildQuickCardHtml,
  handleQuickCardClick,
  handleQuickCardSubmit,
  openQuickCard
} from '../src/ui/quick-card.js';

function makeEl() {
  return {
    hidden: false,
    inert: false,
    innerHTML: '',
    textContent: '',
    classList: { add() {}, remove() {} },
    setAttribute() {},
    removeAttribute() {},
    getAttribute: () => null,
    querySelector: () => null,
    querySelectorAll: () => []
  };
}

function makeUi(store) {
  const els = {
    '#quick-card-layer': { ...makeEl(), hidden: true },
    '#quick-card': makeEl(),
    '#toast': makeEl(),
    '#more-menu': { ...makeEl(), hidden: true },
    '#more-button': makeEl(),
    '.topbar': makeEl(),
    '#content': makeEl(),
    '#bottom-nav': makeEl()
  };
  return {
    store,
    doc: { querySelector: (sel) => els[sel] || null },
    els,
    quickCard: null,
    menuOpen: false,
    expandedItemKey: '',
    render: () => {},
    layer: els['#quick-card-layer']
  };
}

function clickDs(selector, dataset) {
  const btn = { dataset };
  return { target: { closest: (sel) => (sel === selector ? btn : null) } };
}

function plainTodo(overrides) {
  return {
    todo_id: 'td_x',
    text: '事项',
    assignee: 'none',
    schedule_kind: null,
    time_hhmm: null,
    once_date: null,
    weekly_dow: null,
    done: false,
    enabled: true,
    ...overrides
  };
}

test('todoAppliesOnDate covers plain dated, wake, and recurring todos', () => {
  const iso = '2026-11-24';
  assert.equal(todoAppliesOnDate(plainTodo({ once_date: iso }), iso), true);
  assert.equal(todoAppliesOnDate(plainTodo({ once_date: iso }), '2026-11-25'),
    false);
  assert.equal(todoAppliesOnDate(plainTodo(), iso), false);
  assert.equal(
    todoAppliesOnDate(plainTodo({ once_date: iso, done: true }), iso),
    false
  );
  assert.equal(todoAppliesOnDate(
    plainTodo({ assignee: '@me', schedule_kind: 'once', time_hhmm: '08:00',
      once_date: iso }), iso
  ), true);
  assert.equal(todoAppliesOnDate(
    plainTodo({ assignee: '@me', schedule_kind: 'once', time_hhmm: '08:00',
      once_date: iso, done: true }), iso
  ), false);
  assert.equal(todoAppliesOnDate(
    plainTodo({ assignee: '@me', schedule_kind: 'daily',
      time_hhmm: '07:30' }), iso
  ), true);
  assert.equal(todoAppliesOnDate(
    plainTodo({ assignee: '@me', schedule_kind: 'weekdays',
      time_hhmm: '07:30' }), '2026-11-28'
  ), false);
  assert.equal(todoAppliesOnDate(
    plainTodo({ assignee: '@work-agent', schedule_kind: 'weekly',
      time_hhmm: '16:00', weekly_dow: 5 }), '2026-11-27'
  ), true);
  assert.equal(todoAppliesOnDate(
    plainTodo({ assignee: '@me', schedule_kind: 'daily', time_hhmm: '07:30',
      enabled: false }), iso
  ), false);
});

test('buildTodoSetParams keeps or clears once_date for plain todos', () => {
  const dated = buildTodoSetParams(
    { text: '交报告', assignee: 'none', once_date: '2026-11-30' },
    null,
    { todayIso: '2026-11-24' }
  );
  assert.equal(dated.assignee, 'none');
  assert.equal(dated.schedule_kind, null);
  assert.equal(dated.time_hhmm, null);
  assert.equal(dated.once_date, '2026-11-30');

  const existing = {
    todo_id: 'td_1', revision: 3, assignee: 'none', once_date: '2026-11-30'
  };
  const kept = buildTodoSetParams(
    { text: '交报告', assignee: 'none' }, existing, { todayIso: '2026-11-24' }
  );
  assert.equal(kept.once_date, '2026-11-30');
  assert.equal(kept.todo_id, 'td_1');
  assert.equal(kept.base_revision, 3);

  const cleared = buildTodoSetParams(
    { text: '交报告', assignee: 'none', once_date: null },
    existing,
    { todayIso: '2026-11-24' }
  );
  assert.equal(cleared.once_date, null);
});

test('describeTodoStatus shows the applicable date for plain todos', () => {
  const dated = describeTodoStatus(
    plainTodo({ once_date: '2026-11-30' }), '2026-11-24'
  );
  assert.ok(dated.subtitle.includes('11-30'));
  const undated = describeTodoStatus(plainTodo(), '2026-11-24');
  assert.equal(undated.subtitle, '普通待办 · 不设唤醒');
});

test('agenda and month views surface dated todos on their day', async () => {
  const store = createAppStore({
    clock: () => new Date(2026, 10, 24, 9, 0, 0)
  });
  await store.saveTodo({
    text: '十一点前交周报', assignee: 'none', once_date: '2026-11-24'
  });
  await store.saveTodo({
    text: '无日期的事项', assignee: 'none', once_date: null
  });
  await store.saveTodo({
    text: '早间闹钟', assignee: '@me', schedule: '指定日期',
    time_hhmm: '08:00', once_date: '2026-11-24'
  });
  const base = store.getState();
  const now = Date.parse('2026-11-24T09:00:00');
  const agenda = renderAgendaView(base, now);

  assert.ok(agenda.includes('十一点前交周报'));
  assert.ok(agenda.includes('早间闹钟'));
  assert.equal(agenda.includes('无日期的事项'), false);
  assert.ok(agenda.includes('row-time">待办</span>'));
  assert.ok(agenda.includes('state-dot alarm'));

  const alarmIdx = agenda.indexOf('早间闹钟');
  const syncIdx = agenda.indexOf('Pocket Cloud 接口联调');
  const standupIdx = agenda.indexOf('早起晨间洗漱与出发准备');
  assert.ok(standupIdx < alarmIdx && alarmIdx < syncIdx,
    '07:30/08:00 todos should sort before the 14:00 event');

  const monthHtml = renderMonthView(base);
  assert.ok(monthHtml.includes('十一点前交周报'));
  assert.ok(monthHtml.includes('· 5 项'));
  assert.equal(monthHtml.includes('无日期的事项'), false);
  store.destroy();
});

test('quick card creates plain todos with optional date and no time',
  async () => {
    const store = createAppStore({
      clock: () => new Date(2026, 10, 24, 9, 0, 0)
    });
    const ui = makeUi(store);
    const submit = () => handleQuickCardSubmit(ui, { preventDefault() {} });

    openQuickCard(ui, 'todo', null, 'none');
    assert.equal(ui.quickCard.draft.timeless, true);
    let html = buildQuickCardHtml(ui);
    assert.ok(html.includes('不限日期 · 无时间'));
    assert.ok(html.includes('仅待办'));
    assert.equal(html.includes('data-qc-step'), false);
    assert.equal(html.includes('qc-locked'), false);

    ui.quickCard.draft.title = '记得续域名';
    handleQuickCardClick(ui, clickDs('[data-qc-date]', { qcDate: '1' }));
    html = buildQuickCardHtml(ui);
    assert.ok(html.includes('明天 · 无时间'));
    const saved = await submit();
    assert.equal(saved.assignee, 'none');
    assert.equal(saved.schedule_kind, null);
    assert.equal(saved.time_hhmm, null);
    assert.equal(saved.once_date, '2026-11-25');

    openQuickCard(ui, 'todo', null, 'none');
    ui.quickCard.draft.title = '没日期的事';
    handleQuickCardClick(ui, clickDs('[data-qc-date]', { qcDate: '0' }));
    handleQuickCardClick(
      ui, clickDs('[data-qc-action]', { qcAction: 'clear-date' })
    );
    const undated = await submit();
    assert.equal(undated.once_date, null);
    assert.equal(undated.assignee, 'none');

    openQuickCard(ui, 'event', null);
    ui.quickCard.draft.title = '从日程改过来的';
    handleQuickCardClick(ui, clickDs('[data-qc-route]', { qcRoute: 'none' }));
    assert.equal(ui.quickCard.draft.title, '从日程改过来的');
    assert.equal(ui.quickCard.draft.timeless, true);
    const converted = await submit();
    assert.equal(converted.kind || 'todo', 'todo');
    assert.equal(converted.assignee, 'none');
    assert.equal(store.getState().todos.some(
      (t) => t.text === '从日程改过来的' && t.assignee === 'none'
    ), true);
    clearTimeout(ui.toastTimer);
    store.destroy();
  });


test('plain todo with once_date keeps one-shot semantics when edited',
  () => {
    const todo = {
      todo_id: 'td_plain_dated',
      text: 'Dated plain todo',
      assignee: 'none',
      schedule_kind: null,
      once_date: '2026-11-25',
      once_time: null,
      done: false,
      tags: []
    };
    const state = {
      todos: [todo],
      events: [],
      viewYear: 2026,
      viewMonth: 10,
      today: new Date(2026, 10, 24, 8, 0, 0),
      todayIso: '2026-11-24',
      tags: [],
      contacts: []
    };

    assert.equal(todoScheduleUiValue(todo, '2026-11-24'), '明天');
    const model = buildQuickCardModel(state, 'todo', todo.todo_id);
    assert.equal(model.draft.repeat, '明天');
    assert.equal(model.draft.date, '2026-11-25');
  });
