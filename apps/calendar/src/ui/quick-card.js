import {
  addDaysIso,
  localDateTimeMs
} from '../domain/date-time.js';
import {
  isLocalSessionState,
  normalizeTodoTags
} from '../domain/todo-model.js';
import { reconcileFragment } from './dom-reconcile.js';
import { closeMoreMenu } from './extra-handlers.js';
import { runSafely, setShellInert, showToast } from './mobile-ux.js';
import { handlePickerClick } from './pickers.js';
import {
  buildQuickCardModel,
  findExistingItem
} from './quick-card-draft.js';
import {
  applyQuickCardDuration,
  applyQuickCardTimePick,
  applyQuickCardWheelValue,
  bindQuickCardTimeWheel,
  cycleQuickCardDuration,
  QC_TIME_ID,
  readQuickCardWheelTime,
  stepQuickCardEnd,
  stepQuickCardTime,
  syncTodoRepeatFromDate
} from './quick-card-time.js';
import {
  buildQuickCardHtml,
  formatDurationLabel
} from './quick-card-view.js';

export { buildQuickCardHtml };
export { applyQuickCardTimePick, stepQuickCardTime };

const ONCE_REPEATS = Object.freeze(['今天', '明天', '指定日期']);
const POLICY_OFFSETS = Object.freeze({ none: 0, notify: 10, alarm: 15 });

export function syncQuickCardDom(ui) {
  const layer = ui.doc.querySelector('#quick-card-layer');
  if (!layer) {
    return;
  }
  layer.hidden = !ui.quickCard;
  setShellInert(ui.doc, Boolean(ui.quickCard));
  const form = ui.doc.querySelector('#quick-card');
  if (form) {
    reconcileFragment(form, ui.quickCard ? buildQuickCardHtml(ui) : '');
    bindQuickCardTimeWheel(ui, form);
  }
}

export function openQuickCard(ui, kind, editId, presetRoute) {
  closeMoreMenu(ui);
  const state = ui.store.getState();
  ui.quickCard = buildQuickCardModel(state, kind, editId, presetRoute);
  ui.render();
  syncQuickCardDom(ui);
}

export function closeQuickCard(ui) {
  ui.quickCard = null;
  syncQuickCardDom(ui);
}

function applyRouteChange(ui, route) {
  const card = ui.quickCard;
  const isEvent = route === 'event';
  card.kind = isEvent ? 'event' : 'todo';
  card.draft.route = route;
  card.draft.timeless = route === 'none';
  if (isEvent && !card.draft.end) {
    applyQuickCardDuration(card.draft, 60);
  }
  card.routeMenuOpen = false;
}

function applyDateOffset(ui, offset) {
  const todayIso = ui.store.getState().todayIso;
  const draft = ui.quickCard.draft;
  draft.date = addDaysIso(todayIso, Number(offset));
  syncTodoRepeatFromDate(draft, todayIso);
}

function applyRepeatChange(ui, label) {
  const draft = ui.quickCard.draft;
  const todayIso = ui.store.getState().todayIso;
  draft.repeat = label;
  if (label === '今天') {
    draft.date = todayIso;
  } else if (label === '明天') {
    draft.date = addDaysIso(todayIso, 1);
  }
}

function applyReminderChange(ui, policy) {
  const draft = ui.quickCard.draft;
  draft.reminder = policy;
  draft.reminderOffset = POLICY_OFFSETS[policy] ?? 10;
}

