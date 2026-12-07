import assert from 'node:assert/strict';
import test from 'node:test';

import { formatDelta, localDateTimeMs } from '../src/domain/date-time.js';
import { renderAgendaView } from '../src/ui/agenda-view.js';
import { loadUiPrefs, saveUiPrefs } from '../src/ui/extra-handlers.js';
import { renderTodoView } from '../src/ui/todo-view.js';
import { buildTopbarMeta } from '../src/ui/underlay.js';

const TODAY = '2026-12-04';
const NOW = localDateTimeMs(TODAY, '07:07');

function makeAgendaState(events, todos = []) {
  return {
    mode: 'demo',
    page: 'agenda',
    todayIso: TODAY,
    selectedDate: TODAY,
    viewYear: 2026,
    viewMonth: 11,
    todayEvents: events,
    monthEvents: events,
    todos,
    agents: [],
    appUpdate: null
  };
}

test('sub-hour countdown drops 0h and uses natural Chinese', () => {
  assert.equal(formatDelta(53 * 60000), '53m');
  assert.equal(formatDelta(113 * 60000), '1h 53m');
  const st = makeAgendaState([{
    event_id: 'ev1',
    event_date: TODAY,
    instance_date: TODAY,
    start_hhmm: '08:00',
    end_hhmm: '09:00',
    title: '周会',
    reminder_policy: 'notify'
  }]);
  const html = renderAgendaView(st, NOW);
  assert.ok(html.includes('53 分钟'));
  assert.equal(html.includes('0h'), false);
});

test('ongoing hero exposes progressbar semantics and Chinese copy', () => {
  const st = makeAgendaState([{
    event_id: 'ev1',
    event_date: TODAY,
    instance_date: TODAY,
    start_hhmm: '07:00',
    end_hhmm: '08:00',
    title: '晨会',
    reminder_policy: 'alarm'
  }]);
  const html = renderAgendaView(st, NOW);
  assert.ok(html.includes('进行中 · 还剩'));
  assert.match(html, /role="progressbar"/);
  assert.match(html, /aria-expanded="false"/);
});

test('empty agenda is unboxed and hides redundant idle row', () => {
  const html = renderAgendaView(makeAgendaState([]), NOW);
  assert.match(html, /class="empty unboxed"/);
  assert.equal(html.includes('今日其余时段空闲'), false);
});

test('tomorrow preview caps at three rows with overflow link', () => {
  const tomorrowEvents = Array.from({ length: 5 }, (_, i) => ({
    event_id: `t${i}`,
    event_date: '2026-12-05',
    instance_date: '2026-12-05',
    start_hhmm: `0${i + 6}:00`,
    end_hhmm: `0${i + 7}:00`,
    title: `明日事项 ${i}`,
    reminder_policy: 'none'
  }));
  const st = { ...makeAgendaState([]), monthEvents: tomorrowEvents };
  const html = renderAgendaView(st, NOW);
  assert.equal((html.match(/<span class="row-title">明日事项/g) || []).length, 3);
  assert.ok(html.includes('查看明天全部 5 项'));
  assert.ok(html.includes('data-goto-date="2026-12-05"'));
});

test('ui preferences persist month expansion across sessions', () => {
  const map = new Map();
  const storage = {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, String(v))
  };
  const prefs = loadUiPrefs(storage);
  prefs.monthExpanded = true;
  prefs.showDone = true;
  saveUiPrefs(storage, prefs);
  const restored = loadUiPrefs(storage);
  assert.equal(restored.monthExpanded, true);
  assert.equal(restored.showDone, true);
});

test('expanded month topbar shows selected day instead of month', () => {
  const meta = buildTopbarMeta({
    page: 'month',
    monthExpanded: true,
    viewYear: 2026,
    viewMonth: 11,
    selectedDate: '2026-12-04',
    todayIso: TODAY,
    todos: []
  });
  assert.equal(meta.sub, '12月4日 周五');
});

test('todo composer weekly chips start on Monday', () => {
  const html = renderTodoView(
    makeAgendaState([]),
    {
      target: '@me',
      schedule: '每周',
      weeklyDow: 5,
      time: '07:30',
      expanded: true,
      whenOpen: true,
      text: '早会'
    },
    {}
  );
  const firstDow = html.indexOf('data-quick-dow="1"');
  const lastDow = html.indexOf('data-quick-dow="0"');
  assert.ok(firstDow > 0 && lastDow > firstDow);
});

test('failed agent delivery shows warning dot and lock/skip badges', () => {
  const st = makeAgendaState([], [{
    todo_id: 'td1',
    text: '整理日报',
    assignee: '@work-agent',
    schedule_kind: 'weekly',
    weekly_dow: 5,
    time_hhmm: '18:00',
    enabled: true,
    done: false,
    locked: true,
    skip_next: true,
    last_delivery_status: 'FAILED'
  }]);
  const composer = { target: '@me', time: '07:30', text: '' };
  const html = renderTodoView(st, composer, {});
  assert.match(html, /state-dot alarm/);
  assert.ok(html.includes('跳1次'));
  assert.ok(html.includes('todo-lock-icon'));
});

test('done section offers clear-completed action', () => {
  const st = makeAgendaState([], [{
    todo_id: 'td_done',
    text: '旧事项',
    assignee: 'none',
    done: true,
    enabled: true
  }]);
  const html = renderTodoView(
    st, { target: '@me', time: '07:30', text: '' }, { showDone: true }
  );
  assert.ok(html.includes('data-clear-done'));
});
