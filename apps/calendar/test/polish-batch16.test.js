import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createAppStore } from '../src/state/app-store.js';
import {
  formatHhmmShort,
  parseTagsPreview,
  resolveRouteSummaryText
} from '../src/ui/micro-copy.js';
import {
  isAgendaEventPast,
  renderMonthView
} from '../src/ui/agenda-month-view.js';
import { buildItemDetailHtml } from '../src/ui/item-detail-view.js';
import { buildTimeWheelHtml } from '../src/ui/picker-views.js';
import { formatWhenRowParts } from '../src/ui/quick-card-view.js';
import {
  dismissSoftKeyboard,
  isFlickSwipe
} from '../src/ui/mobile-ux.js';
import { shouldStartDialogDrag } from '../src/ui/dialog-gestures.js';
import { renderSettingsView } from '../src/ui/settings-view.js';

const css = readFileSync(
  new URL('../../../packages/design-system/terminal.css', import.meta.url),
  'utf8'
);
const tokens = readFileSync(
  new URL('../../../packages/design-system/tokens.css', import.meta.url),
  'utf8'
);

function makeState(patch = {}) {
  const store = createAppStore({
    clock: () => new Date(2026, 11, 7, 9, 0, 0)
  });
  const st = { ...store.getState(), ...patch };
  store.destroy();
  return st;
}

test('browsing non-today dates keeps rows readable and shows offline', () => {
  const ev = {
    event_id: 'e1', title: '历史会', instance_date: '2026-11-02',
    start_hhmm: '09:00', end_hhmm: '10:00'
  };
  assert.equal(isAgendaEventPast(ev, Date.now(), '2026-12-07'), false);
  const html = renderMonthView(makeState({
    mode: 'cloud', connectionStatus: 'offline',
    masterEvents: [ev], lastSyncedAt: '2026-12-07T08:00:00+08:00'
  }), true, '', { prefs: {} });
  assert.match(html, /offline-banner/);
});

test('done todos offer restore without repeated dot legend', () => {
  const td = {
    todo_id: 't1', text: '已办完', assignee: 'none',
    done: true, enabled: true, last_delivery_status: 'COMPLETED'
  };
  const html = buildItemDetailHtml('todo', td, makeState(), {});
  assert.match(html, /aria-pressed="true"/);
  assert.equal(html.includes('detail-legend'), false);
  assert.match(
    css, /\.inline-detail \.inline-actions\s*\{[^}]*flex-wrap:\s*wrap/
  );
});

test('wheel groups relative steps and truncates seconds', () => {
  const wheel = buildTimeWheelHtml(
    't', '08:15', { stepAttr: 'data-qc-step' }
  );
  assert.match(wheel, /data-pick-min="15"/);
  assert.match(wheel, /picker-step-group/);
  assert.equal(formatHhmmShort('09:30:30'), '09:30');
});

test('quick copy uses single-alarm label, once summary, tag preview', () => {
  const parts = formatWhenRowParts(
    { route: '@me', date: '2026-12-08', start: '07:30' },
    '2026-12-07'
  );
  assert.equal(parts.durText, '单次响铃');
  assert.match(
    resolveRouteSummaryText({ route: '@me', repeat: '明天', locked: true }),
    /^单次 · 明天 · 本机锁$/
  );
  assert.equal(parseTagsPreview('#工作, #生活，#学习'), '#工作 #生活 #学习');
});

test('flick swipe, dialog body pull, and keyboard dismissal', () => {
  assert.equal(isFlickSwipe(32, 4, 50), true);
  assert.equal(isFlickSwipe(20, 4, 400), false);
  assert.equal(shouldStartDialogDrag('.dialog-body', 0), true);
  assert.equal(shouldStartDialogDrag('.dialog-body', 40), false);
  assert.equal(shouldStartDialogDrag('.dialog-head', 120), true);

  let blurred = false;
  const active = { tagName: 'INPUT', blur: () => { blurred = true; } };
  dismissSoftKeyboard({ activeElement: active });
  assert.equal(blurred, true);
});

test('settings hints, mono counts, fold spacing, and token cleanup', () => {
  const html = renderSettingsView(makeState(), {});
  assert.match(html, /按 b 快速切换/);
  assert.match(css, /\.kbd-hint\s*\{[^}]*text-align:\s*center/);
  assert.match(css, /details\.fold \+ details\.fold/);
  assert.match(css, /\.mono-num\s*\{[^}]*font-weight:\s*400/);
  assert.equal(tokens.includes('--cli-bg'), false);
});
