import { formatRepeatLabel } from '../domain/calendar-model.js';
import {
  addDaysIso,
  minutesToHhmm,
  toMinutes
} from '../domain/date-time.js';
import {
  normalizeTodoTags,
  todoScheduleUiValue
} from '../domain/todo-model.js';
import { runSafely } from './mobile-ux.js';
import { handlePickerClick } from './pickers.js';
import { buildQuickCardHtml, formatDurationLabel } from './quick-card-view.js';

export { buildQuickCardHtml };

const DURATION_STEPS = Object.freeze([30, 60, 90, 120]);
const MAX_END_MINS = 23 * 60 + 45;

function defaultStartEnd(now) {
  const mins = now.getHours() * 60 + now.getMinutes();
  const slot = Math.ceil((mins + 30) / 60) * 60;
  const start = Math.min(MAX_END_MINS - 60, Math.max(0, slot));
  return { start: minutesToHhmm(start), end: minutesToHhmm(start + 60) };
}

function buildEventDraft(state, existing) {
  const fallbackDate = state.page === 'agenda'
    ? state.todayIso
    : state.selectedDate;
  if (existing) {
    return {
      title: existing.title,
      route: 'event',
      date: existing.event_date,
      start: existing.start_hhmm,
      end: existing.end_hhmm,
      reminder: existing.reminder_policy || 'notify',
      repeat: formatRepeatLabel(existing.repeat_rule),
      weeklyDow: 5,
      location: existing.location || '',
      tags: [],
      locked: false
    };
  }
  return {
    title: '',
    route: 'event',
    date: fallbackDate,
    ...defaultStartEnd(new Date()),
    reminder: 'notify',
    repeat: '不重复',
    weeklyDow: 5,
    location: '',
    tags: [],
    locked: false
  };
}

function buildTodoDraft(state, existing, route) {
  if (existing) {
    return {
      title: existing.text,
      route: existing.assignee || 'none',
      date: existing.once_date || addDaysIso(state.todayIso, 1),
      start: existing.time_hhmm || '07:30',
      end: null,
      reminder: 'none',
      repeat: todoScheduleUiValue(existing, state.todayIso),
      weeklyDow: existing.weekly_dow ?? 5,
      location: '',
      tags: normalizeTodoTags(existing.tags),
      locked: Boolean(existing.locked)
    };
  }
  return {
    title: '',
    route: route || '@me',
    date: addDaysIso(state.todayIso, 1),
    start: '07:30',
    end: null,
    reminder: 'none',
    repeat: '今天',
    weeklyDow: 5,
    location: '',
    tags: [],
    locked: false
  };
}

export function syncQuickCardDom(ui) {
  const layer = ui.doc.querySelector('#quick-card-layer');
  if (!layer) {
    return;
  }
  layer.hidden = !ui.quickCard;
  const form = ui.doc.querySelector('#quick-card');
  if (form) {
    form.innerHTML = ui.quickCard ? buildQuickCardHtml(ui) : '';
  }
}

function findExistingItem(state, kind, editId) {
  if (!editId) {
    return null;
  }
  if (kind === 'event') {
    return state.masterEvents.find((e) => e.event_id === String(editId));
  }
  return state.todos.find((t) => t.todo_id === String(editId));
}

function shouldOpenMore(kind, draft, existing) {
  if (draft.location || draft.locked || draft.tags.length > 0) {
    return true;
  }
  if (kind === 'event') {
    return draft.repeat !== '不重复';
  }
  return Boolean(existing) && !['今天', '明天'].includes(draft.repeat);
}

export function openQuickCard(ui, kind, editId, presetRoute) {
  const state = ui.store.getState();
  const existing = findExistingItem(state, kind, editId);
  const draft = kind === 'event'
    ? buildEventDraft(state, existing)
    : buildTodoDraft(state, existing, presetRoute);
  ui.quickCard = {
    kind,
    editId: editId ? String(editId) : null,
    routeMenuOpen: false,
    timeOpen: false,
    calendarOpen: false,
    moreOpen: shouldOpenMore(kind, draft, existing),
    draft
  };
  ui.render();
  syncQuickCardDom(ui);
}

export function closeQuickCard(ui) {
  ui.quickCard = null;
  syncQuickCardDom(ui);
}

export function stepQuickCardTime(draft, deltaMins) {
  const cur = toMinutes(draft.start);
  if (!draft.end) {
    const next = (cur + deltaMins + 1440) % 1440;
    draft.start = minutesToHhmm(next);
    return draft;
  }
  const dur = Math.max(15, toMinutes(draft.end) - cur);
  const maxStart = MAX_END_MINS - dur;
  const clamped = Math.max(0, Math.min(maxStart, cur + deltaMins));
  draft.start = minutesToHhmm(clamped);
  draft.end = minutesToHhmm(clamped + dur);
  return draft;
}

function applyRouteChange(ui, route) {
  const card = ui.quickCard;
  const isEvent = route === 'event';
  card.kind = isEvent ? 'event' : 'todo';
  card.draft.route = route;
  if (isEvent && !card.draft.end) {
    card.draft.end = minutesToHhmm(
      Math.min(MAX_END_MINS, toMinutes(card.draft.start) + 60)
    );
  }
  card.routeMenuOpen = false;
}

