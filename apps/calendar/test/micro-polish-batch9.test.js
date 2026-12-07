import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createAppStore } from '../src/state/app-store.js';
import { buildItemDetailHtml } from '../src/ui/item-detail-view.js';
import { buildQuickCardModel } from '../src/ui/quick-card-draft.js';
import { buildQuickCardHtml } from '../src/ui/quick-card-view.js';
import { shouldSkipShortcut } from '../src/ui/shortcuts.js';
import { renderTodoView } from '../src/ui/todo-view.js';
import { syncShellChrome } from '../src/ui/shell-chrome.js';

const css = readFileSync(
  new URL('../../../packages/design-system/terminal.css', import.meta.url),
  'utf8'
);
const tokens = readFileSync(
  new URL('../../../packages/design-system/tokens.css', import.meta.url),
  'utf8'
);

function ruleBody(selector) {
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const names = m[1].split(',').map((s) => s.trim());
    if (names.includes(selector)) {
      return m[2];
    }
  }
  return '';
}

function makeState(patch = {}) {
  const store = createAppStore({
    clock: () => new Date(2026, 11, 7, 9, 0, 0)
  });
  const st = { ...store.getState(), ...patch };
  store.destroy();
  return st;
}

test('touch spacing, font floors, and compositor-only detail reveal', () => {
  assert.match(ruleBody('.top-actions'), /gap:\s*8px/);
  assert.match(ruleBody('.nav-item kbd'), /font-size:\s*10\.5px/);
  assert.match(css, /\.nav-item:active \.nav-icon/);
  assert.match(ruleBody('.more-menu'), /max-inline-size:/);
  assert.match(ruleBody('body'), /overscroll-behavior:\s*none/);
  assert.match(ruleBody('.t-minus b'), /font-weight:\s*500/);
  assert.match(ruleBody('.hero-end'), /font-size:\s*11\.5px/);
  assert.match(ruleBody('.detail-meta'), /gap:\s*6px/);
  assert.match(css, /fill='%234a4338' fill-opacity='0\.085'/);
  assert.ok(tokens.includes('--sp-4: 16px'));
});

test('quick card uses h2, typed placeholder, maxlength, aria-pressed', () => {
  const st = makeState({ masterEvents: [], todos: [], agents: [] });
  const card = buildQuickCardModel(st, 'event', null);
  const html = buildQuickCardHtml({
    quickCard: card,
    store: { getState: () => st }
  });
  assert.match(html, /<h2 class="sheet-title">/);
  assert.match(html, /maxlength="200"/);
  assert.match(html, /placeholder="日程标题/);
  assert.match(html, /mini-days[\s\S]*aria-pressed="true"/);
});

test('detail tags filter todos and inline edit skips shortcuts', () => {
  const st = makeState({
    todos: [{
      todo_id: 't1', text: '写周报', assignee: 'none',
      done: false, tags: ['工作']
    }]
  });
  const html = buildItemDetailHtml('todo', st.todos[0], st, {});
  assert.match(html, /data-filter-tag="工作"/);

  const skipped = shouldSkipShortcut(
    { inlineEdit: { mode: 'time' } },
    { target: { closest: () => null } },
    { open: false }
  );
  assert.equal(skipped, true);

  const emptyHtml = renderTodoView(makeState({ todos: [] }));
  assert.match(emptyHtml, /@agent/);
});

test('back button labels target and todo nav flags missing perms', () => {
  const meTodo = {
    todo_id: 'm1', assignee: '@me', schedule_kind: 'daily',
    time_hhmm: '08:00', enabled: true
  };
  const st = makeState({
    page: 'settings',
    lastMainPage: 'month',
    nativePermissions: { exactAlarm: false, notifications: true },
    todos: [meTodo]
  });
  const navBtns = ['agenda', 'month', 'todo'].map((p) => ({
    dataset: { page: p },
    attrs: {},
    setAttribute(k, v) { this.attrs[k] = String(v); },
    removeAttribute(k) { delete this.attrs[k]; }
  }));
  const backBtn = {
    hidden: true,
    attrs: {},
    querySelector: () => ({ textContent: '' }),
    setAttribute(k, v) { this.attrs[k] = String(v); }
  };
  const els = {
    '#back-button': backBtn,
    '#bottom-nav': { querySelectorAll: () => navBtns },
    '#more-menu': { hidden: true },
    '#create-button': { setAttribute() {} },
    '#more-button': { setAttribute() {} },
    '#page-title': {},
    '#page-sub': {},
    '#header-status': { setAttribute() {} }
  };
  const ui = {
    store: { getState: () => st },
    prefs: {},
    chromeCache: {},
    doc: {
      body: { dataset: {} },
      querySelector: (s) => els[s] || null
    }
  };
  syncShellChrome(ui, st);
  assert.equal(backBtn.attrs['aria-label'], '返回月历');
  assert.equal(navBtns[2].attrs['data-perm-warn'], 'true');
});
