import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  annotateConflicts,
  expandMasterEvents,
  toMasterEvent
} from '../src/domain/calendar-model.js';
import { buildDesiredNativeAlarms } from '../src/native/native-alarm-mapper.js';
import { renderAgendaView } from '../src/ui/agenda-view.js';
import {
  buildItemDetailHtml,
  handleItemDetailClick
} from '../src/ui/item-detail.js';
import { handleQuickCardClick } from '../src/ui/quick-card.js';
import { buildQuickCardModel } from '../src/ui/quick-card-draft.js';
import { buildEventSaveCall } from '../src/ui/quick-card-submit.js';
import { buildQuickCardHtml } from '../src/ui/quick-card-view.js';

test('expands recurrence with exclusions, until, all-day and notes', () => {
  const master = toMasterEvent({
    event_id: 'm1',
    event_date: '2026-12-07',
    start_hhmm: '09:00',
    end_hhmm: '10:00',
    title: '晨会',
    repeat_rule: 'daily',
    all_day: true,
    notes: '带上线缆',
    excluded_dates: ['2026-12-08'],
    repeat_until: '2026-12-10'
  });
  const days = expandMasterEvents([master], '2026-12-07', '2026-12-12');
  assert.deepEqual(days.map((d) => d.instance_date), [
    '2026-12-07', '2026-12-09', '2026-12-10'
  ]);
  assert.equal(days[0].all_day, true);
  assert.equal(days[0].notes, '带上线缆');

  const timed = toMasterEvent({
    event_id: 't1', event_date: '2026-12-07',
    start_hhmm: '09:30', end_hhmm: '10:30', title: '通话'
  });
  const merged = annotateConflicts([
    { ...timed, instance_date: '2026-12-07' },
    { ...days[0], instance_date: '2026-12-07' }
  ]);
  assert.equal(merged[0].all_day, true, 'all-day sorts first');
  assert.equal(merged.some((d) => d.has_conflict), false);
});

test('quick card supports all-day toggle and notes field', () => {
  const st = {
    todayIso: '2026-12-07', page: 'agenda',
    masterEvents: [], todos: [], agents: []
  };
  const card = buildQuickCardModel(st, 'event', null);
  card.moreOpen = true;
  const ui = {
    quickCard: card,
    store: { getState: () => st },
    doc: { querySelector: () => null }
  };
  let html = buildQuickCardHtml(ui);
  assert.ok(html.includes('data-qc-action="toggle-all-day"'));
  assert.ok(html.includes('name="notes"'));

  const toggleBtn = { dataset: { qcAction: 'toggle-all-day' } };
  handleQuickCardClick(ui, {
    target: {
      closest: (sel) => (sel === '[data-qc-action]' ? toggleBtn : null)
    }
  });
  assert.equal(card.draft.allDay, true);
  html = buildQuickCardHtml(ui);
  assert.equal(html.includes('data-qc-action="cycle-dur"'), false);

  card.draft.title = '生日';
  card.draft.notes = '准备蛋糕';
  const payload = buildEventSaveCall(card);
  assert.equal(payload.all_day, true);
  assert.equal(payload.notes, '准备蛋糕');
});

test('agenda renders all-day badge instead of raw midnight range', () => {
  const st = {
    todayIso: '2026-12-07',
    todayEvents: [{
      event_id: 'ad1', instance_date: '2026-12-07',
      start_hhmm: '00:00', end_hhmm: '23:59',
      title: '纪念日', all_day: true, reminder_policy: 'none'
    }],
    monthEvents: [],
    todos: []
  };
  const html = renderAgendaView(st, Date.parse('2026-12-07T10:00:00'), '', {});
  assert.ok(html.includes('全天'));
  assert.equal(html.includes('今日日程已全部结束'), false);
});

test('recurring detail offers three scopes with instance_date', async () => {
  const master = toMasterEvent({
    event_id: 'rep', event_date: '2026-12-01',
    start_hhmm: '09:00', end_hhmm: '10:00', title: '周会', repeat_rule: 'weekly'
  });
  const calls = [];
  const st = {
    todayIso: '2026-12-07', masterEvents: [master], todos: [], agents: []
  };
  const ui = {
    expandedItemKey: 'event:rep@2026-12-07',
    store: {
      getState: () => st,
      removeEvent: (id, opts) => {
        calls.push(['del', id, opts]);
        return Promise.resolve({});
      }
    },
    doc: { querySelector: () => null },
    render() {}
  };
  const inst = { ...master, instance_date: '2026-12-07' };
  assert.ok(buildItemDetailHtml('event', inst, st, ui).includes('改时间'));

  const delBtn = { dataset: { detailAction: 'delete' } };
  handleItemDetailClick(ui, {
    target: { closest: (s) => (s === '[data-detail-action]' ? delBtn : null) }
  });
  const confirmHtml = buildItemDetailHtml('event', master, st, ui);
  assert.ok(confirmHtml.includes('data-scope="single"'));
  assert.ok(confirmHtml.includes('data-scope="future"'));
  assert.ok(confirmHtml.includes('data-scope="all"'));

  const singleBtn = { dataset: { scope: 'single' } };
  handleItemDetailClick(ui, {
    target: { closest: (s) => (s === '[data-scope]' ? singleBtn : null) }
  });
  await new Promise((r) => setImmediate(r));
  const expected = { scope: 'single', instance_date: '2026-12-07' };
  assert.deepEqual(calls, [['del', 'rep', expected]]);
});

test('native mapper forwards repeat_until, excluded_dates, all-day', () => {
  const st = {
    todayIso: '2026-12-07',
    todos: [],
    masterEvents: [toMasterEvent({
      event_id: 'ev1', event_date: '2026-12-07',
      start_hhmm: '00:00', end_hhmm: '23:59',
      title: '全天提醒', all_day: true,
      repeat_rule: 'daily', reminder_policy: 'alarm',
      reminder_offset_minutes: 0,
      excluded_dates: ['2026-12-09'], repeat_until: '2026-12-20'
    })]
  };
  const [alarm] = buildDesiredNativeAlarms(st, 'Asia/Shanghai');
  assert.equal(alarm.startHhmm, '09:00');
  assert.deepEqual(alarm.excludedDates, ['2026-12-09']);
  assert.equal(alarm.repeatUntil, '2026-12-20');

  const ktUrl = new URL(
    '../android/app/src/main/java/com/pocket/calendar/AlarmTimeCalculator.kt',
    import.meta.url
  );
  const kt = readFileSync(ktUrl, 'utf8');
  assert.match(kt, /excludedDates/);
  assert.match(kt, /repeatUntil/);
});
