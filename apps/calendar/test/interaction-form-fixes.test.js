import assert from 'node:assert/strict';
import test from 'node:test';

import { createAppStore } from '../src/state/app-store.js';
import {
  ensureComposerFutureSlot,
  handleContentSubmit
} from '../src/ui/composer-handlers.js';
import { handleDialogInput } from '../src/ui/dialog-handlers.js';
import { buildInitialUiState } from '../src/ui/extra-handlers.js';
import { buildReminderEditorHtml } from '../src/ui/inline-editors.js';
import {
  computeInlineTimeStep
} from '../src/ui/inline-time-editor.js';
import { syncTimeWheelVisuals } from '../src/ui/picker-views.js';
import { handleTimeWheelKeyDown } from '../src/ui/pickers.js';
import { buildOptionsFooterHtml } from '../src/ui/quick-card-more.js';
import { runSafely, shouldAcceptMonthSwipe } from '../src/ui/mobile-ux.js';

test('inline title form submit prevents full page reload', async () => {
  const store = createAppStore({
    clock: () => new Date(2026, 11, 9, 12, 41)
  });
  const ev = await store.saveEvent({
    title: '旧标题', event_date: '2026-12-09',
    start_hhmm: '14:00', end_hhmm: '15:00'
  });
  let prevented = false;
  const ui = {
    store,
    expandedItemKey: `event:${ev.event_id}`,
    inlineEdit: { key: `event:${ev.event_id}`, mode: 'title', draft: {} },
    doc: {
      querySelector: (s) => (s === '#inline-title-input'
        ? { value: '新标题' }
        : null)
    }
  };
  handleContentSubmit(ui, {
    target: {
      hasAttribute: (a) => a === 'data-inline-title-form',
      querySelector: () => null
    },
    preventDefault() { prevented = true; }
  });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(prevented, true);
  assert.equal(store.getState().masterEvents[0].title, '新标题');
  store.destroy();
});

test('composer rolls stale default today slot into the future', () => {
  const store = createAppStore({
    clock: () => new Date(2026, 11, 9, 9, 0)
  });
  const ui = buildInitialUiState(null, store);
  assert.equal(ui.composer.schedule, '今天');
  assert.equal(ui.composer.date, store.getState().todayIso);

  ui.composer.time = '08:10';
  ui.composer.timeTouched = false;
  const now = new Date(2026, 11, 9, 12, 41);
  assert.equal(ensureComposerFutureSlot(ui, now), true);
  assert.ok(ui.composer.time > '12:41');
  assert.equal(ui.composer.date, store.getState().todayIso);

  ensureComposerFutureSlot(ui, new Date(2026, 11, 9, 23, 50));
  assert.equal(ui.composer.schedule, '明天');
  assert.equal(ui.composer.date, '2026-12-10');
  store.destroy();
});

test('inline once-time step never wraps backward into past same-day', () => {
  const draft = {
    time_hhmm: '00:10', once_date: '2026-12-09', todayIso: '2026-12-09'
  };
  const patch = computeInlineTimeStep(draft, -15);
  assert.equal(patch.time_hhmm, '00:00');
  assert.equal(patch.once_date, '2026-12-09');
  const forward = computeInlineTimeStep({ ...draft, time_hhmm: '23:50' }, 15);
  assert.equal(forward.once_date, '2026-12-10');
  assert.equal(forward.time_hhmm, '00:05');
});

test('reminder editor highlights alarm offset and quick card shows chips',
  () => {
    const html = buildReminderEditorHtml('alarm', 15);
    assert.match(html, /data-reminder-offset="15"\s+aria-pressed="true"/);
    assert.match(html, /data-reminder-offset="0"\s+aria-pressed="false"/);
    const more = buildOptionsFooterHtml({
      moreOpen: true,
      draft: {
        route: 'event', reminder: 'alarm', reminderOffset: 15,
        repeat: '不重复', location: '', notes: ''
      }
    }, { agents: [] });
    assert.match(more, /data-qc-reminder-offset="15"/);
  });

test('runSafely preserves originally disabled state of trigger', async () => {
  const attrs = {};
  const btn = {
    disabled: true,
    setAttribute: (k, v) => { attrs[k] = v; },
    removeAttribute: (k) => { delete attrs[k]; },
    getAttribute: (k) => attrs[k] ?? null
  };
  const ui = { doc: { querySelector: () => null } };
  await runSafely(ui, Promise.resolve(1), '', { trigger: btn });
  assert.equal(btn.disabled, true, 'stays disabled after busy cycle');
});

test('wheel keyboard snaps off-grid minutes to 5m marks', () => {
  const col = { dataset: { wheel: 'min' } };
  const target = {
    closest: (sel) => {
      if (sel === '[data-wheel]') {
        return col;
      }
      return sel === '[data-pick-min]'
        ? { dataset: { pickerTarget: 't1' } }
        : null;
    }
  };
  let next = '';
  handleTimeWheelKeyDown(null, {
    key: 'ArrowDown', target, preventDefault() {}
  }, () => '08:03', (_tid, val) => { next = val; });
  assert.equal(next, '08:05');
});

test('minute wheel removes stale custom minute marks', () => {
  const stale = {
    dataset: { pickMin: '03' },
    removed: false,
    remove() { this.removed = true; }
  };
  const keep = {
    dataset: { pickMin: '05' },
    removed: false,
    remove() { this.removed = true; }
  };
  const minCol = {
    querySelectorAll: (s) => (s === '[data-custom-min]' ? [stale, keep] : []),
    querySelector: () => ({})
  };
  syncTimeWheelVisuals({
    querySelector: (s) => (s.includes('[data-wheel="min"]') ? minCol : null),
    querySelectorAll: () => []
  }, 't1', '08:05');
  assert.equal(stale.removed, true);
  assert.equal(keep.removed, false);
});

test('agent handle input allows clearing and skips IME composition', () => {
  const el = { id: 'ag-id', value: '', selectionStart: 0 };
  handleDialogInput({}, { target: el, isComposing: false });
  assert.equal(el.value, '');
  el.value = '@Work';
  handleDialogInput({}, { target: el, isComposing: true });
  assert.equal(el.value, '@Work', 'composition untouched');
  handleDialogInput({}, { target: el, isComposing: false });
  assert.equal(el.value, '@work');
});

test('month swipe guard rejects edge and wheel targets', () => {
  assert.equal(shouldAcceptMonthSwipe(5, 80, null, 390), false);
  const blocked = shouldAcceptMonthSwipe(
    100, 200, { closest: () => ({}) }, 390
  );
  assert.equal(blocked, false);
  const ok = shouldAcceptMonthSwipe(100, 200, { closest: () => null }, 390);
  assert.equal(ok, true);
});