function applyDateOffset(ui, offset) {
  const todayIso = ui.store.getState().todayIso;
  const draft = ui.quickCard.draft;
  draft.date = addDaysIso(todayIso, Number(offset));
  const schedList = ['今天', '明天', '指定日期'];
  if (draft.route !== 'event' && schedList.includes(draft.repeat)) {
    draft.repeat = Number(offset) === 0 ? '今天' : '明天';
  }
}

function cycleEventDuration(ui) {
  const draft = ui.quickCard.draft;
  const curDur = toMinutes(draft.end) - toMinutes(draft.start);
  const idx = DURATION_STEPS.findIndex((d) => d > curDur);
  const nextDur = DURATION_STEPS[idx === -1 ? 0 : idx];
  const start = toMinutes(draft.start);
  const maxDur = MAX_END_MINS - start;
  draft.end = minutesToHhmm(start + Math.min(nextDur, Math.max(15, maxDur)));
}

const QC_ACTIONS = Object.freeze({
  close: (ui) => closeQuickCard(ui),
  route: (ui) => { ui.quickCard.routeMenuOpen = !ui.quickCard.routeMenuOpen; },
  time: (ui) => { ui.quickCard.timeOpen = !ui.quickCard.timeOpen; },
  'time-done': (ui) => { ui.quickCard.timeOpen = false; },
  calendar: (ui) => { ui.quickCard.calendarOpen = !ui.quickCard.calendarOpen; },
  more: (ui) => { ui.quickCard.moreOpen = !ui.quickCard.moreOpen; },
  'cycle-dur': (ui) => cycleEventDuration(ui)
});

const QC_CLICK_HANDLERS = Object.freeze([
  Object.freeze(['[data-qc-action]', (ui, btn) => {
    QC_ACTIONS[btn.dataset.qcAction]?.(ui);
  }]),
  Object.freeze(['[data-qc-route]', (ui, btn) => {
    applyRouteChange(ui, btn.dataset.qcRoute);
  }]),
  Object.freeze(['[data-qc-date]', (ui, btn) => {
    applyDateOffset(ui, btn.dataset.qcDate);
  }]),
  Object.freeze(['[data-qc-step]', (ui, btn) => {
    stepQuickCardTime(ui.quickCard.draft, Number(btn.dataset.qcStep));
  }]),
  Object.freeze(['[data-qc-reminder]', (ui, btn) => {
    ui.quickCard.draft.reminder = btn.dataset.qcReminder;
  }]),
  Object.freeze(['[data-qc-repeat]', (ui, btn) => {
    ui.quickCard.draft.repeat = btn.dataset.qcRepeat;
  }]),
  Object.freeze(['[data-qc-dow]', (ui, btn) => {
    ui.quickCard.draft.weeklyDow = Number(btn.dataset.qcDow);
  }])
]);

export function handleQuickCardClick(ui, event) {
  const card = ui.quickCard;
  const target = event.target;
  if (!card || !target?.closest) {
    return false;
  }
  const form = ui.doc.querySelector('#quick-card');
  const picked = handlePickerClick(form, event, ui.store.getState().todayIso,
    (tid, val) => {
      if (tid === 'qc-date') {
        card.draft.date = val;
        card.calendarOpen = false;
      }
    });
  if (picked) {
    syncQuickCardDom(ui);
    return true;
  }
  for (const [selector, handler] of QC_CLICK_HANDLERS) {
    const btn = target.closest(selector);
    if (btn) {
      handler(ui, btn);
      syncQuickCardDom(ui);
      return true;
    }
  }
  return false;
}

export function handleQuickCardInput(ui, event) {
  const card = ui.quickCard;
  if (!card) {
    return;
  }
  const el = event.target;
  if (el.name === 'title') {
    card.draft.title = el.value;
  } else if (el.name === 'location') {
    card.draft.location = el.value;
  } else if (el.name === 'tags') {
    card.draft.tags = normalizeTodoTags(el.value);
  } else if (el.name === 'locked') {
    card.draft.locked = Boolean(el.checked);
  }
}

function buildQuickCardSaveCall(ui) {
  const card = ui.quickCard;
  const { kind, editId, draft } = card;
  if (kind === 'event') {
    return ui.store.saveEvent({
      event_id: editId,
      title: draft.title,
      event_date: draft.date,
      start_hhmm: draft.start,
      end_hhmm: draft.end,
      reminder: draft.reminder,
      repeat: draft.repeat,
      location: draft.location
    });
  }
  return ui.store.saveTodo({
    todo_id: editId,
    text: draft.title,
    assignee: draft.route,
    schedule: draft.repeat,
    time_hhmm: draft.start,
    once_date: draft.date,
    weekly_dow: draft.weeklyDow,
    locked: draft.route === '@me' && draft.locked,
    tags: draft.tags
  });
}

function buildSaveSuccessMessage(kind, draft) {
  if (kind === 'event') {
    const dur = formatDurationLabel(draft.start, draft.end);
    return `日程已保存 · ${draft.start}–${draft.end} (${dur})`;
  }
  return draft.route === '@me' ? `已设闹钟 · ${draft.start}` : '待办已保存';
}

export function handleQuickCardSubmit(ui, event) {
  event.preventDefault();
  if (!ui.quickCard) {
    return;
  }
  const card = ui.quickCard;
  if (!card.draft.title.trim()) {
    return;
  }
  const label = buildSaveSuccessMessage(card.kind, card.draft);
  const submitBtn = ui.doc.querySelector('#quick-card .qc-save');
  runSafely(ui, buildQuickCardSaveCall(ui), label, {
    trigger: submitBtn,
    onOk: () => closeQuickCard(ui)
  });
}
