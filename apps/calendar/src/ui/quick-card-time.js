import {
  addDaysIso,
  minutesToHhmm,
  toMinutes
} from '../domain/date-time.js';
import { bindTimeWheel, DEFAULT_TIME, stepTimeMinutes } from './pickers.js';
import { formatDurationLabel, formatWhenRowParts } from './quick-card-view.js';

export const QC_TIME_ID = 'qc-time';

const DURATION_STEPS = Object.freeze([30, 60, 90, 120]);
const MAX_END_MINS = 23 * 60 + 45;
const ONCE_REPEATS = Object.freeze(['今天', '明天', '指定日期']);

export function describeEventEndClampHint(start, end) {
  if (end !== '23:45' || start < '23:00') {
    return '';
  }
  return '当日最晚结束 23:45；跨午夜日程请拆分为次日新建';
}

export function activeQuickCardTime(card) {
  return card.timeTarget === 'end' && card.draft.end
    ? card.draft.end
    : card.draft.start;
}

export function syncTodoRepeatFromDate(draft, todayIso) {
  if (!todayIso || draft.route === 'event' ||
      !ONCE_REPEATS.includes(draft.repeat)) {
    return;
  }
  if (draft.date === todayIso) {
    draft.repeat = '今天';
  } else if (draft.date === addDaysIso(todayIso, 1)) {
    draft.repeat = '明天';
  } else {
    draft.repeat = '指定日期';
  }
}

function stepOnceTime(draft, deltaMins) {
  const total = toMinutes(draft.start) + deltaMins;
  const next = ((total % 1440) + 1440) % 1440;
  if (draft.date && draft.todayIso) {
    const nextDate = addDaysIso(draft.date, Math.floor(total / 1440));
    if (nextDate < draft.todayIso) {
      draft.start = '00:00';
      return draft;
    }
    draft.date = nextDate;
    syncTodoRepeatFromDate(draft, draft.todayIso);
  }
  draft.start = minutesToHhmm(next);
  return draft;
}

export function stepQuickCardTime(draft, deltaMins) {
  const cur = toMinutes(draft.start);
  if (!draft.end) {
    return stepOnceTime(draft, deltaMins);
  }
  const dur = Math.max(15, toMinutes(draft.end) - cur);
  const maxStart = MAX_END_MINS - dur;
  const clamped = Math.max(0, Math.min(maxStart, cur + deltaMins));
  draft.start = minutesToHhmm(clamped);
  draft.end = minutesToHhmm(clamped + dur);
  return draft;
}

function normalizedStartMins(rawStart) {
  return Math.max(0, Math.min(MAX_END_MINS - 15, toMinutes(rawStart)));
}

export function applyQuickCardTimePick(draft, target, nextVal) {
  const next = toMinutes(nextVal);
  if (target === 'end' && draft.end) {
    const start = normalizedStartMins(draft.start);
    const end = Math.max(start + 15, Math.min(MAX_END_MINS, next));
    draft.start = minutesToHhmm(start);
    draft.end = minutesToHhmm(end);
    return draft;
  }
  if (!draft.end) {
    draft.start = minutesToHhmm(next);
    return draft;
  }
  const start = normalizedStartMins(draft.start);
  const dur = Math.max(15, toMinutes(draft.end) - start);
  const maxStart = Math.max(0, MAX_END_MINS - dur);
  const clamped = Math.max(0, Math.min(maxStart, next));
  draft.start = minutesToHhmm(clamped);
  draft.end = minutesToHhmm(Math.min(MAX_END_MINS, clamped + dur));
  return draft;
}

export function stepQuickCardEnd(draft, deltaMins) {
  const next = stepTimeMinutes(draft.end, deltaMins);
  return applyQuickCardTimePick(draft, 'end', next);
}

export function applyQuickCardDuration(draft, mins) {
  const dur = Math.min(MAX_END_MINS, Math.max(15, Number(mins) || 60));
  const start = Math.max(
    0, Math.min(MAX_END_MINS - dur, toMinutes(draft.start))
  );
  draft.start = minutesToHhmm(start);
  draft.end = minutesToHhmm(start + dur);
}

export function cycleQuickCardDuration(draft) {
  const curDur = toMinutes(draft.end) - toMinutes(draft.start);
  const idx = DURATION_STEPS.findIndex((d) => d > curDur);
  applyQuickCardDuration(draft, DURATION_STEPS[idx === -1 ? 0 : idx]);
}

export function syncQuickCardTimeLabels(ui) {
  const form = ui.doc.querySelector('#quick-card');
  const card = ui.quickCard;
  if (!form || !card) {
    return;
  }
  const { draft } = card;
  const parts = formatWhenRowParts(draft, ui.store.getState().todayIso);
  const set = (sel, text) => {
    const el = form.querySelector(sel);
    if (el) {
      el.textContent = text;
    }
  };
  const mainEl = form.querySelector('[data-qc-when-main]');
  if (mainEl) {
    mainEl.innerHTML = parts.mainHtml;
  }
  set('[data-qc-when-dur]', parts.durText);
  set('[data-qc-start-label]', draft.start);
  if (draft.end) {
    const dur = `· ${formatDurationLabel(draft.start, draft.end)}`;
    set('[data-qc-end-label]', draft.end);
    set('[data-qc-dur-label]', dur);
  }
}

export function applyQuickCardWheelValue(ui, nextVal) {
  const card = ui.quickCard;
  applyQuickCardTimePick(card.draft, card.timeTarget, nextVal);
  syncQuickCardTimeLabels(ui);
}

export function bindQuickCardTimeWheel(ui, form) {
  const card = ui.quickCard;
  if (!card?.timeOpen || card.draft.route === 'none') {
    return;
  }
  bindTimeWheel(form, QC_TIME_ID, {
    getValue: () => activeQuickCardTime(card),
    onChange: (_tid, val) => applyQuickCardWheelValue(ui, val)
  });
}

export function readQuickCardWheelTime(card, tid) {
  return tid === QC_TIME_ID ? activeQuickCardTime(card) : DEFAULT_TIME;
}