const QC_ACTIONS = Object.freeze({
  close: (ui) => closeQuickCard(ui),
  route: (ui) => { ui.quickCard.routeMenuOpen = !ui.quickCard.routeMenuOpen; },
  time: (ui) => {
    if (ui.quickCard.draft.route === 'none') {
      ui.quickCard.calendarOpen = !ui.quickCard.calendarOpen;
      return;
    }
    ui.quickCard.timeOpen = !ui.quickCard.timeOpen;
    ui.quickCard.calendarOpen = false;
    if (ui.quickCard.timeOpen) {
      ui.quickCard.timeTarget = 'start';
    }
  },
  'time-done': (ui) => { ui.quickCard.timeOpen = false; },
  calendar: (ui) => {
    ui.quickCard.calendarOpen = !ui.quickCard.calendarOpen;
    if (ui.quickCard.calendarOpen) {
      ui.quickCard.timeOpen = false;
    }
  },
  'clear-date': (ui) => {
    ui.quickCard.draft.date = null;
    ui.quickCard.calendarOpen = false;
  },
  more: (ui) => { ui.quickCard.moreOpen = !ui.quickCard.moreOpen; },
  'cycle-dur': (ui) => cycleQuickCardDuration(ui.quickCard.draft)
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
  Object.freeze(['[data-qc-time-target]', (ui, btn) => {
    const target = btn.dataset.qcTimeTarget;
    ui.quickCard.timeTarget = target === 'end' ? 'end' : 'start';
  }]),
  Object.freeze(['[data-qc-dur]', (ui, btn) => {
    applyQuickCardDuration(ui.quickCard.draft, Number(btn.dataset.qcDur));
  }]),
  Object.freeze(['[data-qc-step]', (ui, btn) => {
    stepQuickCardTime(ui.quickCard.draft, Number(btn.dataset.qcStep));
  }]),
  Object.freeze(['[data-qc-end-step]', (ui, btn) => {
    stepQuickCardEnd(ui.quickCard.draft, Number(btn.dataset.qcEndStep));
  }]),
  Object.freeze(['[data-qc-reminder]', (ui, btn) => {
    applyReminderChange(ui, btn.dataset.qcReminder);
  }]),
  Object.freeze(['[data-qc-repeat]', (ui, btn) => {
    applyRepeatChange(ui, btn.dataset.qcRepeat);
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
  const todayIso = ui.store.getState().todayIso;
  let timePicked = false;
  const picked = handlePickerClick(form, event, todayIso, {
    onChange: (tid, val) => {
      if (tid === 'qc-date') {
        card.draft.date = val;
        syncTodoRepeatFromDate(card.draft, todayIso);
        card.calendarOpen = false;
      } else if (tid === QC_TIME_ID) {
        applyQuickCardWheelValue(ui, val);
        timePicked = true;
      }
    },
    getTimeValue: (tid) => readQuickCardWheelTime(card, tid)
  });
  if (timePicked) {
    return true;
  }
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
      reminder_offset_minutes: draft.reminderOffset,
      repeat: draft.repeat,
      location: draft.location
    });
  }
  const isLocal = isLocalSessionState(ui.store.getState());
  if (draft.route === 'none') {
    return ui.store.saveTodo({
      todo_id: editId,
      text: draft.title,
      assignee: 'none',
      once_date: draft.date || null,
      tags: draft.tags
    });
  }
  const isOnce = ONCE_REPEATS.includes(draft.repeat);
  return ui.store.saveTodo({
    todo_id: editId,
    text: draft.title,
    assignee: draft.route,
    schedule: isOnce ? '指定日期' : draft.repeat,
    time_hhmm: draft.start,
    once_date: draft.date,
    weekly_dow: draft.weeklyDow,
    locked: draft.route === '@me' && isLocal && draft.locked,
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

function validateTodoSubmit(ui) {
  const card = ui.quickCard;
  const draft = card.draft;
  const st = ui.store.getState();
  const existing = findExistingItem(st, 'todo', card.editId);
  if (existing?.locked && !isLocalSessionState(st)) {
    showToast(ui, '本机锁条目仅可在手机本机修改');
    return false;
  }
  if (draft.route === 'none' || !ONCE_REPEATS.includes(draft.repeat)) {
    return true;
  }
  const nowMs = ui.store.now ? ui.store.now() : Date.now();
  const fireMs = localDateTimeMs(draft.date, draft.start);
  if (!Number.isFinite(fireMs) || fireMs <= nowMs) {
    showToast(ui, '该时间已过，请选择稍晚时间或明天');
    return false;
  }
  return true;
}

export function handleQuickCardSubmit(ui, event) {
  event.preventDefault();
  const card = ui.quickCard;
  if (!card || !card.draft.title.trim()) {
    return;
  }
  if (card.kind === 'todo' && !validateTodoSubmit(ui)) {
    return;
  }
  const label = buildSaveSuccessMessage(card.kind, card.draft);
  const submitBtn = ui.doc.querySelector('#quick-card .qc-save');
  return runSafely(ui, buildQuickCardSaveCall(ui), label, {
    trigger: submitBtn,
    onOk: () => closeQuickCard(ui)
  });
}
