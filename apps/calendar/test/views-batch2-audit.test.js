import assert from 'node:assert/strict';
import test from 'node:test';

import { createAppStore } from '../src/state/app-store.js';
import {
  bucketTodosByDate,
  formatWeekRangeLabel,
  handleCalendarGridKeyDown,
  renderMonthView
} from '../src/ui/agenda-month-view.js';
import { renderAgendaView } from '../src/ui/agenda-view.js';
import { validateComposerDraft } from '../src/ui/composer-handlers.js';
import { handleContentClick } from '../src/ui/dom-handlers.js';
import { buildQuickCardModel } from '../src/ui/quick-card-draft.js';
import { renderTodoView } from '../src/ui/todo-view.js';

const NOW = Date.parse('2026-12-07T09:00:00');
const VALID_CTX = {
  agents: [{ agent_id: '@work-bot', active: true }],
  todayIso: '2026-12-07',
  nowHhmm: '09:00'
};

function makeState(patch = {}) {
  const store = createAppStore({
    clock: () => new Date(2026, 11, 7, 9, 0, 0)
  });
  const state = {
    ...store.getState(),
    masterEvents: [],
    todayEvents: [],
    monthEvents: [],
    todos: [],
    ...patch
  };
  store.destroy();
  return state;
}

test('agenda keeps other same-id instances and labels untitled hero', () => {
  const state = makeState({
    todayEvents: [
      {
        event_id: 'rep_1',
        instance_date: '2026-12-07',
        start_hhmm: '10:00',
        end_hhmm: '11:00',
        title: '   ',
        reminder_policy: 'notify'
      },
      {
        event_id: 'rep_1',
        instance_date: '2026-12-07',
        start_hhmm: '14:00',
        end_hhmm: '15:00',
        title: '下午同系列加场',
        reminder_policy: 'none'
      }
    ]
  });
  const html = renderAgendaView(state, NOW, '', {});
  assert.ok(html.includes('（无标题日程）'));
  assert.ok(html.includes('下午同系列加场'), 'same-id occurrence is kept');
  assert.match(html, /hero-main-btn[^>]*aria-label="[^"]*10:00/);
});

test('agenda retreats completed @me todos and offers inline completion', () => {
  const state = makeState({
    todos: [
      {
        todo_id: 'td_done',
        text: '已完成闹钟',
        assignee: '@me',
        schedule_kind: 'once',
        once_date: '2026-12-07',
        time_hhmm: '08:00',
        done: true,
        enabled: true
      },
      {
        todo_id: 'td_open',
        text: '待勾选事项',
        assignee: 'none',
        once_date: '2026-12-07',
        done: false,
        enabled: true
      }
    ]
  });
  const html = renderAgendaView(state, NOW, '', {});
  const doneRow = html.split('<article').find((s) => s.includes('td_done'));
  assert.ok(doneRow.includes('row ultra past'));
  assert.equal(doneRow.includes('state-dot alarm'), false);
  assert.ok(html.includes('data-toggle-todo="td_open"'));
});

test('month buckets todos in one pass and marks overflow +N', () => {
  const todos = [
    {
      todo_id: 'w1',
      text: '每日',
      assignee: '@me',
      schedule_kind: 'daily',
      time_hhmm: '07:00',
      enabled: true
    },
    {
      todo_id: 'p1',
      text: '单日',
      assignee: 'none',
      once_date: '2026-12-07',
      done: false
    }
  ];
  const buckets = bucketTodosByDate(todos, '2026-12-01', '2026-12-31');
  assert.equal(buckets.get('2026-12-07').length, 2);
  assert.equal(buckets.get('2026-12-08').length, 1);
  assert.equal(buckets.has('2026-11-30'), false);

  const dayEvents = ['08:00', '09:00', '10:00', '11:00', '12:00'].map(
    (start, i) => ({
      event_id: `ev_${i}`,
      instance_date: '2026-12-07',
      start_hhmm: start,
      end_hhmm: '12:30',
      title: `第 ${i} 场`,
      reminder_policy: 'none'
    })
  );
  const state = makeState({
    page: 'month',
    selectedDate: '2026-12-07',
    monthEvents: dayEvents
  });
  const html = renderMonthView(state, false, '', {});
  assert.ok(html.includes('+3'), '5 items show 2 dots + +3');
  assert.match(html, /role="grid"/);
  assert.match(html, /role="gridcell"/);
  assert.equal((html.match(/tabindex="0"/g) || []).length, 1);
});

test('cross-year week label includes both years', () => {
  const cells = [
    { iso: '2026-12-28' },
    {}, {}, {}, {}, {},
    { iso: '2027-01-03' }
  ];
  assert.equal(formatWeekRangeLabel(cells), '2026年12月28日 – 2027年1月3日');
});

