import assert from 'node:assert/strict';
import test from 'node:test';

import { buildEventSetParams } from '../src/domain/calendar-model.js';
import {
  buildIcsExport,
  findNextFreeSlot
} from '../src/domain/schedule-tools.js';
import {
  cleanInlineTokens,
  parseInlineTokens
} from '../src/domain/todo-model.js';
import { computePostponedSchedule } from '../src/ui/action-sheet-handlers.js';
import { resolveHeroSlot } from '../src/ui/agenda-hero.js';
import { renderMonthView } from '../src/ui/agenda-month-view.js';
import {
  findAdjacentEvents,
  parseSearchGotoTarget
} from '../src/ui/power-actions.js';
import { buildMoreMenuHtml } from '../src/ui/underlay.js';

test('adjacent events resolve on non-today month dates', () => {
  const state = {
    todayEvents: [],
    monthEvents: [
      {
        event_id: 'a', instance_date: '2026-12-10',
        start_hhmm: '08:00', end_hhmm: '09:00'
      },
      {
        event_id: 'b', instance_date: '2026-12-10',
        start_hhmm: '10:00', end_hhmm: '11:00'
      },
      {
        event_id: 'c', instance_date: '2026-12-10',
        start_hhmm: '14:00', end_hhmm: '15:00'
      }
    ]
  };
  const adj = findAdjacentEvents(state, state.monthEvents[1]);
  assert.equal(adj.prev?.event_id, 'a');
  assert.equal(adj.next?.event_id, 'c');
});

test('postpone guards recurring todos and preserves all-day events', () => {
  const recurring = computePostponedSchedule({
    todo_id: 't1', assignee: '@me', schedule_kind: 'daily',
    time_hhmm: '08:00', once_date: null
  });
  assert.equal(recurring, null);

  const allDay = computePostponedSchedule({
    event_id: 'e1', event_date: '2026-12-09', all_day: true,
    start_hhmm: '00:00', end_hhmm: '23:59'
  });
  assert.equal(allDay.all_day, true);
  assert.equal(allDay.event_date, '2026-12-10');
});

test('hero prefers timed upcoming event over all-day banner', () => {
  const now = new Date(2026, 11, 9, 9, 0).getTime();
  const list = [
    {
      event_id: 'allday', instance_date: '2026-12-09',
      all_day: true, start_hhmm: '00:00', end_hhmm: '23:59'
    },
    {
      event_id: 'meeting', instance_date: '2026-12-09',
      all_day: false, start_hhmm: '14:00', end_hhmm: '15:00'
    }
  ];
  const slot = resolveHeroSlot(list, now);
  assert.equal(slot.next?.event_id, 'meeting');
});

test('free-slot finder ignores all-day events and past fallback today', () => {
  const nowMs = new Date(2026, 11, 9, 12, 0).getTime();
  const events = [{
    instance_date: '2026-12-09', all_day: true,
    start_hhmm: '00:00', end_hhmm: '23:59'
  }];
  const slot = findNextFreeSlot(events, '2026-12-09', 30, nowMs);
  assert.deepEqual(slot, { start: '12:00', end: '12:30' });

  const fullRest = [{
    instance_date: '2026-12-09', start_hhmm: '08:00', end_hhmm: '23:45'
  }];
  assert.equal(findNextFreeSlot(fullRest, '2026-12-09', 30, nowMs), null);
});

test('more menu retreated count matches todo list predicate', () => {
  const state = {
    page: 'todo',
    theme: 'white',
    todos: [{
      todo_id: 'm1', text: '错过的闹钟', assignee: '@me',
      schedule_kind: 'once', once_date: '2026-12-09', time_hhmm: '07:00',
      done: false, enabled: true, alarm_status: 'MISSED', tags: []
    }]
  };
  const menu = buildMoreMenuHtml(state, {});
  assert.match(menu, /已完成或暂停 \(0\)/);
});

test('inline handles match case-insensitively and ignore seconds', () => {
  const parsed = parseInlineTokens('@ME 07:30 起床', []);
  assert.equal(parsed.target, '@me');
  assert.equal(cleanInlineTokens('@ME 07:30 起床', []), '起床');
  const ts = parseInlineTokens('日志时间 12:30:45 保留', []);
  assert.equal(ts.time, null);
  assert.equal(cleanInlineTokens('日志时间 12:30:45 保留', []),
    '日志时间 12:30:45 保留');
});

test('invalid late-night event windows self-heal to >=15m before 23:45', () => {
  const params = buildEventSetParams({
    title: '异常草稿', event_date: '2026-12-09',
    start_hhmm: '23:50', end_hhmm: '23:10'
  }, null);
  assert.ok(params.start_hhmm < params.end_hhmm);
  assert.ok(params.end_hhmm <= '23:45');
});

test('ICS export includes timezone, notes, exdate, until and all-day', () => {
  const ics = buildIcsExport([
    {
      event_id: 'e1', title: '出差', event_date: '2026-12-10',
      all_day: true, notes: '带身份证', repeat_rule: 'none'
    },
    {
      event_id: 'e2', title: '晨会', event_date: '2026-12-07',
      start_hhmm: '09:00', end_hhmm: '09:30', repeat_rule: 'daily',
      repeat_until: '2026-12-31', excluded_dates: ['2026-12-09']
    }
  ]);
  assert.match(ics, /BEGIN:VTIMEZONE/);
  assert.match(ics, /DTSTART;VALUE=DATE:20261210/);
  assert.match(ics, /DTEND;VALUE=DATE:20261211/);
  assert.match(ics, /DESCRIPTION:带身份证/);
  assert.match(ics, /DTSTART;TZID=Asia\/Shanghai:20261207T090000/);
  assert.match(ics, /UNTIL=20261231T155959Z/);
  assert.match(ics, /EXDATE;VALUE=DATE:20261209/);
  for (const line of ics.split('\r\n')) {
    assert.ok(Buffer.byteLength(line, 'utf8') <= 75);
  }
});

test('search goto preserves colons inside ids', () => {
  const hit = parseSearchGotoTarget('event:agent:ev:1:2026-12-09');
  assert.deepEqual(hit, {
    kind: 'event', id: 'agent:ev:1', dateIso: '2026-12-09'
  });
});

test('day total hours merges overlapping intervals', () => {
  const html = renderMonthView({
    page: 'month',
    selectedDate: '2026-12-09',
    todayIso: '2026-12-09',
    viewYear: 2026,
    viewMonth: 11,
    todos: [],
    monthEvents: [
      {
        event_id: 'a', instance_date: '2026-12-09',
        start_hhmm: '12:30', end_hhmm: '14:30'
      },
      {
        event_id: 'b', instance_date: '2026-12-09',
        start_hhmm: '14:00', end_hhmm: '15:00'
      },
      {
        event_id: 'c', instance_date: '2026-12-09',
        start_hhmm: '19:30', end_hhmm: '20:00'
      }
    ]
  }, false, '', { prefs: {} });
  assert.match(html, /3 项 · 3h/);
});
