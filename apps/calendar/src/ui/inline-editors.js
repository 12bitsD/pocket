import { addDaysIso, escapeHtml } from '../domain/date-time.js';
import { CARET_DOWN_ICON } from './icons.js';
import { buildTimeWheelHtml } from './picker-views.js';
import { buildDateFieldHtml } from './pickers.js';

export const INLINE_TIME_ID = 'inline-time';
export const INLINE_STEP_ATTR = 'data-inline-step';
export const INLINE_END_STEP_ATTR = 'data-inline-end-step';

const INLINE_TIME_PRESETS = Object.freeze(['09:00', '14:00', '18:00']);
const DURATION_CHOICES = Object.freeze([
  Object.freeze([30, '30分钟']),
  Object.freeze([60, '1小时']),
  Object.freeze([120, '2小时'])
]);
const REMINDER_CHOICES = Object.freeze([
  Object.freeze({ policy: 'none', offset: 0, label: '不提醒' }),
  Object.freeze({ policy: 'notify', offset: 0, label: '准点通知' }),
  Object.freeze({ policy: 'notify', offset: 5, label: '通知 -5m' }),
  Object.freeze({ policy: 'notify', offset: 10, label: '通知 -10m' }),
  Object.freeze({ policy: 'notify', offset: 30, label: '通知 -30m' }),
  Object.freeze({ policy: 'alarm', offset: 0, label: '准点响铃' }),
  Object.freeze({ policy: 'alarm', offset: 10, label: '响铃 -10m' }),
  Object.freeze({ policy: 'alarm', offset: 15, label: '响铃 -15m' }),
  Object.freeze({ policy: 'alarm', offset: 30, label: '响铃 -30m' })
]);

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

function buildDurationChipsHtml(isEnd) {
  if (!isEnd) {
    return '';
  }
  return DURATION_CHOICES.map(([mins, label]) => (
    `<button class="picker-preset-btn" type="button" ` +
    `data-inline-duration="${mins}">${label}</button>`
  )).join('');
}

function buildInlineWheelSlotHtml(edit, activeVal, isEnd) {
  if (!edit.wheelOpen) {
    return '';
  }
  const wheel = buildTimeWheelHtml(INLINE_TIME_ID, activeVal, {
    stepAttr: isEnd ? INLINE_END_STEP_ATTR : INLINE_STEP_ATTR,
    presets: isEnd ? [] : INLINE_TIME_PRESETS,
    extraChipsHtml: buildDurationChipsHtml(isEnd)
  });
  return `<div class="inline-wheel-slot" data-wheel-slot="${INLINE_TIME_ID}">` +
    `${wheel}</div>`;
}

function buildStepBtnHtml(stepAttr, delta, hidden) {
  if (hidden) {
    return '';
  }
  const label = delta < 0 ? '−15m' : '+15m';
  return `<button class="step-chip" type="button" ` +
    `${stepAttr}="${delta}">${label}</button>`;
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
    <div class="inline-actions alarm-rel-row">
      <button class="ghost-chip" type="button" data-alarm-rel="15">+15m 后</button>
      <button class="ghost-chip" type="button" data-alarm-rel="30">+30m 后</button>
      <button class="ghost-chip" type="button" data-alarm-rel="60">+1h 后</button>
    </div>
    <div class="stepper-line">
      ${buildStepBtnHtml(INLINE_STEP_ATTR, -15, Boolean(edit.wheelOpen))}
      <button class="stepper-val inline-time-toggle" type="button"
        data-inline-wheel aria-expanded="${Boolean(edit.wheelOpen)}">` +
        `<span data-inline-single-label>${escapeHtml(draft.time_hhmm)}</span>` +
        `${CARET_DOWN_ICON}</button>
      ${buildStepBtnHtml(INLINE_STEP_ATTR, 15, Boolean(edit.wheelOpen))}
      <button class="cmd-primary mini" type="button"
        data-detail-action="alarm-confirm">设为闹钟</button>
    </div>
    ${buildInlineWheelSlotHtml(edit, draft.time_hhmm, false)}
  </div>`;
}

function buildRangeButtonsHtml(draft, isEnd) {
  return `<button class="step-chip inline-range-btn ${isEnd ? '' : 'on'}"
      type="button" data-inline-target="start">开始 ` +
      `<span data-inline-start-label>${escapeHtml(draft.time_hhmm)}</span></button>
    <button class="step-chip inline-range-btn ${isEnd ? 'on' : ''}"
      type="button" data-inline-target="end">结束 ` +
      `<span data-inline-end-label>${escapeHtml(draft.end_hhmm)}</span></button>`;
}

export function buildTimeEditorHtml(draft, edit = draft) {
  const isEvent = Boolean(draft.end_hhmm);
  const isEnd = edit.timeTarget === 'end' && isEvent;
  const stepAttr = isEnd ? INLINE_END_STEP_ATTR : INLINE_STEP_ATTR;
  const activeVal = isEnd ? draft.end_hhmm : draft.time_hhmm;
  const timeLabel = isEvent
    ? buildRangeButtonsHtml(draft, isEnd)
    : `<button class="stepper-val inline-time-toggle" type="button"
        data-inline-wheel aria-expanded="${Boolean(edit.wheelOpen)}">` +
        `<span data-inline-single-label>${escapeHtml(draft.time_hhmm)}</span>` +
        `${CARET_DOWN_ICON}</button>`;
  const hideSteps = Boolean(edit.wheelOpen);
  const lineCls = hideSteps ? 'stepper-line compact' : 'stepper-line';
  return `<div class="inline-editor">
    <div class="${lineCls}">
      ${buildStepBtnHtml(stepAttr, -15, hideSteps)}
      ${timeLabel}
      ${buildStepBtnHtml(stepAttr, 15, hideSteps)}
      <button class="cmd-primary mini" type="button"
        data-detail-action="time-confirm">保存</button>
    </div>
    ${buildInlineWheelSlotHtml(edit, activeVal, isEnd)}
  </div>`;
}

export function buildReminderEditorHtml(current, offset) {
  const curOffset = offset ?? 10;
  const btns = REMINDER_CHOICES.map((opt) => {
    const on = current === opt.policy &&
      (opt.policy === 'none' || curOffset === opt.offset);
    return `<button class="tray-btn" type="button" ` +
      `data-inline-reminder="${opt.policy}" ` +
      `data-reminder-offset="${opt.offset}" ` +
      `aria-pressed="${on}">${opt.label}</button>`;
  }).join('');
  return `<div class="inline-editor"><div class="seg-choices reminder-grid">` +
    `${btns}</div></div>`;
}

function buildTitleEditorHtml(draft) {
  return `<form class="inline-editor inline-title-form" ` +
    `data-inline-title-form>
    <input id="inline-title-input" name="title" maxlength="200" required
      aria-label="修改标题" value="${escapeHtml(draft.title)}">
    <button class="cmd-primary mini" type="submit"
      data-detail-action="title-confirm">保存</button>
  </form>`;
}

export function buildInlineEditorHtml(kind, item, state, ui) {
  const edit = ui?.inlineEdit;
  const idKey = kind === 'event' ? 'event_id' : 'todo_id';
  if (!edit || edit.key !== `${kind}:${item[idKey]}`) {
    return '';
  }
  if (edit.mode === 'title') {
    return buildTitleEditorHtml(edit.draft);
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
