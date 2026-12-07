import assert from 'node:assert/strict';
import test from 'node:test';

import { createAppStore } from '../src/state/app-store.js';
import { handleAppBack } from '../src/ui/mobile-ux.js';
import {
  buildQuickCardHtml,
  handleQuickCardClick,
  handleQuickCardSubmit,
  openQuickCard,
  stepQuickCardTime
} from '../src/ui/quick-card.js';

function makeEl() {
  return {
    hidden: false,
    inert: false,
    innerHTML: '',
    textContent: '',
    classList: { add() {}, remove() {} },
    setAttribute() {},
    removeAttribute() {},
    getAttribute: () => null,
    querySelector: () => null,
    querySelectorAll: () => []
  };
}

function makeUi(store) {
  const els = {
    '#quick-card-layer': { ...makeEl(), hidden: true },
    '#quick-card': makeEl(),
    '#toast': makeEl(),
    '#more-menu': { ...makeEl(), hidden: true },
    '#more-button': makeEl(),
    '.topbar': makeEl(),
    '#content': makeEl(),
    '#bottom-nav': makeEl()
  };
  return {
    store,
    doc: { querySelector: (sel) => els[sel] || null },
    els,
    quickCard: null,
    menuOpen: false,
    expandedItemKey: '',
    render: () => {},
    layer: els['#quick-card-layer']
  };
}

function clickDs(selector, dataset) {
  const btn = { dataset };
  return { target: { closest: (sel) => (sel === selector ? btn : null) } };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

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

test('saves one-off todo alarms on the exact displayed date', async () => {
  const store = createAppStore({
    clock: () => new Date(2026, 10, 24, 9, 0, 0)
  });
  const ui = makeUi(store);
  const submit = () => handleQuickCardSubmit(ui, { preventDefault() {} });

  openQuickCard(ui, 'todo', null);
  ui.quickCard.draft.title = '默认闹钟';
  assert.match(buildQuickCardHtml(ui), /明天 · 07:30/);
  assert.equal((await submit()).once_date, '2026-11-25');

  openQuickCard(ui, 'todo', null);
  ui.quickCard.draft.title = '后天闹钟';
  handleQuickCardClick(ui, clickDs('[data-qc-date]', { qcDate: '2' }));
  assert.match(buildQuickCardHtml(ui), /后天 · 07:30/);
  assert.match(buildQuickCardHtml(ui), /指定日期/);
  assert.equal((await submit()).once_date, '2026-11-26');

  openQuickCard(ui, 'todo', null);
  ui.quickCard.draft.title = '选日期闹钟';
  handleQuickCardClick(ui, clickDs('[data-pick-cal-day]', {
    pickerTarget: 'qc-date',
    pickCalDay: '2026-11-28'
  }));
  assert.equal((await submit()).once_date, '2026-11-28');

  openQuickCard(ui, 'todo', null);
  ui.quickCard.draft.title = '改回今天';
  ui.quickCard.draft.start = '18:30';
  handleQuickCardClick(ui, clickDs('[data-qc-repeat]', { qcRepeat: '今天' }));
  assert.match(buildQuickCardHtml(ui), /今天 · 18:30/);
  assert.equal((await submit()).once_date, '2026-11-24');
  clearTimeout(ui.toastTimer);
  store.destroy();
});

test('rolls todo stepper across midnight and rejects past alarms', async () => {
  const store = createAppStore({
    clock: () => new Date(2026, 10, 24, 23, 50, 0)
  });
  const ui = makeUi(store);
  openQuickCard(ui, 'todo', null);
  const draft = ui.quickCard.draft;
  draft.title = '跨零点';
  handleQuickCardClick(ui, clickDs('[data-qc-date]', { qcDate: '0' }));
  draft.start = '23:50';
  stepQuickCardTime(draft, 15);
  assert.equal(draft.start, '00:05');
  assert.equal(draft.date, '2026-11-25');
  assert.equal(draft.repeat, '明天');

  stepQuickCardTime(draft, -15);
  assert.equal(draft.start, '23:50');
  assert.equal(draft.date, '2026-11-24');
  assert.equal(draft.repeat, '今天');

  const before = store.getState().todos.length;
  draft.start = '08:00';
  await handleQuickCardSubmit(ui, { preventDefault() {} });
  assert.equal(store.getState().todos.length, before);
  assert.match(ui.els['#toast'].textContent, /已过/);
  assert.ok(ui.quickCard, 'card stays open when time is in the past');
  clearTimeout(ui.toastTimer);
  store.destroy();
});

test('preserves custom reminder offset until explicitly reset', async () => {
  const store = createAppStore({
    clock: () => new Date(2026, 10, 24, 9, 0, 0)
  });
  const ui = makeUi(store);
  const ev = await store.saveEvent({
    title: '自定义提前量',
    event_date: '2026-11-25',
    start_hhmm: '10:00',
    end_hhmm: '11:00',
    reminder: 'notify',
    reminder_offset_minutes: 25
  });
  const readOffset = () => store.getState().masterEvents
    .find((e) => e.event_id === ev.event_id).reminder_offset_minutes;

  openQuickCard(ui, 'event', ev.event_id);
  assert.match(buildQuickCardHtml(ui), /提前 25 分钟通知/);
  await handleQuickCardSubmit(ui, { preventDefault() {} });
  assert.equal(readOffset(), 25);

  openQuickCard(ui, 'event', ev.event_id);
  handleQuickCardClick(
    ui, clickDs('[data-qc-reminder]', { qcReminder: 'notify' })
  );
  await handleQuickCardSubmit(ui, { preventDefault() {} });
  assert.equal(readOffset(), 10);
  clearTimeout(ui.toastTimer);
  store.destroy();
});

test('disables local lock off-device and blocks locked edits', async () => {
  const store = createAppStore({
    clock: () => new Date(2026, 10, 24, 9, 0, 0)
  });
  const webUi = makeUi({
    ...store,
    getState: () => ({
      ...store.getState(),
      mode: 'cloud',
      isLocalDevice: false
    })
  });
  const submit = () => handleQuickCardSubmit(webUi, { preventDefault() {} });
  openQuickCard(webUi, 'todo', null);
  webUi.quickCard.moreOpen = true;
  const cardHtml = buildQuickCardHtml(webUi);
  assert.match(cardHtml, /class="switch-thin[^"]*"[^>]*disabled/);
  webUi.quickCard.draft.title = '网页端待办';
  webUi.quickCard.draft.locked = true;
  assert.equal((await submit()).locked, false);

  openQuickCard(webUi, 'todo', 'demo_td_1');
  webUi.quickCard.draft.title = '试图修改';
  await submit();
  assert.match(webUi.els['#toast'].textContent, /本机/);
  assert.ok(webUi.quickCard, 'locked todo cannot be edited off-device');
  clearTimeout(webUi.toastTimer);
  store.destroy();
});

test('closes more menu and isolates background via inert on open', () => {
  const store = createAppStore({
    clock: () => new Date(2026, 10, 24, 9, 0, 0)
  });
  const ui = makeUi(store);
  ui.menuOpen = true;
  openQuickCard(ui, 'event', null);
  assert.equal(ui.menuOpen, false);
  assert.equal(ui.els['.topbar'].inert, true);
  assert.equal(ui.els['#content'].inert, true);
  assert.equal(ui.els['#bottom-nav'].inert, false);

  handleAppBack(ui, () => {});
  assert.equal(ui.els['.topbar'].inert, false);
  assert.equal(ui.els['#content'].inert, false);
  store.destroy();
});
