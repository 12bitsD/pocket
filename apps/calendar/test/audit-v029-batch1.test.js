import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { renderAgendaView } from '../src/ui/agenda-view.js';
import { renderMonthView } from '../src/ui/agenda-month-view.js';
import { buildItemDetailHtml } from '../src/ui/item-detail-view.js';
import {
  buildQuickCardModel,
  restoreQuickCardDraft,
  saveQuickCardDraft
} from '../src/ui/quick-card-draft.js';
import {
  closeQuickCardWithGuard,
  handleQuickCardClick
} from '../src/ui/quick-card.js';
import { buildQuickCardHtml } from '../src/ui/quick-card-view.js';
import { renderSettingsView } from '../src/ui/settings-view.js';

const TODAY = '2026-12-07';
const TOMORROW = '2026-12-08';
const NOON = Date.parse(`${TODAY}T12:00:00`);
const NIGHT = Date.parse(`${TODAY}T22:45:00`);

function readProject(rel) {
  return readFileSync(new URL(rel, import.meta.url), 'utf8');
}

function readKt(name) {
  const root = '../android/app/src/main/java/com/pocket/calendar/';
  return readProject(`${root}${name}`);
}

function makeEvent(spec) {
  const { id, date = TODAY, start, end, ...rest } = spec;
  return {
    event_id: id,
    event_date: date,
    instance_date: date,
    start_hhmm: start,
    end_hhmm: end,
    title: `会议 ${id}`,
    repeat_rule: 'none',
    reminder_policy: 'none',
    all_day: false,
    ...rest
  };
}

function makeMeTodo(id, date, time, overrides = {}) {
  return {
    todo_id: id,
    text: `唤醒 ${id}`,
    assignee: '@me',
    schedule_kind: 'once',
    once_date: date,
    time_hhmm: time,
    enabled: true,
    done: false,
    ...overrides
  };
}

function makeState(overrides = {}) {
  return {
    mode: 'demo',
    page: 'agenda',
    todayIso: TODAY,
    selectedDate: TODAY,
    viewYear: 2026,
    viewMonth: 11,
    masterEvents: [],
    todayEvents: [],
    monthEvents: [],
    todos: [],
    agents: [],
    integrations: [],
    ...overrides
  };
}

function renderCard(card, state = makeState(), nowMs = NIGHT) {
  return buildQuickCardHtml({
    quickCard: card,
    nowMs,
    store: { getState: () => state }
  });
}

function clickQc(card, attr, value, state = makeState()) {
  const ui = {
    quickCard: card,
    doc: { querySelector: () => null },
    store: { getState: () => state },
    syncQuickCard: () => {}
  };
  const dataKey = `qc${attr[0].toUpperCase()}${attr.slice(1)}`;
  const btn = { dataset: { [dataKey]: value }, closest: () => null };
  const target = {
    closest: (sel) => (sel === `[data-qc-${attr}]` ? btn : null)
  };
  const handled = handleQuickCardClick(ui, { target });
  return { handled, ui };
}

test('all-ended banner counts events and active @me todos', () => {
  const st = makeState({
    todayEvents: [
      makeEvent({ id: 'e1', start: '09:30', end: '10:15' }),
      makeEvent({ id: 'e2', start: '14:00', end: '15:30' })
    ],
    todos: [makeMeTodo('t1', TODAY, '07:30')]
  });
  const html = renderAgendaView(st, NIGHT, '', {});
  assert.ok(html.includes('今日日程已全部结束 · 共 3 项'));
});

test('tomorrow preview picks earliest across events and @me todos', () => {
  const pastToday = [makeEvent({ id: 'e0', start: '08:00', end: '09:00' })];
  const st = makeState({
    todayEvents: pastToday,
    monthEvents: [
      makeEvent({
        id: 'e1', date: TOMORROW, start: '09:30', end: '10:15',
        title: '周晨会'
      })
    ],
    todos: [makeMeTodo('t1', TOMORROW, '07:30', { text: '早起洗漱' })]
  });
  const html = renderAgendaView(st, NIGHT, '', {});
  assert.ok(html.includes('明早首场 07:30 早起洗漱'));
  assert.equal(html.includes('明早首场 09:30'), false);

  const allDay = makeState({
    todayEvents: pastToday,
    monthEvents: [
      makeEvent({
        id: 'ad', date: TOMORROW, start: '00:00', end: '23:59',
        title: '出差日', all_day: true
      })
    ]
  });
  const allDayHtml = renderAgendaView(allDay, NIGHT, '', {});
  assert.equal(allDayHtml.includes('00:00'), false);
  assert.ok(allDayHtml.includes('出差日'));
});

