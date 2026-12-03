import assert from 'node:assert/strict';
import test from 'node:test';

import { createAppStore } from '../src/state/app-store.js';
import { buildInlineEditorHtml } from '../src/ui/inline-editors.js';
import { handleItemDetailClick } from '../src/ui/item-detail.js';
import {
  applyQuickCardTimePick,
  buildQuickCardHtml,
  handleQuickCardClick,
  openQuickCard
} from '../src/ui/quick-card.js';

const CLOCK = () => new Date(2026, 10, 24, 9, 0, 0);

function makeEl() {
  return {
    hidden: false,
    inert: false,
    innerHTML: '',
    textContent: '',
    classList: { add() {}, remove() {} },
    setAttribute() {},
    getAttribute: () => null,
    querySelector: () => null,
    querySelectorAll: () => []
  };
}

function makeUi(store) {
  const form = makeEl();
  const els = {
    '#quick-card-layer': { ...makeEl(), hidden: true },
    '#quick-card': form,
    '#toast': makeEl(),
    '#content': makeEl(),
    '.topbar': makeEl(),
    '#bottom-nav': makeEl()
  };
  return {
    store,
    doc: { querySelector: (sel) => els[sel] || null },
    els,
    form,
    quickCard: null,
    inlineEdit: null,
    expandedItemKey: '',
    render: () => {},
    layer: els['#quick-card-layer']
  };
}

function clickDs(selector, dataset) {
  const btn = { dataset };
  return {
    target: {
      closest: (sel) => (
        sel.split(',').map((s) => s.trim()).includes(selector) ? btn : null
      )
    }
  };
}

test('quick card event opens dual wheel with start and end targets', () => {
  const store = createAppStore({ clock: CLOCK });
  const ui = makeUi(store);
  openQuickCard(ui, 'event', null);
  handleQuickCardClick(ui, clickDs('[data-qc-action]', { qcAction: 'time' }));
  const html = buildQuickCardHtml(ui);

  assert.ok(html.includes('data-qc-time-target="start"'));
  assert.ok(html.includes('data-qc-time-target="end"'));
  assert.ok(html.includes('data-wheel="hour"'));
  assert.ok(html.includes('data-wheel="min"'));
  handleQuickCardClick(ui, clickDs('[data-qc-time-target]', {
    qcTimeTarget: 'end'
  }));
  assert.ok(
    buildQuickCardHtml(ui).includes('data-qc-dur="180"'),
    'end tab has +3h duration shortcut'
  );
  store.destroy();
});

test('applyQuickCardTimePick shifts start with duration and clamps end', () => {
  const draft = { start: '10:00', end: '11:00', date: '2026-11-24' };
  applyQuickCardTimePick(draft, 'start', '15:15');
  assert.equal(draft.start, '15:15');
  assert.equal(draft.end, '16:15', 'start pick preserves 1h duration');

  applyQuickCardTimePick(draft, 'end', '18:15');
  assert.equal(draft.end, '18:15');

  applyQuickCardTimePick(draft, 'end', '14:00');
  assert.equal(draft.end, '15:30', 'end never precedes start + 15m');

  applyQuickCardTimePick(draft, 'start', '23:30');
  assert.equal(draft.start, '23:30');
  assert.equal(draft.end, '23:45', 'end clamps at 23:45');
});

test('clicking wheel cells in quick card sets 3-hour exam without steppers',
  () => {
    const store = createAppStore({ clock: CLOCK });
    const ui = makeUi(store);
    openQuickCard(ui, 'event', null);
    handleQuickCardClick(ui, clickDs('[data-qc-action]', { qcAction: 'time' }));

    handleQuickCardClick(ui, clickDs('[data-pick-hour]', {
      pickerTarget: 'qc-time', pickHour: '15'
    }));
    handleQuickCardClick(ui, clickDs('[data-pick-min]', {
      pickerTarget: 'qc-time', pickMin: '15'
    }));
    assert.equal(ui.quickCard.draft.start, '15:15');

    handleQuickCardClick(ui, clickDs('[data-qc-time-target]', {
      qcTimeTarget: 'end'
    }));
    handleQuickCardClick(ui, clickDs('[data-qc-dur]', { qcDur: '180' }));
    assert.equal(ui.quickCard.draft.end, '18:15');

    handleQuickCardClick(ui, clickDs('[data-pick-min]', {
      pickerTarget: 'qc-time', pickMin: '10'
    }));
    assert.equal(ui.quickCard.draft.end, '18:10');
    store.destroy();
  });

test('todo quick card wheel picks exact hour and minute', () => {
  const store = createAppStore({ clock: CLOCK });
  const ui = makeUi(store);
  openQuickCard(ui, 'todo', null, '@me');
  handleQuickCardClick(ui, clickDs('[data-qc-action]', { qcAction: 'time' }));
  handleQuickCardClick(ui, clickDs('[data-pick-hour]', {
    pickerTarget: 'qc-time', pickHour: '21'
  }));
  handleQuickCardClick(ui, clickDs('[data-pick-min]', {
    pickerTarget: 'qc-time', pickMin: '05'
  }));
  assert.equal(ui.quickCard.draft.start, '21:05');
  store.destroy();
});

test('inline time editor renders wheel and picks event start and end', () => {
  const store = createAppStore({ clock: CLOCK });
  const ui = makeUi(store);
  const ev = store.getState().masterEvents[0];
  ui.expandedItemKey = `event:${ev.event_id}`;
  ui.inlineEdit = {
    key: `event:${ev.event_id}`,
    mode: 'time',
    wheelOpen: true,
    timeTarget: 'start',
    draft: { time_hhmm: '09:00', end_hhmm: '10:00' }
  };
  const html = buildInlineEditorHtml('event', ev, store.getState(), ui);
  assert.ok(html.includes('data-wheel="hour"'));
  assert.ok(html.includes('data-inline-target="end"'));

  handleItemDetailClick(ui, clickDs('[data-inline-target]', {
    inlineTarget: 'end'
  }));
  handleItemDetailClick(ui, clickDs('[data-pick-hour]', {
    pickerTarget: 'inline-time', pickHour: '12'
  }));
  handleItemDetailClick(ui, clickDs('[data-pick-min]', {
    pickerTarget: 'inline-time', pickMin: '30'
  }));
  assert.equal(ui.inlineEdit.draft.end_hhmm, '12:30');
  assert.equal(ui.inlineEdit.draft.time_hhmm, '09:00');
  store.destroy();
});
