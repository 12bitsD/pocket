import assert from 'node:assert/strict';
import test from 'node:test';
import fc from 'fast-check';

import {
  annotateConflicts,
  buildEventSetParams,
  expandMasterEvents,
  matchesRepeatRule,
  toMasterEvent
} from '../../src/domain/calendar-model.js';
import {
  addDaysIso,
  dayNumberFromIso,
  isoFromDayNumber,
  minutesToHhmm,
  toMinutes
} from '../../src/domain/date-time.js';
import {
  applyQuickCardDuration,
  applyQuickCardTimePick,
  stepQuickCardEnd,
  stepQuickCardTime
} from '../../src/ui/quick-card-time.js';

const RULES = Object.freeze(['none', 'daily', 'weekdays', 'weekly']);
const MAX_END = 23 * 60 + 45;
const isoArb = fc.integer({ min: -365, max: 1200 }).map((d) => (
  addDaysIso('2026-01-15', d)
));
const minsArb = fc.integer({ min: 0, max: 1439 });
const hhmmArb = minsArb.map(minutesToHhmm);

function referenceExpand(masterEvents, startDate, endDate) {
  const out = [];
  for (const raw of masterEvents) {
    const m = toMasterEvent(raw);
    let cursor = m.event_date > startDate ? m.event_date : startDate;
    while (cursor <= endDate) {
      if (matchesRepeatRule(m.repeat_rule, m.event_date, cursor)) {
        out.push({ ...m, instance_date: cursor });
      }
      cursor = addDaysIso(cursor, 1);
    }
  }
  return out;
}

const masterArb = fc.record({
  event_id: fc.stringMatching(/^ev_[a-zA-Z0-9_]{1,10}$/),
  event_date: isoArb,
  start_hhmm: hhmmArb,
  end_hhmm: hhmmArb,
  title: fc.string({ maxLength: 20 }),
  repeat_rule: fc.constantFrom(...RULES),
  reminder_policy: fc.constantFrom('none', 'notify', 'alarm')
});

test('property: recurrence expansion equals day-by-day reference', () => {
  fc.assert(fc.property(
    fc.array(masterArb, { maxLength: 12 }),
    isoArb,
    fc.integer({ min: 0, max: 90 }),
    (masters, startIso, span) => {
      const endIso = addDaysIso(startIso, span);
      const actual = expandMasterEvents(masters, startIso, endIso);
      const expected = referenceExpand(masters, startIso, endIso);
      const key = (e) => `${e.event_id}@${e.instance_date}`;
      assert.deepEqual(actual.map(key).sort(), expected.map(key).sort());
      for (let i = 1; i < actual.length; i += 1) {
        assert.ok(actual[i - 1].instance_date <= actual[i].instance_date);
      }
      for (const inst of actual) {
        assert.ok(inst.instance_date >= startIso);
        assert.ok(inst.instance_date <= endIso);
      }
    }
  ), { numRuns: 250 });
});

function bruteConflictFlags(instances) {
  return instances.map((a) => instances.some((b) => (
    a !== b &&
    a.instance_date === b.instance_date &&
    a.start_hhmm < b.end_hhmm &&
    b.start_hhmm < a.end_hhmm
  )));
}

test('property: sweep-line conflict flags match O(N^2) pairwise oracle', () => {
  const instArb = fc.record({
    event_id: fc.stringMatching(/^e[0-9]{1,3}$/),
    instance_date: isoArb,
    start_hhmm: hhmmArb,
    end_hhmm: hhmmArb
  }).filter((e) => e.start_hhmm < e.end_hhmm);
  fc.assert(fc.property(
    fc.array(instArb, { maxLength: 30 }).map((list) => list.map((it, i) => ({
      ...it,
      event_id: `e${i}`
    }))),
    (instances) => {
      const flags = bruteConflictFlags(instances);
      const oracle = new Map(instances.map((inst, idx) => [
        inst.event_id,
        flags[idx]
      ]));
      const annotated = annotateConflicts([...instances].reverse());
      for (const item of annotated) {
        assert.equal(item.has_conflict, oracle.get(item.event_id));
      }
    }
  ), { numRuns: 250 });
});

test('proof: exhaustive day-number roundtrip across leap boundaries', () => {
  const start = dayNumberFromIso('1999-12-01');
  const end = dayNumberFromIso('2032-03-01');
  for (let day = start; day <= end; day += 1) {
    const iso = isoFromDayNumber(day);
    assert.equal(dayNumberFromIso(iso), day);
    assert.equal(addDaysIso(iso, 1), isoFromDayNumber(day + 1));
  }
});

test('proof: exhaustive start x duration keeps start < end <= 23:45', () => {
  for (let start = 0; start <= MAX_END; start += 1) {
    for (let dur = 15; dur <= 240; dur += 15) {
      const draft = { start: minutesToHhmm(start) };
      applyQuickCardDuration(draft, dur);
      assert.ok(toMinutes(draft.start) < toMinutes(draft.end));
      assert.ok(toMinutes(draft.end) <= MAX_END);
      for (const step of [-60, -15, -1, 1, 15, 60]) {
        const moved = stepQuickCardTime({ ...draft }, step);
        assert.ok(toMinutes(moved.start) < toMinutes(moved.end));
        assert.ok(toMinutes(moved.end) <= MAX_END);
        const endMoved = stepQuickCardEnd({ ...draft }, step);
        assert.ok(toMinutes(endMoved.start) < toMinutes(endMoved.end));
        assert.ok(toMinutes(endMoved.end) <= MAX_END);
      }
    }
  }
});

test('proof: exhaustive start x end picks always keep start < end', () => {
  for (let s = 0; s < 1440; s += 1) {
    for (let e = 0; e < 1440; e += 1) {
      const asStart = { start: minutesToHhmm(s), end: minutesToHhmm(e) };
      applyQuickCardTimePick(asStart, 'start', minutesToHhmm(e));
      assert.ok(toMinutes(asStart.start) < toMinutes(asStart.end));
      assert.ok(toMinutes(asStart.end) <= MAX_END);
      const asEnd = { start: minutesToHhmm(s), end: minutesToHhmm(e) };
      applyQuickCardTimePick(asEnd, 'end', minutesToHhmm(e));
      assert.ok(toMinutes(asEnd.start) < toMinutes(asEnd.end));
      assert.ok(toMinutes(asEnd.end) <= MAX_END);
    }
  }
});

test('property: quick-card time picks and event params never invert', () => {
  fc.assert(fc.property(
    minsArb,
    hhmmArb,
    hhmmArb,
    fc.constantFrom('start', 'end'),
    (pick, start, end, target) => {
      const draft = { start, end };
      applyQuickCardTimePick(draft, target, minutesToHhmm(pick));
      assert.ok(toMinutes(draft.start) < toMinutes(draft.end));
      assert.ok(toMinutes(draft.end) <= MAX_END);
      const params = buildEventSetParams(draft, null);
      assert.ok(toMinutes(params.start_hhmm) < toMinutes(params.end_hhmm));
    }
  ), { numRuns: 500 });
});
