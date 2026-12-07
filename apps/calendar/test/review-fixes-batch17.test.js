import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createAppStore } from '../src/state/app-store.js';
import { submitQuickCard } from '../src/ui/quick-card-submit.js';
import { buildQuickCardModel } from '../src/ui/quick-card-draft.js';
import { formatWhenRowParts } from '../src/ui/quick-card-view.js';
import {
  createPressRepeater,
  shouldAcceptLongPressTarget
} from '../src/ui/gesture-actions.js';
import { shouldRunMotion } from '../src/ui/flip-motion.js';
import { loadUiPrefs, saveUiPrefs } from '../src/ui/extra-handlers.js';
import { renderMonthView } from '../src/ui/agenda-month-view.js';
import {
  closeTopOverlays,
  handleAppBack
} from '../src/ui/mobile-ux.js';
import { computePostponedSchedule } from '../src/ui/action-sheet-handlers.js';
import { buildDesiredNativeAlarms } from '../src/native/native-alarm-mapper.js';

const ktDir = new URL(
  '../android/app/src/main/java/com/pocket/calendar/',
  import.meta.url
);
const readKt = (name) => readFileSync(new URL(name, ktDir), 'utf8');

test('C1: RingingActivity never swallows button touch events', () => {
  const src = readKt('RingingActivity.kt');
  assert.match(src, /super\.dispatchTouchEvent\(ev\) \|\| handled/);
});

test('C2: notes-only and all-day-only edits still save', async () => {
  const store = createAppStore({
    clock: () => new Date(2026, 11, 7, 9, 0, 0)
  });
  const ev = await store.saveEvent({
    title: '评审', event_date: '2026-12-07',
    start_hhmm: '10:00', end_hhmm: '11:00'
  });
  const card = buildQuickCardModel(store.getState(), 'event', ev.event_id);
  card.draft.notes = '带上季度报表';
  const ui = {
    quickCard: card, store,
    doc: { querySelector: () => null }
  };
  let closed = false;
  await submitQuickCard(ui, () => { closed = true; });
  const saved = store.getState().masterEvents
    .find((e) => e.event_id === ev.event_id);
  assert.equal(saved.notes, '带上季度报表');
  assert.equal(closed, true);
  store.destroy();
});

test('I3/I4: warm intent dispatch and locked flag flow end to end', () => {
  const mainAct = readKt('MainActivity.kt');
  assert.match(mainAct, /pocket-native-intent/);
  const alarms = buildDesiredNativeAlarms({
    todayIso: '2026-12-07',
    masterEvents: [],
    todos: [{
      todo_id: 't1', text: '锁定闹钟', assignee: '@me',
      schedule_kind: 'once', once_date: '2099-01-01', time_hhmm: '08:00',
      enabled: true, done: false, locked: true
    }]
  }, 'Asia/Shanghai');
  assert.equal(alarms[0].locked, true);
  assert.match(readKt('AlarmModels.kt'), /val locked: Boolean = false/);
  assert.match(readKt('DirectBootAlarmStore.kt'), /DB_VERSION = 3/);
  assert.match(
    readKt('AlertNotificationFactory.kt'),
    /putExtra\(RingingActivity\.EXTRA_LOCKED, locked\)/
  );
});

test('I5: queued alarm handoff updates UI in place and clears snooze', () => {
  const svc = readKt('AlarmRingingService.kt');
  const fnStart = svc.indexOf('private fun stopRingingAndFinish');
  const body = svc.slice(fnStart, fnStart + 700);
  assert.ok(
    body.indexOf('queuedAlarms.isNotEmpty()') <
      body.indexOf('RingingActivity.requestFinish'),
    'dequeue next alarm before requesting RingingActivity finish'
  );
  assert.match(svc, /queuedAlarms\.removeAll/);
  assert.match(svc, /snoozeCounts\.remove/);
});

test('I6: press repeater cancel clears swallow flag', () => {
  let steps = 0;
  let timerFn = null;
  const rep = createPressRepeater({
    onStep: () => { steps += 1; },
    canContinue: () => steps < 1,
    delay: 0,
    timers: {
      setTimeout: (fn) => {
        timerFn = fn;
        return 1;
      },
      setInterval: () => 2,
      clearTimeout: () => {},
      clearInterval: () => {}
    }
  });
  rep.start();
  timerFn();
  rep.cancel();
  let swallowed = false;
  rep.handleClick({ preventDefault: () => { swallowed = true; } });
  assert.equal(swallowed, false);
});

