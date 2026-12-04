import assert from 'node:assert/strict';
import test from 'node:test';

import {
  applyTitleHintsToDraft,
  buildQuickCardModel,
  clearQuickCardDraft,
  parseInlineTitleHints,
  restoreQuickCardDraft,
  saveQuickCardDraft
} from '../src/ui/quick-card-draft.js';
import { syncQuickCardDom } from '../src/ui/quick-card.js';
import { buildQuickCardHtml } from '../src/ui/quick-card-view.js';

const TODAY = '2026-12-04';

function makeState(overrides = {}) {
  return {
    mode: 'demo',
    page: 'agenda',
    todayIso: TODAY,
    selectedDate: TODAY,
    masterEvents: [],
    todos: [],
    agents: [],
    ...overrides
  };
}

function renderCard(card, state = makeState()) {
  return buildQuickCardHtml({
    quickCard: card,
    store: { getState: () => state }
  });
}

test('weekly event draft derives weekday from anchor date', () => {
  const state = makeState({
    masterEvents: [{
      event_id: 'ev_w',
      event_date: '2026-12-02',
      start_hhmm: '09:00',
      end_hhmm: '10:00',
      title: '周三同步',
      repeat_rule: 'weekly'
    }]
  });
  const card = buildQuickCardModel(state, 'event', 'ev_w');
  assert.equal(card.draft.repeat, '每周');
  assert.equal(card.draft.weeklyDow, 3);
  const html = renderCard(card, state);
  assert.ok(html.includes('data-qc-repeat="每周"'));
  assert.ok(html.indexOf('data-qc-dow="1"') < html.indexOf('data-qc-dow="0"'));
});

test('editing an existing item locks cross-type route switching', () => {
  const card = buildQuickCardModel(makeState(), 'event', 'ev_1');
  card.routeMenuOpen = true;
  const html = renderCard(card);
  assert.equal(html.includes('data-qc-route='), false);
  assert.match(html, /class="route-tag-btn[^"]*"[^>]*disabled/);
});

test('empty title disables save buttons and bottom bar is reachable', () => {
  const empty = buildQuickCardModel(makeState(), 'event', null);
  const emptyHtml = renderCard(empty);
  assert.match(emptyHtml, /class="cmd-primary mini qc-save"[^>]*disabled/);
  assert.ok(emptyHtml.includes('class="qc-bottom-bar"'));
  empty.draft.title = '周会';
  const filledHtml = renderCard(empty);
  const saves = filledHtml.match(/<button class="cmd-primary mini qc-save"/g);
  assert.equal(saves?.length, 2, 'header and bottom save buttons');
});

test('duration chips state length instead of ambiguous plus sign', () => {
  const card = buildQuickCardModel(makeState(), 'event', null);
  card.timeOpen = true;
  card.timeTarget = 'end';
  const html = renderCard(card);
  assert.equal(html.includes('>+1h<'), false);
  assert.ok(html.includes('>1小时<'));
  assert.ok(html.includes('>30分钟<'));
});

test('quick card form exposes dialog semantics', () => {
  let formAttrs = {};
  const form = {
    setAttribute(k, v) { formAttrs[k] = v; },
    querySelector: () => null,
    querySelectorAll: () => []
  };
  const layer = { hidden: true };
  const doc = {
    querySelector(sel) {
      if (sel === '#quick-card-layer') {
        return layer;
      }
      if (sel === '#quick-card') {
        return form;
      }
      return null;
    },
    querySelectorAll: () => []
  };
  const ui = {
    doc,
    quickCard: null,
    store: { getState: () => makeState() }
  };
  syncQuickCardDom(ui);
  assert.equal(formAttrs.role, 'dialog');
  assert.equal(formAttrs['aria-modal'], 'true');
});

test('inline title hints extract time, day, route and tags', () => {
  const parsed = parseInlineTitleHints(
    '明天 08:30 晨会 #工作 @me', TODAY, []
  );
  assert.equal(parsed.title, '晨会');
  assert.equal(parsed.start, '08:30');
  assert.equal(parsed.date, '2026-12-05');
  assert.equal(parsed.route, '@me');
  assert.deepEqual(parsed.tags, ['工作']);
  const base = buildQuickCardModel(makeState(), 'event', null).draft;
  base.start = '09:00';
  base.end = '11:00';
  const next = applyTitleHintsToDraft(base, parsed);
  assert.equal(base.start, '09:00', 'original draft not mutated');
  assert.equal(next.title, '晨会');
  assert.equal(next.start, '08:30');
  assert.equal(next.end, '10:30', 'preserves 2h duration');
});

test('quick card draft persists and clears in session storage', () => {
  const map = new Map();
  const storage = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); }
  };
  const draft = { title: '未完成的草稿', route: 'event', date: TODAY };
  saveQuickCardDraft(storage, 'event', draft);
  const restored = restoreQuickCardDraft(storage, 'event');
  assert.equal(restored.title, '未完成的草稿');
  clearQuickCardDraft(storage, 'event');
  assert.equal(restoreQuickCardDraft(storage, 'event'), null);
});
