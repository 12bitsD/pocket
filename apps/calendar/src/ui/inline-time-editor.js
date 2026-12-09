import {
  addDaysIso,
  minutesToHhmm,
  toMinutes
} from '../domain/date-time.js';
import {
  INLINE_END_STEP_ATTR,
  INLINE_STEP_ATTR,
  INLINE_TIME_ID
} from './inline-editors.js';
import { syncTimeWheelVisuals } from './picker-views.js';
import {
  bindTimeWheel,
  DEFAULT_TIME,
  handleTimeWheelClick,
  stepTimeMinutes
} from './pickers.js';

const MAX_END_MINS = 23 * 60 + 45;

function normalizedStartMins(rawStart) {
  return Math.max(0, Math.min(MAX_END_MINS - 15, toMinutes(rawStart)));
}

export function applyInlineTimePick(ui, nextVal) {
  const edit = ui.inlineEdit;
  if (!edit?.draft) {
    return;
  }
  const draft = edit.draft;
  const next = toMinutes(nextVal);
  if (edit.timeTarget === 'end' && draft.end_hhmm) {
    const start = normalizedStartMins(draft.time_hhmm);
    const end = Math.max(start + 15, Math.min(MAX_END_MINS, next));
    draft.time_hhmm = minutesToHhmm(start);
    draft.end_hhmm = minutesToHhmm(end);
    return;
  }
  if (!draft.end_hhmm) {
    draft.time_hhmm = minutesToHhmm(next);
    return;
  }
  const start = normalizedStartMins(draft.time_hhmm);
  const dur = Math.max(15, toMinutes(draft.end_hhmm) - start);
  const maxStart = Math.max(0, MAX_END_MINS - dur);
  const clamped = Math.max(0, Math.min(maxStart, next));
  draft.time_hhmm = minutesToHhmm(clamped);
  draft.end_hhmm = minutesToHhmm(Math.min(MAX_END_MINS, clamped + dur));
}

function computeRangeStepPatch(draft, delta) {
  const dur = Math.max(
    15, toMinutes(draft.end_hhmm) - toMinutes(draft.time_hhmm)
  );
  const maxStart = Math.max(0, MAX_END_MINS - dur);
  const start = toMinutes(draft.time_hhmm) + delta;
  const clamped = Math.max(0, Math.min(maxStart, start));
  return {
    time_hhmm: minutesToHhmm(clamped),
    end_hhmm: minutesToHhmm(clamped + dur)
  };
}

function computeOnceStepPatch(draft, delta) {
  const total = toMinutes(draft.time_hhmm) + delta;
  const hhmm = minutesToHhmm(((total % 1440) + 1440) % 1440);
  const dayShift = Math.floor(total / 1440);
  if (!draft.once_date || dayShift === 0) {
    return { time_hhmm: hhmm };
  }
  const nextDate = addDaysIso(draft.once_date, dayShift);
  if (draft.todayIso && nextDate < draft.todayIso) {
    return { once_date: draft.todayIso, time_hhmm: '00:00' };
  }
  return {
    once_date: nextDate,
    schedule: '指定日期',
    time_hhmm: hhmm
  };
}

export function computeInlineTimeStep(draft, delta) {
  return draft.end_hhmm
    ? computeRangeStepPatch(draft, delta)
    : computeOnceStepPatch(draft, delta);
}

function activeInlineTime(edit) {
  return edit?.timeTarget === 'end' && edit.draft.end_hhmm
    ? edit.draft.end_hhmm
    : edit?.draft.time_hhmm || DEFAULT_TIME;
}

export function syncInlineTimeLabels(ui) {
  const content = ui.doc.querySelector('#content');
  const edit = ui.inlineEdit;
  if (!content || !edit?.draft) {
    return;
  }
  const set = (sel, text) => {
    const el = content.querySelector(sel);
    if (el) {
      el.textContent = text;
    }
  };
  set('[data-inline-single-label]', edit.draft.time_hhmm);
  set('[data-inline-start-label]', edit.draft.time_hhmm);
  if (edit.draft.end_hhmm) {
    set('[data-inline-end-label]', edit.draft.end_hhmm);
  }
}

export function applyInlineWheelValue(ui, nextVal) {
  applyInlineTimePick(ui, nextVal);
  syncInlineTimeLabels(ui);
}

export function syncInlineTimeWheel(ui) {
  const content = ui.doc.querySelector('#content');
  const edit = ui.inlineEdit;
  if (!content || !edit?.wheelOpen || !content.querySelector) {
    return;
  }
  bindTimeWheel(content, INLINE_TIME_ID, {
    getValue: () => activeInlineTime(edit),
    onChange: (_tid, val) => applyInlineWheelValue(ui, val)
  });
}

function refreshInlineStepDom(ui) {
  syncInlineTimeLabels(ui);
  const content = ui.doc.querySelector('#content');
  if (ui.inlineEdit?.wheelOpen && content) {
    const val = activeInlineTime(ui.inlineEdit);
    syncTimeWheelVisuals(content, INLINE_TIME_ID, val);
  }
}

function handleStepClick(ui, btn) {
  const draft = ui.inlineEdit?.draft;
  if (!draft) {
    return;
  }
  Object.assign(draft, computeInlineTimeStep(
    draft, Number(btn.dataset.inlineStep)
  ));
  refreshInlineStepDom(ui);
}

function handleEndStepClick(ui, btn) {
  const draft = ui.inlineEdit?.draft;
  if (!draft?.end_hhmm) {
    return;
  }
  const delta = Number(btn.dataset.inlineEndStep);
  const next = stepTimeMinutes(draft.end_hhmm, delta);
  applyInlineTimePick(ui, next);
  refreshInlineStepDom(ui);
}

function handleDurationClick(ui, btn) {
  const draft = ui.inlineEdit?.draft;
  if (!draft?.end_hhmm) {
    return;
  }
  const start = normalizedStartMins(draft.time_hhmm);
  const dur = Number(btn.dataset.inlineDuration);
  const end = Math.min(MAX_END_MINS, start + dur);
  applyInlineTimePick(ui, minutesToHhmm(end));
  refreshInlineStepDom(ui);
}

function handleInlineTargetClick(ui, btn) {
  if (!ui.inlineEdit) {
    return;
  }
  const target = btn.dataset.inlineTarget;
  ui.inlineEdit.timeTarget = target === 'end' ? 'end' : 'start';
  ui.inlineEdit.wheelOpen = true;
  ui.render();
}

function handleInlineWheelToggle(ui) {
  if (!ui.inlineEdit) {
    return;
  }
  ui.inlineEdit.wheelOpen = !ui.inlineEdit.wheelOpen;
  ui.render();
}

export function handleInlineWheelPick(ui, event) {
  const content = ui.doc.querySelector('#content');
  return handleTimeWheelClick(
    content || ui.doc,
    event,
    () => activeInlineTime(ui.inlineEdit),
    (_tid, val) => applyInlineWheelValue(ui, val)
  );
}

export const INLINE_TIME_CLICK_HANDLERS = Object.freeze([
  Object.freeze(['[data-inline-duration]', handleDurationClick]),
  Object.freeze(['[data-inline-target]', handleInlineTargetClick]),
  Object.freeze(['[data-inline-wheel]', handleInlineWheelToggle]),
  Object.freeze([`[${INLINE_END_STEP_ATTR}]`, handleEndStepClick]),
  Object.freeze([`[${INLINE_STEP_ATTR}]`, handleStepClick])
]);