test('tomorrow section drops redundant day tags and unicode chevron', () => {
  const st = makeState({
    monthEvents: [
      makeEvent({ id: 'e1', date: TOMORROW, start: '09:30', end: '10:15' }),
      makeEvent({ id: 'e2', date: TOMORROW, start: '11:00', end: '12:00' }),
      makeEvent({ id: 'e3', date: TOMORROW, start: '14:00', end: '15:00' }),
      makeEvent({ id: 'e4', date: TOMORROW, start: '16:00', end: '17:00' })
    ]
  });
  const html = renderAgendaView(st, NOON, '', {});
  assert.ok(html.includes('明天 · 12月8日 周二'));
  assert.equal(html.includes('row-day-tag'), false);
  assert.equal(html.includes('>›<'), false);
  assert.match(html, /查看明天全部 4 项[\s\S]*?<svg/);
});

test('past gaps hidden and timed todos are zero-duration points', () => {
  const st = makeState({
    todayEvents: [makeEvent({ id: 'e1', start: '09:30', end: '10:15' })],
    todos: [makeMeTodo('t1', TODAY, '07:30')]
  });
  const morning = renderAgendaView(
    st, Date.parse(`${TODAY}T08:00:00`), '', {}
  );
  assert.ok(morning.includes('空档 2h'));

  const night = renderAgendaView(st, NIGHT, '', {});
  assert.equal(night.includes('空档'), false);
});

test('inline event detail keeps single edit entry without legend', () => {
  const ev = makeEvent({
    id: 'e1', start: '09:30', end: '10:15',
    reminder_policy: 'alarm', alarm_status: 'QUEUED'
  });
  const html = buildItemDetailHtml('event', ev, makeState(), {});
  assert.ok(html.includes('data-detail-action="time"'));
  assert.ok(html.includes('data-detail-action="edit"'));
  assert.ok(html.includes('data-detail-action="delete"'));
  assert.equal(html.includes('data-detail-action="reminder"'), false);
  assert.equal(html.includes('data-detail-action="title"'), false);
  assert.equal(html.includes('detail-legend'), false);
});

test('inline event detail hides pending alarm state after end', () => {
  const pastEv = makeEvent({
    id: 'e1', start: '09:30', end: '10:15',
    reminder_policy: 'alarm', alarm_status: 'QUEUED'
  });
  const futureEv = makeEvent({
    id: 'e2', start: '23:00', end: '23:30',
    reminder_policy: 'alarm', alarm_status: 'QUEUED'
  });
  const st = makeState({ nowMs: NIGHT });
  const pastHtml = buildItemDetailHtml('event', pastEv, st, {
    nowMs: NIGHT
  });
  const futureHtml = buildItemDetailHtml('event', futureEv, st, {
    nowMs: NIGHT
  });
  assert.equal(pastHtml.includes('等待手机确认'), false);
  assert.ok(futureHtml.includes('等待手机确认'));
});

test('inline detail converts UTC updated_at to local timezone', () => {
  const ev = makeEvent({
    id: 'e1', start: '09:30', end: '10:15',
    updated_at: '2026-12-07T10:17:38+00:00'
  });
  const dt = new Date(ev.updated_at);
  const expected = `${String(dt.getHours()).padStart(2, '0')}:` +
    `${String(dt.getMinutes()).padStart(2, '0')}`;
  const html = buildItemDetailHtml('event', ev, makeState(), {});
  assert.ok(html.includes(`更新于 ${expected}`));
});

test('month weekend cells follow actual weekday on sunday start', () => {
  const st = makeState({ selectedDate: TODAY });
  const html = renderMonthView(st, false, '', {
    prefs: { weekStart: 'sun' }
  });
  const sundayCell = new RegExp(
    'class="cal-cell weekend[^"]*"[^>]*data-pick-date="2026-12-06"'
  );
  const fridayCell = new RegExp(
    'class="cal-cell weekend[^"]*"[^>]*data-pick-date="2026-12-11"'
  );
  assert.match(html, sundayCell);
  assert.doesNotMatch(html, fridayCell);
});

test('month total duration unions overlapping event windows', () => {
  const st = makeState({
    monthEvents: [
      makeEvent({ id: 'e1', start: '09:00', end: '10:00' }),
      makeEvent({ id: 'e2', start: '09:30', end: '10:30' })
    ]
  });
  const html = renderMonthView(st, false, '', { prefs: {} });
  assert.ok(html.includes('1.5h'));
  assert.equal(html.includes('· 2h'), false);
});

test('quick card renders exactly one submit button', () => {
  const card = buildQuickCardModel(makeState(), 'event', null);
  card.draft.title = '评审';
  const html = renderCard(card);
  const submits = html.match(/type="submit"/g) || [];
  assert.equal(submits.length, 1);
});

test('quick card time, calendar, route and more are exclusive', () => {
  let card = buildQuickCardModel(makeState(), 'event', null);
  card = clickQc(card, 'action', 'time').ui.quickCard;
  assert.equal(card.timeOpen, true);
  card = clickQc(card, 'action', 'more').ui.quickCard;
  assert.equal(card.moreOpen, true);
  assert.equal(card.timeOpen, false);

  card = clickQc(card, 'action', 'route').ui.quickCard;
  assert.equal(card.routeMenuOpen, true);
  card = clickQc(card, 'action', 'calendar').ui.quickCard;
  assert.equal(card.calendarOpen, true);
  assert.equal(card.routeMenuOpen, false);
  assert.equal(card.moreOpen, false);
});

