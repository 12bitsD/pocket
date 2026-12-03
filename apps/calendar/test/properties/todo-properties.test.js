import assert from 'node:assert/strict';
import test from 'node:test';
import fc from 'fast-check';

import { buildEventSetParams } from '../../src/domain/calendar-model.js';
import {
  addDaysIso,
  localDateTimeMs,
  minutesToHhmm,
  toMinutes
} from '../../src/domain/date-time.js';
import {
  buildTodoSetParams,
  cleanInlineTokens,
  normalizeTodoTags,
  parseInlineSchedule,
  parseInlineTokens
} from '../../src/domain/todo-model.js';
import {
  confirmInlineAlarm,
  defaultAlarmDraft
} from '../../src/ui/item-detail.js';
import { stepQuickCardTime } from '../../src/ui/quick-card-time.js';

const TODAY = '2026-11-24';
const NOW_MS = localDateTimeMs(TODAY, '08:00');

function makeAlarmHarness(nowMs) {
  const calls = [];
  const ui = {
    store: {
      now: () => nowMs,
      saveTodo: (params) => {
        calls.push(params);
        return Promise.resolve({ ...params, revision: 2 });
      }
    },
    expandedItemKey: 'todo:t1',
    inlineEdit: {},
    doc: { querySelector: () => null }
  };
  return { ui, calls };
}

const todoArb = fc.record({
  todo_id: fc.stringMatching(/^td_[a-z0-9]{1,8}$/),
  text: fc.string({ minLength: 1, maxLength: 30 }),
  assignee: fc.constantFrom('none', '@me', '@work-agent'),
  done: fc.boolean(),
  enabled: fc.boolean(),
  tags: fc.array(fc.stringMatching(/^#?[a-z一-龥]{1,6}$/), { maxLength: 5 })
});

test('property: any done/disabled todo becomes active @me alarm', async () => {
  await fc.assert(fc.asyncProperty(todoArb, async (item) => {
    const { ui, calls } = makeAlarmHarness(NOW_MS);
    const draft = {
      schedule: '指定日期',
      once_date: TODAY,
      time_hhmm: '09:30'
    };
    const ok = await confirmInlineAlarm(ui, item, draft, null);
    assert.equal(ok, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].todo_id, item.todo_id);
    assert.equal(calls[0].assignee, '@me');
    assert.equal(calls[0].done, false);
    assert.equal(calls[0].enabled, true);
    assert.equal(calls[0].skip_next, false);
  }), { numRuns: 200 });
});

test('property: default alarm draft is always in the future', () => {
  fc.assert(fc.property(
    fc.integer({ min: 0, max: 1439 }),
    (minuteOfDay) => {
      const nowMs = localDateTimeMs(TODAY, minutesToHhmm(minuteOfDay));
      const draft = defaultAlarmDraft(nowMs, TODAY);
      const fireMs = localDateTimeMs(draft.once_date, draft.time_hhmm);
      assert.ok(fireMs > nowMs);
      if (minuteOfDay <= 1415) {
        assert.equal(draft.once_date, TODAY);
        assert.ok(toMinutes(draft.time_hhmm) >= minuteOfDay + 15);
      } else {
        assert.equal(draft.once_date, addDaysIso(TODAY, 1));
      }
    }
  ), { numRuns: 300 });
});

test('proof: past local alarm submissions are always rejected', async () => {
  for (let mins = 0; mins <= 480; mins += 5) {
    const { ui, calls } = makeAlarmHarness(NOW_MS);
    const draft = {
      schedule: '指定日期',
      once_date: TODAY,
      time_hhmm: minutesToHhmm(mins)
    };
    const ok = await confirmInlineAlarm(
      ui, { todo_id: 'td_past', done: false }, draft, null
    );
    assert.equal(ok, false);
    assert.equal(calls.length, 0);
  }
});

test('property: once-time stepping across midnight advances date', () => {
  fc.assert(fc.property(
    fc.integer({ min: 0, max: 1439 }),
    fc.integer({ min: -90, max: 90 }),
    (startMins, delta) => {
      const draft = {
        start: minutesToHhmm(startMins),
        date: TODAY,
        todayIso: TODAY,
        repeat: '今天',
        route: '@me'
      };
      stepQuickCardTime(draft, delta);
      const nextDay = addDaysIso(TODAY, Math.floor((startMins + delta) / 1440));
      const expectedMins = (((startMins + delta) % 1440) + 1440) % 1440;
      if (nextDay < TODAY) {
        assert.equal(draft.start, '00:00');
        return;
      }
      assert.equal(draft.date, nextDay);
      assert.equal(draft.start, minutesToHhmm(expectedMins));
    }
  ), { numRuns: 400 });
});

test('property: explicit reminder offsets are preserved and clamped', () => {
  fc.assert(fc.property(
    fc.oneof(fc.integer({ min: -50, max: 1500 }), fc.constant('10', 25)),
    fc.constantFrom('none', 'notify', 'alarm'),
    (offset, policy) => {
      const params = buildEventSetParams({
        start_hhmm: '10:00',
        end_hhmm: '11:00',
        reminder_policy: policy,
        reminder_offset_minutes: offset
      }, null);
      const expected = Math.max(0, Math.min(1440, Math.trunc(Number(offset))));
      assert.equal(params.reminder_offset_minutes, expected);
    }
  ), { numRuns: 300 });
});

test('property: inline parser never confuses emails or handle prefixes', () => {
  fc.assert(fc.property(
    fc.string({ maxLength: 16 }),
    fc.integer({ min: 0, max: 23 }),
    fc.integer({ min: 0, max: 59 }),
    (prefix, hh, mm) => {
      const cleanPrefix = prefix.replace(/@/g, '');
      const raw = `${cleanPrefix} ops@meta.com @meeting ${hh}:${String(mm).padStart(2, '0')}`;
      const parsed = parseInlineTokens(raw, ['@meeting-agent']);
      assert.notEqual(parsed.target, '@me');
      if (parsed.time) {
        assert.ok(toMinutes(parsed.time) >= 0 && toMinutes(parsed.time) < 1440);
      }
      const sched = parseInlineSchedule('整理日报 每周三 18:00');
      assert.deepEqual(sched, { schedule: '每周', weeklyDow: 3 });
      assert.equal(
        cleanInlineTokens('整理日报 @meeting-agent 每周三 18:00 #工作', [
          '@meeting-agent'
        ]),
        '整理日报'
      );
    }
  ), { numRuns: 300 });
});

test('property: tag normalization is idempotent and bounded', () => {
  fc.assert(fc.property(
    fc.array(fc.string({ maxLength: 32 }), { maxLength: 20 }),
    (rawTags) => {
      const tags = normalizeTodoTags(rawTags);
      assert.ok(tags.length <= 8);
      assert.equal(new Set(tags).size, tags.length);
      for (const tag of tags) {
        assert.ok(tag.length > 0 && tag.length <= 24 && !tag.startsWith('#'));
      }
      assert.deepEqual(normalizeTodoTags(tags), tags);
      const draft = { text: 'x', assignee: 'none', tags: rawTags };
      const params = buildTodoSetParams(draft, null, { todayIso: TODAY });
      assert.deepEqual(params.tags, tags);
    }
  ), { numRuns: 300 });
});