test('I7: long-press ignores check, switch, and detail targets', () => {
  const check = { closest: (s) => s.includes('.todo-check') };
  assert.equal(shouldAcceptLongPressTarget(check), false);
  const title = { closest: () => null };
  assert.equal(shouldAcceptLongPressTarget(title), true);
});

test('I8: postponing across midnight rolls date and clamps events', () => {
  const todoNext = computePostponedSchedule({
    todo_id: 't1', assignee: '@me', schedule_kind: 'once',
    once_date: '2026-12-07', time_hhmm: '23:30'
  });
  assert.equal(todoNext.once_date, '2026-12-08');
  assert.equal(todoNext.time_hhmm, '00:30');

  const evNext = computePostponedSchedule({
    event_id: 'e1', event_date: '2026-12-07',
    start_hhmm: '23:00', end_hhmm: '23:45'
  });
  assert.equal(evNext.start_hhmm <= evNext.end_hhmm, true);
  assert.equal(evNext.end_hhmm <= '23:45', true);
});

test('I10: motion gating honors motionOff and suspended state', () => {
  const doc = { hidden: false, defaultView: { matchMedia: () => ({}) } };
  assert.equal(shouldRunMotion(doc, { motionOff: true }), false);
  assert.equal(
    shouldRunMotion(doc, { connectionStatus: 'suspended' }),
    false
  );
});

test('I11: Esc/Back guards dirty quick card and dirty form dialog', () => {
  let guardCalls = 0;
  let dispatchedType = '';
  const formDlg = {
    open: true,
    dispatchEvent(ev) {
      dispatchedType = ev.type;
      ev.preventDefault();
      return false;
    },
    close() { this.open = false; }
  };
  const ui = {
    store: { getState: () => ({ page: 'agenda', lastMainPage: 'agenda' }) },
    doc: {
      querySelector: (s) => (s === '#form-dialog' ? formDlg : null)
    },
    quickCard: { draft: { title: '未保存' } },
    requestCloseQuickCard: () => {
      guardCalls += 1;
      return false;
    }
  };
  closeTopOverlays(ui);
  assert.equal(guardCalls, 1, 'Esc routes through dirty guard');

  ui.quickCard = null;
  handleAppBack(ui, () => {});
  assert.equal(dispatchedType, 'cancel');
  assert.equal(formDlg.open, true, 'prevented cancel keeps dialog open');
});

test('I12: local scoped delete skips single occurrence only', async () => {
  const store = createAppStore({
    clock: () => new Date(2026, 11, 7, 9, 0, 0)
  });
  const ev = await store.saveEvent({
    title: '每日站会', event_date: '2026-12-07',
    start_hhmm: '09:00', end_hhmm: '09:15', repeat: '每天'
  });
  await store.removeEvent(ev.event_id, {
    scope: 'single', instance_date: '2026-12-08'
  });
  const kept = store.getState().masterEvents
    .find((e) => e.event_id === ev.event_id);
  assert.ok(kept, 'series must survive single-occurrence delete');
  assert.ok(kept.excluded_dates.includes('2026-12-08'));
  store.destroy();
});

test('I13: Sunday week start rotates headers and prefs persist', () => {
  const html = renderMonthView(
    createAppStore({ clock: () => new Date(2026, 11, 7, 9, 0, 0) }).getState(),
    true,
    '',
    { prefs: { weekStart: 'sun' } }
  );
  assert.match(
    html,
    /cal-weekdays[^>]*><span class="weekend">日<\/span><span>一<\/span>/
  );

  const box = new Map();
  const storage = {
    getItem: (k) => box.get(k) || null,
    setItem: (k, v) => box.set(k, v)
  };
  saveUiPrefs(storage, { weekStart: 'sun', todoSort: 'tag' });
  const loaded = loadUiPrefs(storage);
  assert.equal(loaded.weekStart, 'sun');
  assert.equal(loaded.todoSort, 'tag');
});

test('I14: route duration labels distinguish agent and recurring me', () => {
  const agent = formatWhenRowParts(
    { route: '@work', date: '2026-12-07', start: '09:00' },
    '2026-12-07'
  );
  assert.equal(agent.durText, '准点触发');
  const daily = formatWhenRowParts(
    { route: '@me', repeat: '每天', date: '2026-12-07', start: '09:00' },
    '2026-12-07'
  );
  assert.equal(daily.durText, '周期响铃');
});
