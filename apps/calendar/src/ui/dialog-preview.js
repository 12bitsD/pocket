import {
  DOW_LABELS,
  addDaysIso,
  escapeHtml,
  minutesToHhmm,
  toMinutes
} from '../domain/date-time.js';
import { syncPickerDisplay } from './pickers.js';

const EVENT_REMINDER_FLAGS = Object.freeze({
  alarm: '--alarm -15m',
  notify: '--notify -10m',
  none: '--silent'
});
const ARIA_PRESSED = 'aria-pressed';

function setPressed(btn, active) {
  btn.setAttribute(ARIA_PRESSED, String(active));
}

function syncTodoFieldVisibility(form, target, sched) {
  const rules = [
    ['[data-todo-when]', target === 'none'],
    ['[data-todo-date]', target === 'none' || sched !== '指定日期'],
    ['[data-todo-dow]', target === 'none' || sched !== '每周'],
    ['[data-todo-lock]', target !== '@me']
  ];
  for (const [selector, hidden] of rules) {
    const el = form.querySelector(selector);
    if (el) {
      el.hidden = hidden;
    }
  }
}

function updateTodoFormDom(form, box, fallbackDate) {
  const target = form.querySelector(
    'input[name="target"]:checked'
  )?.value || 'none';
  const sched = form.querySelector(
    'input[name="schedule"]:checked'
  )?.value || '今天';
  syncTodoFieldVisibility(form, target, sched);
  if (target === 'none') {
    box.innerHTML = '<b>$</b> todo.set --plain (仅待办，不设唤醒)';
    return;
  }
  const time = form.querySelector('#td-time')?.value || '09:00';
  const locked = form.querySelector('#td-locked')?.checked ? ' --locked' : '';
  let whenText = sched;
  if (sched === '指定日期') {
    whenText = form.querySelector('#td-date')?.value || fallbackDate;
  } else if (sched === '每周') {
    const dowEl = form.querySelector('input[name="weekly_dow"]:checked');
    const dowIdx = Number(dowEl?.value ?? 5);
    whenText = `每${DOW_LABELS[dowIdx] || '周五'}`;
  }
  box.innerHTML = `<b>$</b> todo.set --assign <b>${escapeHtml(target)}</b> ` +
    `--at "${escapeHtml(whenText)} ${escapeHtml(time)}"${locked}`;
}

function resolveEventEnd(form, start) {
  const rawEnd = form.querySelector('#ev-end')?.value || '10:00';
  if (toMinutes(rawEnd) <= toMinutes(start)) {
    return { end: minutesToHhmm(toMinutes(start) + 30), autoFixed: true };
  }
  return { end: rawEnd, autoFixed: false };
}

function updateEventPreviewDom(form, box, fallbackDate) {
  const date = form.querySelector('#ev-date')?.value || fallbackDate;
  const start = form.querySelector('#ev-start')?.value || '';
  if (!start) {
    box.innerHTML = `<b>$</b> todo.set --plain --date ${escapeHtml(date)} ` +
      '(仅待办，不设时间)';
    return;
  }
  const { end, autoFixed } = resolveEventEnd(form, start);
  const rem = form.querySelector('input[name="reminder"]:checked')?.value;
  const repeat = form.querySelector('input[name="repeat"]:checked')?.value;
  const repTag = repeat && repeat !== '不重复'
    ? ` --repeat ${escapeHtml(repeat)}`
    : '';
  const fixHint = autoFixed ? ' (自动顺延 +30m)' : '';
  const flag = EVENT_REMINDER_FLAGS[rem || 'notify'] || '--silent';
  box.innerHTML = `<b>$</b> event.set --date ${escapeHtml(date)} ` +
    `--window ${escapeHtml(start)}..${escapeHtml(end)}${fixHint}` +
    `${repTag} ${flag}`;
}

export function syncEventEndOnStartEdit(form, event) {
  if (event?.target?.id !== 'ev-start') {
    return;
  }
  const startEl = form.querySelector('#ev-start');
  const endEl = form.querySelector('#ev-end');
  if (startEl?.value && endEl?.value &&
      toMinutes(endEl.value) <= toMinutes(startEl.value)) {
    const nextEnd = minutesToHhmm(toMinutes(startEl.value) + 60);
    endEl.value = nextEnd;
    syncPickerDisplay(form, 'ev-end', nextEnd, 'time');
  }
}

function syncDialogShortcutStates(form, todayIso) {
  if (!form?.querySelectorAll) {
    return;
  }
  const evDate = form.querySelector('#ev-date')?.value || '';
  for (const btn of form.querySelectorAll('[data-date-offset]')) {
    const iso = addDaysIso(todayIso, Number(btn.dataset.dateOffset));
    setPressed(btn, evDate === iso);
  }
  const tdDate = form.querySelector('#td-date')?.value || '';
  for (const btn of form.querySelectorAll('[data-todo-date-offset]')) {
    const iso = addDaysIso(todayIso, Number(btn.dataset.todoDateOffset));
    setPressed(btn, tdDate === iso);
  }
  const s = form.querySelector('#ev-start')?.value;
  const e = form.querySelector('#ev-end')?.value;
  const dur = s && e ? toMinutes(e) - toMinutes(s) : -1;
  for (const btn of form.querySelectorAll('[data-dur-mins]')) {
    const active = dur === Number(btn.dataset.durMins);
    setPressed(btn, active);
  }
}

function syncEventTimelessDom(form) {
  const startEl = form.querySelector('#ev-start');
  if (!startEl) {
    return;
  }
  const timeless = !startEl.value;
  const hint = form.querySelector('[data-timeless-hint]');
  if (hint) {
    hint.hidden = !timeless;
  }
  const chip = form.querySelector('[data-timeless-todo]');
  if (chip) {
    setPressed(chip, timeless);
  }
  const durChips = form.querySelectorAll?.('[data-dur-mins]') || [];
  for (const btn of durChips) {
    btn.disabled = timeless;
  }
  const remRadios = form.querySelectorAll?.('input[name="reminder"]') || [];
  for (const radio of remRadios) {
    radio.disabled = timeless;
  }
}

export function updateFormDialogDom(form, fallbackDate) {
  if (form.dataset.kind === 'todo') {
    const target = form.querySelector(
      'input[name="target"]:checked'
    )?.value || 'none';
    const sched = form.querySelector(
      'input[name="schedule"]:checked'
    )?.value || '今天';
    syncTodoFieldVisibility(form, target, sched);
  }
  syncDialogShortcutStates(form, fallbackDate);
  syncEventTimelessDom(form);
  const box = form.querySelector('#cli-preview');
  if (!box) {
    return;
  }
  if (form.dataset.kind === 'agent') {
    const id = form.querySelector('#ag-id')?.value || '@agent';
    const url = form.querySelector('#ag-url')?.value || 'https://...';
    box.innerHTML = `<b>$</b> agent.set ${escapeHtml(id)} ` +
      `--url ${escapeHtml(url)}`;
    return;
  }
  if (form.dataset.kind === 'todo') {
    updateTodoFormDom(form, box, fallbackDate);
    return;
  }
  updateEventPreviewDom(form, box, fallbackDate);
}
