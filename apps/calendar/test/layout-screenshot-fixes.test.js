import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createAppStore } from '../src/state/app-store.js';
import { renderMonthView } from '../src/ui/agenda-month-view.js';
import { toggleItemExpansion } from '../src/ui/item-expansion.js';
import { renderTodoView } from '../src/ui/todo-view.js';

const css = readFileSync(
  new URL('../../../packages/design-system/terminal.css', import.meta.url),
  'utf8'
);

function makeState(patch = {}) {
  const store = createAppStore({
    clock: () => new Date(2026, 11, 9, 12, 41, 0)
  });
  const st = {
    ...store.getState(),
    page: 'month',
    selectedDate: '2026-12-09',
    viewYear: 2026,
    viewMonth: 11,
    ...patch
  };
  store.destroy();
  return st;
}

test('topbar stays on one row and truncates long status/subtitle', () => {
  assert.match(css, /\.topbar\s*\{[^}]*flex-wrap:\s*nowrap/);
  assert.match(css, /\.title-group\s*\{[^}]*flex:\s*1/);
  assert.match(css, /\.title-group\s*\{[^}]*overflow:\s*hidden/);
  assert.match(css, /\.title-with-date\s*\{[^}]*overflow:\s*hidden/);
  assert.match(css, /\.header-status\s*\{[^}]*max-inline-size:/);
});

test('calendar cells anchor numbers and dots on a fixed vertical slot', () => {
  assert.match(css, /\.cal-dots\s*\{[^}]*block-size:\s*12px/);
  assert.match(css, /\.cal-dots\s*\{[^}]*align-items:\s*center/);
  const cellRe = /\.week-strip \.cal-cell,\s*\.cal-grid \.cal-cell/.source +
    /:not\(\.mini-cal-cell\)\s*\{[^}]*justify-content:\s*flex-start/.source;
  assert.match(css, new RegExp(cellRe));
});

test('column head no longer pulls divider line into text', () => {
  const headRule = css.match(/\.col-head\s*\{([^}]*)\}/)?.[1] || '';
  assert.equal(/margin-block-end:\s*-/.test(headRule), false);
});

test('multi-line agenda rows align time and state dot to first line', () => {
  const btnRule = css.match(/\n\.row-ultra-btn\s*\{([^}]*)\}/)?.[1] || '';
  assert.match(btnRule, /align-items:\s*start/);
  assert.match(css, /\.row-ultra-btn \.state-dot\s*\{[^}]*margin-block-start/);
});

test('expanding item defers scroll into view until layout frame', () => {
  let queued = null;
  let scrolled = null;
  const panel = {
    getAttribute: (name) => (name === 'data-detail-id' ? 'ev1' : null),
    scrollIntoView(opts) {
      scrolled = opts;
    }
  };
  const store = createAppStore({
    clock: () => new Date(2026, 11, 9, 12, 41, 0)
  });
  const ui = {
    store,
    doc: {
      defaultView: { requestAnimationFrame: (fn) => { queued = fn; } },
      querySelectorAll: (sel) => (sel === '[data-detail-id]' ? [panel] : [])
    },
    render() {}
  };
  toggleItemExpansion(ui, 'event', 'ev1@2026-12-09');
  assert.equal(scrolled, null, 'does not scroll before frame layout');
  assert.equal(typeof queued, 'function');
  queued();
  assert.equal(scrolled?.block, 'nearest');
  assert.match(css, /\.inline-detail\s*\{[^}]*scroll-margin-block-end/);
  store.destroy();
});

test('expanded rows opt out of content-visibility and long todos wrap', () => {
  const expandedRe =
    /\.row\.ultra\.is-expanded,\s*\.todo-row\.is-expanded/.source +
    /\s*\{[^}]*content-visibility:\s*visible/.source;
  assert.match(css, new RegExp(expandedRe));
  assert.match(css, /\.todo-title\s*\{[^}]*overflow-wrap:\s*anywhere/);
  const html = renderTodoView(
    makeState({
      page: 'todo',
      todos: [{
        todo_id: 't1', text: 'https://example.com/' + 'a'.repeat(80),
        assignee: 'none', done: false, enabled: true
      }]
    }),
    { text: '', target: 'none', expanded: false },
    {},
    { expandedItemKey: 'todo:t1' }
  );
  assert.match(html, /class="todo-row is-expanded"/);
});

test('weekend highlight follows configured week start', () => {
  const monHtml = renderMonthView(makeState(), false, '', {
    prefs: { weekStart: 'mon' }
  });
  const sunHtml = renderMonthView(makeState(), false, '', {
    prefs: { weekStart: 'sun' }
  });
  const headerRe = /<div class="cal-weekdays"[^>]*>(.*?)<\/div>/;
  const monSpans = monHtml.match(headerRe)?.[1];
  const sunSpans = sunHtml.match(headerRe)?.[1];
  assert.ok(monSpans.startsWith('<span>一</span>'));
  assert.ok(monSpans.endsWith('<span class="weekend">日</span>'));
  assert.ok(sunSpans.startsWith('<span class="weekend">日</span>'));
  assert.ok(sunSpans.endsWith('<span class="weekend">六</span>'));
  assert.match(css, /\.cal-cell\.weekend/);
  const fullHtml = renderMonthView(makeState(), true, '', {
    prefs: { weekStart: 'mon' }
  });
  const outsideCell = fullHtml.match(
    /<button class="cal-cell outside[^"]*"[\s\S]*?<\/button>/
  )?.[0] || '';
  assert.match(outsideCell, /class="cal-lunar"/);
});

test('reminder choices and more menu adapt to narrow widths', () => {
  const gridRe =
    /\.seg-choices\.reminder-grid\s*\{[^}]*repeat\(auto-fit/.source +
    /, minmax\(72px, 1fr\)\)/.source;
  assert.match(css, new RegExp(gridRe));
  const menuRe =
    /\.more-menu-item > span:first-child\s*\{[^}]*text-overflow/.source +
    /:\s*ellipsis/.source;
  assert.match(css, new RegExp(menuRe));
});
