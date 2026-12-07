import assert from 'node:assert/strict';
import test from 'node:test';

import { createAppStore } from '../src/state/app-store.js';
import {
  createPressRepeater,
  moveDateGridFocus,
  resolveQuickDateToken,
  shouldAcceptNavTap,
  shouldTriggerPullRefresh
} from '../src/ui/gesture-actions.js';
import { shouldAcceptAgendaSwipe } from '../src/ui/mobile-ux.js';
import { buildDatePanelHtml } from '../src/ui/picker-views.js';
import {
  buildQuickCardHtml,
  handleQuickCardClick
} from '../src/ui/quick-card.js';
import { buildQuickCardModel } from '../src/ui/quick-card-draft.js';

function makeTimers() {
  const box = { now: 0, seq: 0, tasks: new Map() };
  const schedule = (fn, ms, every) => {
    box.seq += 1;
    box.tasks.set(box.seq, { fn, at: box.now + ms, every });
    return box.seq;
  };
  const clearFn = (id) => box.tasks.delete(id);
  const runDue = (end) => {
    const due = [...box.tasks.entries()]
      .filter(([, t]) => t.at <= end)
      .sort((a, b) => a[1].at - b[1].at)[0];
    if (!due) {
      return false;
    }
    const [id, task] = due;
    box.now = task.at;
    if (task.every) {
      task.at += task.every;
    } else {
      box.tasks.delete(id);
    }
    task.fn();
    return true;
  };
  const advance = (ms) => {
    const end = box.now + ms;
    while (runDue(end)) {
      continue;
    }
    box.now = end;
  };
  return {
    setTimeoutFn: (fn, ms) => schedule(fn, ms, 0),
    setIntervalFn: (fn, ms) => schedule(fn, ms, ms),
    clearFn,
    advance
  };
}

test('press repeater delays, repeats, stops at limit, and eats click', () => {
  const timers = makeTimers();
  let val = 0;
  const rep = createPressRepeater({
    onStep: () => { val += 1; },
    canContinue: () => val < 3,
    timers: {
      setTimeout: timers.setTimeoutFn,
      setInterval: timers.setIntervalFn,
      clearTimeout: timers.clearFn,
      clearInterval: timers.clearFn
    }
  });
  rep.start();
  timers.advance(400);
  assert.equal(val, 0, 'no repeat before long-press delay');
  timers.advance(320);
  assert.equal(val, 3, 'stops automatically when canContinue is false');
  timers.advance(500);
  assert.equal(val, 3);
  let prevented = false;
  rep.handleClick({ preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true, 'trailing click after repeat is swallowed');

  rep.start();
  timers.advance(100);
  rep.stop();
  timers.advance(1000);
  assert.equal(val, 3, 'cancel before delay never repeats');
});

test('agenda swipe, pull refresh, and nav double-tap guards', () => {
  const noop = { closest: () => null };
  assert.equal(shouldAcceptAgendaSwipe(100, 40, noop, 390), true);
  assert.equal(shouldAcceptAgendaSwipe(8, 60, noop, 390), false);
  const wheel = {
    closest: (s) => (s.includes('.picker-wheel-col') ? {} : null)
  };
  assert.equal(shouldAcceptAgendaSwipe(100, 40, wheel, 390), false);

  assert.equal(shouldTriggerPullRefresh(10, 90, 0), true);
  assert.equal(shouldTriggerPullRefresh(10, 90, 24), false);
  assert.equal(shouldTriggerPullRefresh(10, 50, 0), false);

  assert.equal(shouldAcceptNavTap(1000, 1100, 'month', 'month'), false);
  assert.equal(shouldAcceptNavTap(1000, 1500, 'month', 'month'), true);
  assert.equal(shouldAcceptNavTap(1000, 1100, 'todo', 'month'), true);
});

test('quick date tokens resolve next Monday and next weekend', () => {
  const mon = '2026-12-07';
  assert.equal(resolveQuickDateToken('0', mon), '2026-12-07');
  assert.equal(resolveQuickDateToken('next-mon', mon), '2026-12-14');
  assert.equal(resolveQuickDateToken('next-mon', '2026-12-09'), '2026-12-14');
  assert.equal(resolveQuickDateToken('next-sat', mon), '2026-12-12');
  assert.equal(moveDateGridFocus('2026-12-07', 'ArrowDown'), '2026-12-14');
  assert.equal(moveDateGridFocus('2026-12-07', 'ArrowLeft'), '2026-12-06');
});

test('date panel offers year jump, weekday title, and quick footer', () => {
  const html = buildDatePanelHtml('qc-date', '2026-12-07', '2026-12-07');
  assert.match(html, /data-pick-cal-step="-12"/);
  assert.match(html, /data-pick-cal-step="12"/);
  assert.match(html, /aria-current="date"/);
  assert.match(html, /data-pick-cal-offset="1"/);
  assert.match(html, /data-pick-cal-offset="7"/);
  assert.match(html, /周一/);
});

test('quick card renders next-week chips, clear title, and save-more', () => {
  const store = createAppStore({
    clock: () => new Date(2026, 11, 7, 9, 0, 0)
  });
  const st = store.getState();
  const card = buildQuickCardModel(st, 'event', null);
  card.draft.title = '产品评审';
  const ui = {
    quickCard: card,
    store,
    doc: { querySelector: () => null },
    syncQuickCard: () => {}
  };
  const html = buildQuickCardHtml(ui);
  assert.match(html, /data-qc-date-token="next-mon"/);
  assert.match(html, /data-qc-date-token="next-sat"/);
  assert.match(html, /data-qc-action="clear-title"/);
  assert.match(html, /data-qc-action="save-more"/);

  handleQuickCardClick(ui, {
    target: {
      closest: (s) => (
        s === '[data-qc-date-token]'
          ? { dataset: { qcDateToken: 'next-mon' } }
          : null
      )
    }
  });
  assert.equal(card.draft.date, '2026-12-14');
  store.destroy();
});
