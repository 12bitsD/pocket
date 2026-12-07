import { addDaysIso } from '../domain/date-time.js';
import { moveDateGridFocus } from './gesture-actions.js';
import {
  buildDatePanelHtml,
  closeAllPickers,
  syncPickerDisplay
} from './picker-views.js';

function commitPickedDate(root, tid, iso, onChange) {
  syncPickerDisplay(root, tid, iso, 'date');
  closeAllPickers(root);
  onChange?.(tid, iso, 'date');
}

export function shiftPanelMonthKeepingDay(iso, year, month) {
  const day = /^\d{4}-\d{2}-(\d{2})$/.exec(String(iso || ''))?.[1] || '01';
  const maxDay = new Date(year, month + 1, 0).getDate();
  const clamped = Math.min(maxDay, Number(day));
  const mm = String(month + 1).padStart(2, '0');
  const dd = String(clamped).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

function stepDatePanelMonth(root, stepBtn, ctx) {
  const tid = stepBtn.dataset.pickerTarget;
  const panel = stepBtn.closest('.picker-panel');
  const slot = root.querySelector(`[data-picker-slot="${tid}"]`) ||
    panel?.parentElement;
  if (!panel || !slot) {
    return;
  }
  const delta = Number(stepBtn.dataset.pickCalStep);
  const dt = new Date(
    Number(panel.dataset.calYear),
    Number(panel.dataset.calMonth) + delta,
    1
  );
  const year = dt.getFullYear();
  const month = dt.getMonth();
  const raw = ctx.readVal?.(tid) ||
    root.querySelector(`#${tid}`)?.value || ctx.todayIso;
  const curVal = Math.abs(delta) >= 12
    ? shiftPanelMonthKeepingDay(raw, year, month)
    : raw;
  syncPickerDisplay(root, tid, curVal, 'date');
  slot.innerHTML = buildDatePanelHtml(tid, curVal, ctx.todayIso, {
    viewYm: { year, month }
  });
  ctx.onChange?.(tid, curVal, 'date-step');
}

export function handleDateCellClick(root, target, ctx) {
  const offsetBtn = target.closest('[data-pick-cal-offset]');
  if (offsetBtn) {
    const off = Number(offsetBtn.dataset.pickCalOffset);
    const iso = addDaysIso(ctx.todayIso, off);
    commitPickedDate(root, offsetBtn.dataset.pickerTarget, iso, ctx.onChange);
    return true;
  }
  const todayBtn = target.closest('[data-pick-cal-today]');
  if (todayBtn) {
    const tid = todayBtn.dataset.pickerTarget;
    commitPickedDate(root, tid, ctx.todayIso, ctx.onChange);
    return true;
  }
  const stepBtn = target.closest('[data-pick-cal-step]');
  if (stepBtn) {
    stepDatePanelMonth(root, stepBtn, ctx);
    return true;
  }
  const dayBtn = target.closest('[data-pick-cal-day]');
  if (!dayBtn) {
    return false;
  }
  commitPickedDate(
    root, dayBtn.dataset.pickerTarget, dayBtn.dataset.pickCalDay, ctx.onChange
  );
  return true;
}

export function handleDatePanelKeyDown(root, event, todayIso, onChange) {
  const cell = event.target?.closest?.('[data-pick-cal-day]');
  if (!cell) {
    return false;
  }
  const nextIso = moveDateGridFocus(cell.dataset.pickCalDay, event.key);
  if (nextIso === cell.dataset.pickCalDay) {
    return false;
  }
  event.preventDefault();
  const tid = cell.dataset.pickerTarget;
  const slot = root.querySelector(`[data-picker-slot="${tid}"]`) ||
    root.querySelector('.cal-panel')?.parentElement;
  if (slot) {
    slot.innerHTML = buildDatePanelHtml(tid, nextIso, todayIso);
    slot.querySelector(`[data-pick-cal-day="${nextIso}"]`)?.focus?.();
  }
  syncPickerDisplay(root, tid, nextIso, 'date');
  onChange?.(tid, nextIso, 'date-nav');
  return true;
}