test('arrow keys move calendar selection by one week', () => {
  const selected = [];
  const focused = [];
  const targetBtn = {
    focus: () => focused.push('2026-12-14')
  };
  const ui = {
    store: { getState: () => ({ selectedDate: '2026-12-07' }) },
    doc: {
      querySelector: (sel) => (
        sel.includes('2026-12-14') ? targetBtn : null
      )
    }
  };
  const cell = { dataset: { pickDate: '2026-12-07' } };
  const ev = {
    key: 'ArrowDown',
    target: { closest: () => cell },
    preventDefault() {}
  };
  const onSelect = (iso) => selected.push(iso);
  assert.equal(handleCalendarGridKeyDown(ui, ev, onSelect), true);
  assert.deepEqual(selected, ['2026-12-14']);
  assert.deepEqual(focused, ['2026-12-14']);
});

test('empty selected day offers CTA and future default is 09:00', () => {
  const state = makeState({
    page: 'month',
    selectedDate: '2027-03-15',
    viewYear: 2027,
    viewMonth: 2
  });
  const html = renderMonthView(state, true, '', {});
  assert.ok(html.includes('data-open-event'));
  assert.ok(html.includes('3月15日'));

  const lateStore = createAppStore({
    clock: () => new Date(2026, 11, 7, 23, 50, 0)
  });
  const card = buildQuickCardModel(
    { ...lateStore.getState(), page: 'month', selectedDate: '2027-03-15' },
    'event',
    null
  );
  assert.equal(card.draft.date, '2027-03-15');
  assert.equal(card.draft.start, '09:00');
  assert.equal(card.draft.end, '10:00');
  lateStore.destroy();
});

test('composer validates bad times, unknown agents, and past alarms', () => {
  const base = {
    target: '@me',
    schedule: '今天',
    time: '07:30',
    date: '2026-12-07'
  };
  const plain = { ...base, target: 'none' };
  const check = (text, draft = base) => (
    validateComposerDraft(text, draft, VALID_CTX)
  );
  assert.match(check('起床 @me 25:00'), /时间格式无效/);
  assert.match(check('汇总 @ghost 18:00'), /未找到该 Agent/);
  assert.equal(check('邮件 ops@meta.com', plain), '', 'emails allowed');
  assert.match(check('早起'), /已过/);
  assert.equal(check('写周报 @work-bot 明天 18:00'), '');
});

test('todo view counts active tags, sorts wake items, flags disabled', () => {
  const doneJob = {
    todo_id: 'done1', text: '旧工作', assignee: 'none', done: true, tags: ['工作']
  };
  const openJob = {
    todo_id: 'open1', text: '新工作', assignee: 'none', done: false, tags: ['工作']
  };
  const todos = [doneJob, openJob,
    {
      todo_id: 'wake2',
      text: '晚唤醒',
      assignee: '@off-bot',
      schedule_kind: 'daily',
      time_hhmm: '18:00',
      enabled: true
    },
    {
      todo_id: 'wake1',
      text: '早唤醒',
      assignee: '@me',
      schedule_kind: 'daily',
      time_hhmm: '07:00',
      enabled: true
    }
  ];
  const state = makeState({
    agents: [{ agent_id: '@off-bot', active: false }],
    nativePermissions: {
      exactAlarm: false,
      notifications: false,
      fullScreenIntent: true
    },
    todos
  });
  const html = renderTodoView(state, { expanded: false, text: '' }, {}, {});
  assert.ok(html.includes('#工作 1'), 'done todos excluded from tag count');
  assert.ok(html.includes('定时唤醒 · 2'));
  assert.ok(html.indexOf('早唤醒') < html.indexOf('晚唤醒'));
  assert.ok(html.includes('已停用'));
  assert.ok(html.includes('精确闹钟') && html.includes('通知'));
  assert.ok(html.includes('aria-label="新建待办'));
});

test('clicking @agent route without bound agents opens bind dialog', () => {
  const opened = [];
  const ui = {
    store: { getState: () => makeState({ page: 'todo', agents: [] }) },
    prefs: { agentMenuOpen: false },
    composer: { target: '@me' },
    openModal: (kind) => opened.push(kind),
    render() {},
    doc: { querySelector: () => null }
  };
  const btn = { dataset: {} };
  handleContentClick(ui, {
    target: { closest: (sel) => (sel === '[data-agent-route]' ? btn : null) }
  });
  assert.deepEqual(opened, ['agent']);
  assert.equal(ui.prefs.agentMenuOpen, false);
});
