import {
  addDaysIso,
  isoWeekday
} from '../domain/date-time.js';
import { reconcileFragment } from './dom-reconcile.js';
import { closeMoreMenu } from './extra-handlers.js';
import { setShellInert } from './mobile-ux.js';
import { showToast } from './mobile-ux.js';
import { handlePickerClick } from './pickers.js';
import { handlePowerClick } from './power-actions.js';
import {
  buildQuickCardModel,
  clearQuickCardDraft,
  getSessionStorage,
  restoreQuickCardDraft
} from './quick-card-draft.js';
import { handleQuickCardInputImpl } from './quick-card-input.js';
import { submitQuickCard } from './quick-card-submit.js';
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
import { buildQuickCardHtml } from './quick-card-view.js';

export { buildQuickCardHtml };
export { applyQuickCardTimePick, stepQuickCardTime };

const POLICY_OFFSETS = Object.freeze({ none: 0, notify: 10, alarm: 15 });

function ensureQuickCardA11y(form, card) {
  form.setAttribute('role', 'dialog');
  form.setAttribute('aria-modal', 'true');
  const title = card?.editId ? '编辑条目' : '新建条目';
  form.setAttribute('aria-label', title);
}

export function syncQuickCardDom(ui) {
  const layer = ui.doc.querySelector('#quick-card-layer');
  if (!layer) {
    return;
  }
  layer.hidden = !ui.quickCard;
  setShellInert(ui.doc, Boolean(ui.quickCard));
  const form = ui.doc.querySelector('#quick-card');
  if (form) {
    ensureQuickCardA11y(form, ui.quickCard);
    reconcileFragment(form, ui.quickCard ? buildQuickCardHtml(ui) : '');
    bindQuickCardTimeWheel(ui, form);
  }
}

export function openQuickCard(ui, kind, editId, presetRoute) {
  closeMoreMenu(ui);
  const state = ui.store.getState();
  const card = buildQuickCardModel(state, kind, editId, presetRoute);
  if (!editId) {
    const saved = restoreQuickCardDraft(getSessionStorage(ui.doc), card.kind);
    if (saved) {
      card.draft = { ...card.draft, ...saved, todayIso: state.todayIso };
    }
  }
  ui.quickCard = card;
  ui.render();
  syncQuickCardDom(ui);
}

export function closeQuickCard(ui) {
  ui.quickCard = null;
  syncQuickCardDom(ui);
}

function applyRouteChange(ui, route) {
  const card = ui.quickCard;
  const sameKind = (route === 'event') === (card.kind === 'event');
  const crossKind = Boolean(card.editId) && !sameKind;
  if (crossKind) {
    return;
  }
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
  } else if (label === '每周' && draft.date) {
    draft.weeklyDow = isoWeekday(draft.date);
  }
}

function applyWeeklyDow(ui, dow) {
  const draft = ui.quickCard.draft;
  draft.weeklyDow = dow;
  if (draft.route === 'event' && draft.repeat === '每周' && draft.date) {
    const shift = (dow - isoWeekday(draft.date) + 7) % 7;
    draft.date = addDaysIso(draft.date, shift);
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
  'toggle-lock': (ui) => {
    ui.quickCard.draft.locked = !ui.quickCard.draft.locked;
  },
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
  Object.freeze(['[data-qc-reminder-offset]', (ui, btn) => {
    ui.quickCard.draft.reminder = 'notify';
    ui.quickCard.draft.reminderOffset = Number(btn.dataset.qcReminderOffset);
  }]),
  Object.freeze(['[data-qc-repeat]', (ui, btn) => {
    applyRepeatChange(ui, btn.dataset.qcRepeat);
  }]),
  Object.freeze(['[data-qc-dow]', (ui, btn) => {
    applyWeeklyDow(ui, Number(btn.dataset.qcDow));
  }])
]);

function tryPowerQuickCard(ui, event) {
  const task = handlePowerClick(ui, event);
  if (!task || typeof task.then !== 'function') {
    return false;
  }
  task.then((msg) => {
    if (msg) {
      showToast(ui, msg);
    }
    syncQuickCardDom(ui);
  });
  return true;
}

export function handleQuickCardClick(ui, event) {
  const card = ui.quickCard;
  const target = event.target;
  if (!card || !target?.closest) {
    return false;
  }
  if (tryPowerQuickCard(ui, event)) {
    return true;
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
  handleQuickCardInputImpl(ui, event, () => syncQuickCardDom(ui));
}

export function handleQuickCardSubmit(ui, event) {
  event.preventDefault();
  const kind = ui.quickCard?.kind;
  return submitQuickCard(ui, () => {
    clearQuickCardDraft(getSessionStorage(ui.doc), kind);
    closeQuickCard(ui);
  });
}
