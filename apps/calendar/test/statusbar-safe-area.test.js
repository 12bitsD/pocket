import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  buildDayItemRowsHtml,
  renderAgendaView
} from '../src/ui/agenda-view.js';
import {
  applySafeAreaVars,
  bindNativeSafeArea
} from '../src/native/safe-area.js';

const KT_ROOT = '../android/app/src/main/java/com/pocket/calendar/';
const CSS_PATH = '../../../packages/design-system/terminal.css';

function readProject(rel) {
  return readFileSync(new URL(rel, import.meta.url), 'utf8');
}

function makeFakeDoc() {
  const values = new Map();
  return {
    values,
    documentElement: {
      style: {
        setProperty: (key, val) => values.set(key, val)
      }
    }
  };
}

function countNowLines(html) {
  return (html.match(/class="now-line"/g) || []).length;
}

test('native inset bridge survives page load and covers display cutout', () => {
  const bridge = readProject(`${KT_ROOT}SystemBarInsetBridge.kt`);
  const surface = readProject(`${KT_ROOT}PocketSurfacePlugin.kt`);
  assert.match(bridge, /addWebViewListener/);
  assert.match(bridge, /onPageLoaded/);
  assert.match(bridge, /Type\.displayCutout\(\)/);
  assert.match(bridge, /'top','right','bottom','left'/);
  assert.match(bridge, /--native-inset-/);
  assert.match(surface, /fun getSafeAreaInsets\(/);
});

test('web pulls safe-area on boot and reacts to inset changes', async () => {
  const doc = makeFakeDoc();
  let listener = null;
  const win = {
    addEventListener: (name, fn) => {
      if (name === 'pocket-insets-changed') {
        listener = fn;
      }
    }
  };
  const plugin = {
    getSafeAreaInsets: async () => ({
      top: 44, right: 0, bottom: 34, left: 0
    })
  };
  await bindNativeSafeArea(doc, plugin, win);
  assert.equal(doc.values.get('--native-inset-top'), '44px');
  assert.equal(doc.values.get('--native-inset-bottom'), '34px');
  assert.equal(typeof listener, 'function');
  listener({ detail: { top: 59, right: 12, bottom: 21, left: 8 } });
  assert.equal(doc.values.get('--native-inset-top'), '59px');
  assert.equal(doc.values.get('--native-inset-right'), '12px');
  assert.equal(doc.values.get('--native-inset-bottom'), '21px');
  assert.equal(doc.values.get('--native-inset-left'), '8px');
});

test('mobile chrome and overlays use unified safe-area vars', () => {
  const css = readProject(CSS_PATH);
  assert.match(css, /--safe-left:\s*max\(/);
  assert.match(css, /--safe-right:\s*max\(/);
  const mobileBlock = css.slice(css.indexOf('@media (max-width: 560px)'));
  const chromeSection = mobileBlock.slice(0, mobileBlock.indexOf('@media'));
  assert.doesNotMatch(chromeSection, /env\(safe-area-inset/);
  assert.doesNotMatch(css, /inset-block-end: calc\(var\(--nav-h\) \+ env\(/);
});

test('now line renders at most once across untimed todos', () => {
  const renderCtx = {
    nowMs: new Date(2026, 11, 8, 14, 23).getTime(),
    ctx: { state: { todayIso: '2026-12-08' } },
    iso: '2026-12-08',
    leftLabel: ''
  };
  const html = buildDayItemRowsHtml([
    {
      event_id: 'e0', title: '复习', instance_date: '2026-12-08',
      start_hhmm: '00:00', end_hhmm: '01:00'
    },
    { todo_id: 't1', title: '搭 HBase' },
    { todo_id: 't2', title: '回收 Eval' }
  ], renderCtx);
  assert.equal(countNowLines(html), 1);
});

test('now line is unique with future hero and untimed todos', () => {
  const state = {
    page: 'agenda',
    todayIso: '2026-12-08',
    selectedDate: '2026-12-08',
    todayEvents: [{
      event_id: 'hero', title: '晚间评审', instance_date: '2026-12-08',
      event_date: '2026-12-08', start_hhmm: '16:00', end_hhmm: '17:00'
    }],
    todos: [
      { todo_id: 't1', title: 'A', assignee: 'none', once_date: '2026-12-08' },
      { todo_id: 't2', title: 'B', assignee: 'none', once_date: '2026-12-08' }
    ],
    monthEvents: []
  };
  const html = renderAgendaView(
    state,
    new Date(2026, 11, 8, 14, 23).getTime(),
    '',
    {}
  );
  assert.equal(countNowLines(html), 1);
});

test('applySafeAreaVars sanitizes negative or non-numeric inset values', () => {
  const doc = makeFakeDoc();
  applySafeAreaVars(doc, { top: -5, bottom: Number.NaN });
  assert.equal(doc.values.get('--native-inset-top'), '0px');
  assert.equal(doc.values.get('--native-inset-bottom'), '0px');
});
