import { addDaysIso, escapeHtml } from '../domain/date-time.js';
import { CARET_DOWN_ICON } from './icons.js';
import { buildTimeWheelHtml } from './picker-views.js';
import { buildDateFieldHtml } from './pickers.js';

export const INLINE_TIME_ID = 'inline-time';
export const INLINE_STEP_ATTR = 'data-inline-step';
export const INLINE_END_STEP_ATTR = 'data-inline-end-step';

const INLINE_TIME_PRESETS = Object.freeze(['09:00', '14:00', '18:00']);

function buildAlarmDatePickerHtml(draft) {
  if (draft.schedule !== '指定日期' || !draft.showCalendar) {
    return '';
  }
  return buildDateFieldHtml({
    id: 'inline-alarm-date',
    name: 'inlineAlarmDate',
    value: draft.once_date,
    ariaLabel: '闹钟日期'
  });
}

function buildInlineWheelSlotHtml(edit, activeVal, isEnd) {
  if (!edit.wheelOpen) {
    return '';
  }
  const wheel = buildTimeWheelHtml(INLINE_TIME_ID, activeVal, {
    stepAttr: isEnd ? INLINE_END_STEP_ATTR : INLINE_STEP_ATTR,
    presets: isEnd ? [] : INLINE_TIME_PRESETS
  });
  return `<div class="inline-wheel-slot" data-wheel-slot="${INLINE_TIME_ID}">` +
    `${wheel}</div>`;
}

export function buildAlarmEditorHtml(draft, todayIso, edit = draft) {
  const tomorrowIso = addDaysIso(todayIso, 1);
  return `<div class="inline-editor">
    <div class="inline-editor-head">
      <span>设为 <b>@me 响铃</b></span>
      <div class="ghost-row">
        <button class="ghost-chip" type="button" data-alarm-date="${todayIso}"
          aria-pressed="${draft.once_date === todayIso}">今天</button>
        <button class="ghost-chip" type="button" data-alarm-date="${tomorrowIso}"
          aria-pressed="${draft.once_date === tomorrowIso}">明天</button>
        <button class="ghost-chip" type="button" data-alarm-date="pick"
          aria-pressed="${Boolean(draft.showCalendar)}">选日期</button>
      </div>
    </div>
    ${buildAlarmDatePickerHtml(draft)}
    <div class="stepper-line">
      <button class="step-chip" type="button" ${INLINE_STEP_ATTR}="-15">−15m</button>
      <button class="stepper-val inline-time-toggle" type="button"
        data-inline-wheel aria-expanded="${Boolean(edit.wheelOpen)}">` +
        `<span data-inline-single-label>${escapeHtml(draft.time_hhmm)}</span>` +
        `${CARET_DOWN_ICON}</button>
      <button class="step-chip" type="button" ${INLINE_STEP_ATTR}="15">+15m</button>
      <button class="cmd-primary mini" type="button"
        data-detail-action="alarm-confirm">确定</button>
    </div>
    ${buildInlineWheelSlotHtml(edit, draft.time_hhmm, false)}
  </div>`;
}

export function buildTimeEditorHtml(draft, edit = draft) {
  const isEvent = Boolean(draft.end_hhmm);
  const target = edit.timeTarget === 'end' && isEvent ? 'end' : 'start';
  const isEnd = target === 'end';
  const stepAttr = isEnd ? INLINE_END_STEP_ATTR : INLINE_STEP_ATTR;
  const activeVal = isEnd ? draft.end_hhmm : draft.time_hhmm;
  const timeLabel = isEvent
    ? `<button class="step-chip ${isEnd ? '' : 'on'}" type="button"
        data-inline-target="start">始 ` +
        `<span data-inline-start-label>${escapeHtml(draft.time_hhmm)}</span></button>
      <button class="step-chip ${isEnd ? 'on' : ''}" type="button"
        data-inline-target="end">终 ` +
        `<span data-inline-end-label>${escapeHtml(draft.end_hhmm)}</span></button>`
    : `<button class="stepper-val inline-time-toggle" type="button"
        data-inline-wheel aria-expanded="${Boolean(edit.wheelOpen)}">` +
        `<span data-inline-single-label>${escapeHtml(draft.time_hhmm)}</span>` +
        `${CARET_DOWN_ICON}</button>`;
  return `<div class="inline-editor">
    <div class="stepper-line">
      <button class="step-chip" type="button" ${stepAttr}="-15">−15m</button>
      ${timeLabel}
      <button class="step-chip" type="button" ${stepAttr}="15">+15m</button>
      <button class="cmd-primary mini" type="button"
        data-detail-action="time-confirm">保存</button>
    </div>
    ${buildInlineWheelSlotHtml(edit, activeVal, isEnd)}
  </div>`;
}

export function buildReminderEditorHtml(current, offset) {
  const notifyLabel = current === 'notify' && (offset ?? 10) !== 10
    ? '重置 -10m'
    : '通知 -10m';
  const opts = [['none', '不提醒'], ['notify', notifyLabel], ['alarm', '响铃']];
  const btns = opts.map(([val, label]) => (
    `<button class="tray-btn" type="button" data-inline-reminder="${val}" ` +
    `aria-pressed="${current === val}">${label}</button>`
  )).join('');
  return `<div class="inline-editor"><div class="seg-choices cols-3">` +
    `${btns}</div></div>`;
}

export function buildInlineEditorHtml(kind, item, state, ui) {
  const edit = ui?.inlineEdit;
  const idKey = kind === 'event' ? 'event_id' : 'todo_id';
  if (!edit || edit.key !== `${kind}:${item[idKey]}`) {
    return '';
  }
  if (edit.mode === 'alarm') {
    return buildAlarmEditorHtml(edit.draft, state.todayIso, edit);
  }
  if (edit.mode === 'time') {
    return buildTimeEditorHtml(edit.draft, edit);
  }
  if (edit.mode === 'reminder') {
    return buildReminderEditorHtml(
      item.reminder_policy, item.reminder_offset_minutes
    );
  }
  return '';
}
