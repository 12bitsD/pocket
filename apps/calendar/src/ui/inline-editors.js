import { addDaysIso, escapeHtml } from '../domain/date-time.js';
import { buildDateFieldHtml } from './pickers.js';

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

export function buildAlarmEditorHtml(draft, todayIso) {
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
      <button class="step-chip" type="button" data-inline-step="-15">−15m</button>
      <span class="stepper-val">${escapeHtml(draft.time_hhmm)}</span>
      <button class="step-chip" type="button" data-inline-step="15">+15m</button>
      <button class="cmd-primary mini" type="button"
        data-detail-action="alarm-confirm">确定</button>
    </div>
  </div>`;
}

export function buildTimeEditorHtml(draft) {
  const endNote = draft.end_hhmm ? ` → ${escapeHtml(draft.end_hhmm)}` : '';
  return `<div class="inline-editor">
    <div class="stepper-line">
      <button class="step-chip" type="button" data-inline-step="-15">−15m</button>
      <span class="stepper-val">${escapeHtml(draft.time_hhmm)}${endNote}</span>
      <button class="step-chip" type="button" data-inline-step="15">+15m</button>
      <button class="cmd-primary mini" type="button"
        data-detail-action="time-confirm">保存</button>
    </div>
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
    return buildAlarmEditorHtml(edit.draft, state.todayIso);
  }
  if (edit.mode === 'time') {
    return buildTimeEditorHtml(edit.draft);
  }
  if (edit.mode === 'reminder') {
    return buildReminderEditorHtml(
      item.reminder_policy, item.reminder_offset_minutes
    );
  }
  return '';
}
