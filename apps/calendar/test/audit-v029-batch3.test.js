import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { buildTimePanelHtml } from '../src/ui/picker-views.js';
import { buildQuickCardModel } from '../src/ui/quick-card-draft.js';
import { buildQuickCardHtml } from '../src/ui/quick-card-view.js';
import { showUndoToast } from '../src/ui/toast.js';

const TODAY = '2026-12-07';

function readCss() {
  const url = new URL(
    '../../../packages/design-system/terminal.css',
    import.meta.url
  );
  return readFileSync(url, 'utf8');
}

function makeState(overrides = {}) {
  return {
    mode: 'demo',
    page: 'agenda',
    todayIso: TODAY,
    selectedDate: TODAY,
    masterEvents: [],
    monthEvents: [],
    todos: [],
    agents: [],
    ...overrides
  };
}

function renderCard(card, state = makeState()) {
  return buildQuickCardHtml({
    quickCard: card,
    nowMs: Date.parse(`${TODAY}T20:00:00`),
    store: { getState: () => state }
  });
}

function makeToastDoc() {
  const text = { textContent: '', setAttribute: () => {} };
  const undoBtn = { hidden: true };
  const timer = { hidden: true, getAnimations: () => [] };
  const classes = new Set();
  const toast = {
    classList: {
      add: (...cs) => cs.forEach((c) => classes.add(c)),
      remove: (...cs) => cs.forEach((c) => classes.delete(c)),
      contains: (c) => classes.has(c)
    },
    querySelector: (sel) => {
      if (sel === '.toast-text') {
        return text;
      }
      if (sel === '[data-toast-undo]') {
        return undoBtn;
      }
      if (sel === '.toast-timer') {
        return timer;
      }
      return null;
    }
  };
  return {
    text,
    undoBtn,
    doc: {
      querySelector: (sel) => (sel === '#toast' ? toast : null)
    }
  };
}

test('month toolbar aligns arrows and stretches wide split panes', () => {
  const css = readCss();
  const toolbarRe =
    /\.cal-toolbar \.inline-actions\s*\{[^}]*align-items:\s*center/;
  assert.match(css, toolbarRe);
  const wideRe = /@media \(min-width: 768px\)\s*\{[\s\S]*?\n\}/;
  const wide = wideRe.exec(css)?.[0] || '';
  assert.match(wide, /\.month-split\s*\{[^}]*align-items:\s*stretch/);
  assert.match(wide, /\[data-toggle-month-mode\]\s*\{[^}]*display:\s*none/);
});

test('wheel chips keep 44px width and done button is quiet', () => {
  const css = readCss();
  assert.match(
    css,
    /\.picker-presets \.picker-preset-btn\s*\{[^}]*min-inline-size:\s*44px/
  );
  const html = buildTimePanelHtml('qc-time', '08:00');
  const doneRe = /data-picker-done="qc-time"/;
  const btn = new RegExp(`<button class="([^"]+)"[^>]*${doneRe.source}`);
  const cls = btn.exec(html)?.[1] || '';
  assert.ok(cls.includes('cmd-quiet'));
  assert.equal(cls.includes('cmd-primary'), false);
});

test('end duration chips disable options exceeding 23:45', () => {
  const card = buildQuickCardModel(makeState(), 'event', null);
  card.timeOpen = true;
  card.timeTarget = 'end';
  card.draft.start = '22:45';
  card.draft.end = '23:45';
  const html = renderCard(card);
  assert.match(html, /data-qc-dur="30"(?![^>]*disabled)/);
  const overRe =
    /data-qc-dur="180"[^>]*disabled|disabled[^>]*data-qc-dur="180"/;
  assert.match(html, overRe);
});

test('quick card date panel marks days with existing schedules', () => {
  const st = makeState({
    masterEvents: [{
      event_id: 'e1',
      event_date: '2026-12-15',
      start_hhmm: '09:00',
      end_hhmm: '10:00',
      title: '评审',
      repeat_rule: 'none'
    }]
  });
  const card = buildQuickCardModel(st, 'event', null);
  card.calendarOpen = true;
  const html = renderCard(card, st);
  const cellRe = /data-pick-cal-day="2026-12-15"[\s\S]*?<\/button>/;
  const cell = cellRe.exec(html)?.[0] || '';
  assert.match(cell, /cal-dots/);
});

test('toast moves above expanded todo composer', () => {
  const css = readCss();
  assert.match(
    css,
    /body:has\(#quick-todo-form:not\(\.collapsed\)\) \.toast/
  );
});

test('confirming undo runs restore and shows restored feedback', async () => {
  const { doc, text } = makeToastDoc();
  const ui = { doc, undoStack: [] };
  let restored = 0;
  showUndoToast(ui, '已删除 1 项', async () => { restored += 1; });
  assert.equal(typeof ui.undoAction, 'function');
  await ui.undoAction();
  assert.equal(restored, 1);
  assert.equal(text.textContent, '已恢复');
});

test('segmented thumbs use ink fill and disabled save uses well', () => {
  const css = readCss();
  assert.match(
    css,
    /\.qc-more \.seg-tray button\.on\s*\{[^}]*background:\s*var\(--ink\)/
  );
  assert.match(
    css,
    /\.qc-time-targets button\.on\s*\{[^}]*background:\s*var\(--ink\)/
  );
  assert.match(
    css,
    /\.route-seg-btn\.on\s*\{[^}]*background:\s*var\(--ink\)/
  );
  assert.match(
    css,
    /\.cmd-primary:disabled\s*\{[^}]*background:\s*var\(--well\)/
  );
});