test('quick card more panel surfaces location and notes first', () => {
  const card = buildQuickCardModel(makeState(), 'event', null);
  card.moreOpen = true;
  const html = renderCard(card);
  const locIdx = html.indexOf('name="location"');
  const notesIdx = html.indexOf('name="notes"');
  const remIdx = html.indexOf('data-qc-reminder=');
  assert.ok(locIdx !== -1 && notesIdx !== -1 && remIdx !== -1);
  assert.ok(locIdx < remIdx && notesIdx < remIdx);
});

test('quick card time presets never offer past times today', () => {
  const card = buildQuickCardModel(makeState(), 'event', null);
  card.timeOpen = true;
  const html = renderCard(card, makeState(), NIGHT);
  const presetRe = /data-pick-preset="([^"]+)" data-picker-target="qc-time"/g;
  const presets = [...html.matchAll(presetRe)].map((m) => m[1]);
  assert.ok(presets.length >= 2, 'renders dynamic time presets');
  for (const time of presets) {
    assert.ok(time > '22:45', `preset ${time} must be after 22:45`);
  }
  assert.equal(presets.includes('09:00'), false);
});

test('dirty guard catches non-title edits and discard clears draft', () => {
  const storage = new Map();
  const storageApi = {
    getItem: (k) => storage.get(k) ?? null,
    setItem: (k, v) => storage.set(k, v),
    removeItem: (k) => storage.delete(k)
  };
  const card = buildQuickCardModel(makeState(), 'event', null);
  card.draft.location = 'Room 402';
  saveQuickCardDraft(storageApi, 'event', { ...card.draft, title: '草稿' });
  const ui = {
    quickCard: card,
    doc: {
      defaultView: { sessionStorage: storageApi },
      querySelector: () => null
    },
    store: { getState: () => makeState() }
  };
  assert.equal(closeQuickCardWithGuard(ui), false);
  assert.equal(ui.pendingActionConfirm?.key, 'discard-quick-card');

  assert.equal(closeQuickCardWithGuard(ui, true), true);
  assert.equal(restoreQuickCardDraft(storageApi, 'event'), null);
});

test('settings cloud placeholder and fold chevrons stay concise', () => {
  const html = renderSettingsView(makeState(), { openFolds: new Set() });
  assert.equal(html.includes('或 192.168.1.10:8787'), false);
  assert.ok(html.includes('placeholder="https://pocket.example.com"'));
  const css = readProject('../../../packages/design-system/terminal.css');
  assert.match(
    css,
    /details\.fold summary::after\s*\{[^}]*transform:\s*rotate\(45deg\)/
  );
});

test('narrow viewport css guards overflow and text autosizing', () => {
  const css = readProject('../../../packages/design-system/terminal.css');
  assert.match(css, /-webkit-text-size-adjust:\s*100%/);
  assert.match(css, /--content-pad:/);
  assert.equal(css.includes('margin: auto -18px -24px'), false);
  const actionRe = /\.inline-detail \.inline-actions button[^{]*\{[^}]*nowrap/;
  assert.match(css, actionRe);
});

test('android main activity bridges insets and safe back fallback', () => {
  const kt = readKt('MainActivity.kt');
  const bridge = readKt('SystemBarInsetBridge.kt');
  assert.match(kt, /SystemBarInsetBridge\.attach/);
  assert.match(bridge, /setOnApplyWindowInsetsListener/);
  assert.match(kt, /onRequestPermissionsResult/);
  assert.match(kt, /moveTaskToBack/);
});

test('android widget and ringing screen honest copy and back guard', () => {
  const widget = readKt('WidgetPresenter.kt');
  assert.equal(widget.includes('eyebrow = "POCKET"'), false);
  const xml = readProject(
    '../android/app/src/main/res/layout/pocket_widget.xml'
  );
  const todoBtn = /id="@\+id\/widget_new_todo"[\s\S]*?\/>/.exec(xml)?.[0] || '';
  assert.match(todoBtn, /@color\/widget_ink/);
  const ringing = readKt('RingingActivity.kt');
  assert.match(ringing, /OnBackPressedCallback|moveTaskToBack/);
});

test('agenda gaps do not span across the extracted hero event', () => {
  const st = makeState({
    todayEvents: [
      makeEvent({ id: 'hero', start: '09:30', end: '10:15' }),
      makeEvent({ id: 'next', start: '10:30', end: '11:30' })
    ],
    todos: [makeMeTodo('t1', TODAY, '07:30')]
  });
  const html = renderAgendaView(
    st, Date.parse(`${TODAY}T08:00:00`), '', {}
  );
  assert.ok(html.includes('空档 2h'));
  assert.equal(html.includes('空档 3h'), false);
});

test('topbar subtitle follows shifted agenda date', async () => {
  const { buildTopbarMeta } = await import('../src/ui/underlay.js');
  const meta = buildTopbarMeta(makeState({ selectedDate: TOMORROW }));
  assert.ok(meta.sub.includes('12月8日'));
});
