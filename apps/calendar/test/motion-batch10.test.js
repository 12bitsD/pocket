import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createAppStore } from '../src/state/app-store.js';
import {
  animateRowExit,
  captureFlipRects,
  playFlipRects,
  resolvePageEnterAnim,
  shouldRunMotion
} from '../src/ui/flip-motion.js';
import { buildItemDetailHtml } from '../src/ui/item-detail-view.js';
import { renderTodoView } from '../src/ui/todo-view.js';
import { renderAgendaView } from '../src/ui/agenda-view.js';

const css = readFileSync(
  new URL('../../../packages/design-system/terminal.css', import.meta.url),
  'utf8'
);
const tokens = readFileSync(
  new URL('../../../packages/design-system/tokens.css', import.meta.url),
  'utf8'
);

function makeDoc(reduced = false, hidden = false) {
  return {
    hidden,
    visibilityState: hidden ? 'hidden' : 'visible',
    defaultView: {
      matchMedia: (q) => ({
        matches: reduced && q.includes('prefers-reduced-motion')
      })
    }
  };
}

test('shouldRunMotion respects reduced motion, hidden tab, and saving', () => {
  assert.equal(shouldRunMotion(makeDoc(), {}), true);
  assert.equal(shouldRunMotion(makeDoc(true), {}), false);
  assert.equal(shouldRunMotion(makeDoc(false, true), {}), false);
  assert.equal(
    shouldRunMotion(makeDoc(), { connectionStatus: 'SAVING' }),
    false
  );
  assert.equal(shouldRunMotion(null, {}), false);
});

test('FLIP translates moved keyed rows and fades in inserted rows', () => {
  const calls = [];
  const mkRow = (key, top) => ({
    getAttribute: (n) => (n === 'data-item-key' ? key : null),
    getBoundingClientRect: () => ({ top, left: 0 }),
    animate: (frames, opts) => {
      calls.push({ key, frames, opts });
      return { finished: Promise.resolve() };
    }
  });
  const container = {
    querySelectorAll: () => [
      mkRow('todo:a', 60), mkRow('todo:b', 100), mkRow('todo:c', 140)
    ]
  };
  const prev = new Map([
    ['todo:a', { top: 100, left: 0 }],
    ['todo:b', { top: 140, left: 0 }]
  ]);
  const played = playFlipRects(container, prev, makeDoc(), {});
  assert.equal(played, 3);
  assert.equal(calls[0].frames[0].transform, 'translate(0px, 40px)');
  assert.equal(calls[0].frames[1].transform, 'translate(0px, 0px)');
  assert.ok(calls[0].opts.duration <= 200);
  assert.equal(calls[2].frames[0].opacity, 0);

  assert.equal(
    playFlipRects(container, prev, makeDoc(true), {}),
    0
  );
  assert.equal(captureFlipRects(null).size, 0);
});

test('animateRowExit fades and slides row out before removal', async () => {
  let seen = null;
  const row = {
    animate: (frames, opts) => {
      seen = { frames, opts };
      return { finished: Promise.resolve() };
    }
  };
  await animateRowExit(row, makeDoc(), {});
  assert.equal(seen.frames[1].opacity, 0);
  assert.ok(seen.opts.duration <= 200);
});

test('resolvePageEnterAnim encodes tab direction and modal subpages', () => {
  assert.equal(resolvePageEnterAnim('agenda', 'month'), 'view-enter-next');
  assert.equal(resolvePageEnterAnim('todo', 'month'), 'view-enter-prev');
  assert.equal(resolvePageEnterAnim('agenda', 'settings'), 'view-enter-up');
  assert.equal(resolvePageEnterAnim('settings', 'agenda'), 'view-enter-down');
});

test('CSS ships check stroke draw, collapse grid, and hidden pause', () => {
  assert.match(css, /@keyframes check-draw/);
  assert.match(css, /\.todo-check\[aria-pressed="true"\] \.ui-icon/);
  assert.match(css, /stroke-dashoffset/);
  assert.match(css, /\.detail-collapse\s*\{[^}]*grid-template-rows:\s*0fr/);
  assert.match(
    css, /\.detail-collapse\.open\s*\{[^}]*grid-template-rows:\s*1fr/
  );
  const hiddenRe = new RegExp(
    'html\\[data-hidden="true"\\][^{]*\\{[^}]*animation-play-state:\\s*paused'
  );
  assert.match(css, hiddenRe);
  assert.match(css, /\.picker-wheel-item\.is-settled/);
  assert.match(tokens, /--ease-press:\s*cubic-bezier\(0\.2,\s*0,\s*0,\s*1\)/);
  assert.match(tokens, /--ease-fade:\s*ease-out/);
});

test('rows carry stable data-item-key and detail uses collapse grid', () => {
  const store = createAppStore({
    clock: () => new Date(2026, 11, 7, 9, 0, 0)
  });
  const base = store.getState();
  store.destroy();
  const st = {
    ...base,
    masterEvents: [],
    todayEvents: [{
      event_id: 'e1', title: '站会', date: '2026-12-07',
      instance_date: '2026-12-07', start_hhmm: '10:00', end_hhmm: '10:30'
    }],
    todos: [{
      todo_id: 't1', text: '写周报', assignee: 'none',
      done: false, tags: []
    }]
  };
  const ui = { composer: {}, prefs: {}, expandedItemKey: 'todo:t1' };
  const todoHtml = renderTodoView(st, ui.composer, ui.prefs, ui);
  const agendaHtml = renderAgendaView(st, undefined, 'event:e1@2026-12-07', ui);
  assert.match(todoHtml, /data-item-key="todo:t1"/);
  assert.match(agendaHtml, /data-item-key="event:e1@2026-12-07"/);

  const detail = buildItemDetailHtml('todo', st.todos[0], st, ui);
  assert.match(detail, /class="detail-collapse open"/);
  assert.match(detail, /class="detail-collapse-inner"/);
});
