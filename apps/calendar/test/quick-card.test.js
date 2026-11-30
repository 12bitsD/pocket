import assert from 'node:assert/strict';
import test from 'node:test';

import { createAppStore } from '../src/state/app-store.js';
import { handleAppBack } from '../src/ui/mobile-ux.js';
import {
  buildQuickCardHtml,
  openQuickCard,
  stepQuickCardTime
} from '../src/ui/quick-card.js';

function makeUi(store) {
  const layer = { hidden: true, innerHTML: '' };
  return {
    store,
    doc: {
      querySelector: (sel) => (sel === '#quick-card-layer' ? layer : null)
    },
    quickCard: null,
    expandedItemKey: '',
    render: () => {},
    layer
  };
}

test('opens three-row quick card without autofocus or extra fields', () => {
  const store = createAppStore({
    clock: () => new Date(2026, 10, 24, 9, 0, 0)
  });
  const ui = makeUi(store);
  openQuickCard(ui, 'event', null);
  assert.equal(ui.quickCard.kind, 'event');
  assert.equal(ui.layer.hidden, false);

  const html = buildQuickCardHtml(ui);
  assert.ok(html.includes('id="qc-title"'));
  assert.match(html, /class="cmd-primary[^"]*qc-save"/);
  const nestedBtnRe =
    /<button[^>]*mini-when-row[^>]*>(?:(?!<\/button>)[\s\S])*<button/;
  assert.equal(
    nestedBtnRe.test(html),
    false,
    'duration chip must not nest a button inside the when-row button'
  );
  assert.ok(html.includes('data-qc-action="route"'));
  assert.ok(html.includes('data-qc-action="more"'));
  assert.equal(html.includes('autofocus'), false);
  assert.equal(html.includes('name="location"'), false);
  assert.equal(html.includes('name="tags"'), false);
  assert.equal(html.includes('name="locked"'), false);

  const navCalls = [];
  assert.equal(handleAppBack(ui, (p) => navCalls.push(p)), true);
  assert.equal(ui.quickCard, null);
  assert.equal(ui.layer.hidden, true);
  assert.deepEqual(navCalls, []);
  store.destroy();
});

test('steps event time while preserving duration and clamping at 23:45', () => {
  const draft = { start: '10:00', end: '11:00' };
  stepQuickCardTime(draft, 15);
  assert.equal(draft.start, '10:15');
  assert.equal(draft.end, '11:15');

  draft.start = '22:30';
  draft.end = '23:30';
  stepQuickCardTime(draft, 30);
  assert.equal(draft.end, '23:45');
  assert.equal(draft.start, '22:45');

  stepQuickCardTime(draft, 15);
  assert.equal(draft.end, '23:45');
  assert.equal(draft.start, '22:45');
});

test('blocks cross-type conversion when editing an existing todo', () => {
  const store = createAppStore({
    clock: () => new Date(2026, 10, 24, 9, 0, 0)
  });
  const ui = makeUi(store);
  openQuickCard(ui, 'todo', 'demo_td_1');
  ui.quickCard.routeMenuOpen = true;
  const html = buildQuickCardHtml(ui);
  assert.equal(html.includes('data-qc-route="event"'), false);
  assert.ok(html.includes('data-qc-route="none"'));
  assert.ok(html.includes('data-qc-route="@me"'));

  openQuickCard(ui, 'todo', null);
  ui.quickCard.routeMenuOpen = true;
  const createHtml = buildQuickCardHtml(ui);
  assert.ok(createHtml.includes('data-qc-route="event"'));
  store.destroy();
});
