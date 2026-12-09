import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createAppStore } from '../src/state/app-store.js';
import { syncShellChrome } from '../src/ui/shell-chrome.js';
import {
  renderSearchResultsHtml,
  renderSearchView
} from '../src/ui/search-view.js';
import { renderSettingsView } from '../src/ui/settings-view.js';
import { buildComposerHtml } from '../src/ui/todo-composer-view.js';
import { buildTopbarMeta } from '../src/ui/underlay.js';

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
    viewYear: 2026,
    viewMonth: 11,
    theme: 'white',
    masterEvents: [],
    todayEvents: [],
    monthEvents: [],
    todos: [],
    agents: [],
    integrations: [],
    ...overrides
  };
}

function makeChromeDoc() {
  const els = new Map();
  const makeEl = () => ({
    textContent: '',
    hidden: false,
    dataset: {},
    attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; },
    removeAttribute(k) { delete this.attrs[k]; },
    querySelector: () => null,
    querySelectorAll: () => []
  });
  const doc = {
    body: { dataset: {} },
    defaultView: null,
    title: '',
    querySelector: (sel) => {
      if (!els.has(sel)) {
        els.set(sel, makeEl());
      }
      return els.get(sel);
    }
  };
  return { doc, els };
}

test('sub-pages keep origin main page for back button label', () => {
  const store = createAppStore({
    clock: () => new Date(2026, 11, 7, 9, 0, 0)
  });
  store.setViewState({ page: 'month' });
  store.setViewState({ page: 'search' });
  assert.equal(store.getState().lastMainPage, 'month');
  store.setViewState({ page: 'settings' });
  assert.equal(store.getState().lastMainPage, 'month');
  store.destroy();
});

test('search removes duplicate topbar subtitle', () => {
  const meta = buildTopbarMeta(makeState({ page: 'search' }));
  assert.equal(meta.sub, '');
});

test('search highlights matches and formats chinese dates with year', () => {
  const st = makeState({
    masterEvents: [{
      event_id: 'e1',
      event_date: '2027-01-03',
      start_hhmm: '09:00',
      end_hhmm: '10:00',
      title: '年度架构评审',
      repeat_rule: 'none'
    }]
  });
  const html = renderSearchResultsHtml(st, '架构');
  assert.ok(html.includes('<mark>架构</mark>'));
  assert.ok(html.includes('>2027年1月3日</span>'));
});

test('search input uses search key hint and custom cancel icon css', () => {
  const html = renderSearchView(makeState({ page: 'search' }), '');
  assert.match(html, /enterkeyhint="search"/);
  assert.match(readCss(), /::-webkit-search-cancel-button/);
});

test('search ranks nearest upcoming items before far future', () => {
  const mk = (id, date) => ({
    event_id: id,
    event_date: date,
    start_hhmm: '09:00',
    end_hhmm: '10:00',
    title: '架构同步',
    repeat_rule: 'none'
  });
  const st = makeState({
    masterEvents: [
      mk('far', '2027-06-01'),
      mk('soon', '2026-12-08'),
      mk('past', '2025-01-01')
    ]
  });
  const html = renderSearchResultsHtml(st, '架构');
  const soonIdx = html.indexOf('2026-12-08');
  const farIdx = html.indexOf('2027-06-01');
  assert.ok(soonIdx !== -1 && farIdx !== -1 && soonIdx < farIdx);
});

test('local settings collapse cloud fold with unboxed space summary', () => {
  const html = renderSettingsView(makeState(), {});
  const heroes = html.match(/<article class="hero(?:\s[^"]*)?"/g) || [];
  assert.equal(heroes.length, 1);
  assert.match(html, /<details class="fold hero-fold" data-fold-id="cloud">/);
  assert.match(readCss(), /\.space-summary\s*\{[^}]*background:\s*transparent/);
});

test('auto theme reacts to system color scheme change events', () => {
  const { doc } = makeChromeDoc();
  let onChange = null;
  doc.defaultView = {
    matchMedia: () => ({
      matches: false,
      addEventListener: (_type, fn) => { onChange = fn; },
      removeEventListener: () => {}
    })
  };
  const state = makeState({ theme: 'auto' });
  const ui = {
    doc,
    chromeCache: {},
    menuOpen: false,
    prefs: {},
    store: { getState: () => state }
  };
  syncShellChrome(ui, state);
  assert.equal(doc.body.dataset.theme, 'white');
  assert.equal(typeof onChange, 'function');
  onChange({ matches: true });
  assert.equal(doc.body.dataset.theme, 'black');
});

test('coarse pointer hides kbd hints and narrow settings stack segs', () => {
  const css = readCss();
  assert.match(
    css,
    /@media \(pointer: coarse\)\s*\{[^}]*\.kbd-hint/
  );
  assert.match(
    css,
    /@media \(max-width: 380px\)[\s\S]*?\.settings-group \.row\.compact/
  );
});

test('todo composer avoids dead agent menu and native popups', () => {
  const html = buildComposerHtml(
    makeState({ agents: [] }),
    { expanded: true, text: '写方案', target: 'none' },
    {}
  );
  assert.match(html, /<form[^>]*novalidate/);
  assert.equal(html.includes('aria-haspopup="listbox"'), false);
});

test('quick card restores title focus ring and date chip hit area', () => {
  const css = readCss();
  assert.match(css, /\.mini-title-row:focus-within/);
  assert.match(css, /\.mini-days\s*\{[^}]*flex-wrap:\s*wrap/);
  assert.match(css, /\.mini-days button\s*\{[^}]*min-block-size:\s*32px/);
});
