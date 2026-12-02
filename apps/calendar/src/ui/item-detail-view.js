import {
  describeAlarmStatus,
  formatRepeatLabel
} from '../domain/calendar-model.js';
import { escapeHtml } from '../domain/date-time.js';
import {
  isLocalSessionState,
  isRecurringTodo,
  normalizeTodoTags
} from '../domain/todo-model.js';
import { describeTodoStatus } from '../domain/todo-presenters.js';
import { buildInlineEditorHtml } from './inline-editors.js';

function formatEventReminder(ev) {
  if (ev.reminder_policy === 'alarm') {
    return '本机响铃';
  }
  if (ev.reminder_policy === 'notify') {
    return `通知 · 提前 ${ev.reminder_offset_minutes ?? 10} 分钟`;
  }
  return '不提醒';
}

function buildEventMetaLines(ev) {
  const span = `${ev.start_hhmm} – ${ev.end_hhmm}`;
  const lines = [`${span} · ${formatEventReminder(ev)}`];
  const repeat = formatRepeatLabel(ev.repeat_rule);
  if (repeat && repeat !== '不重复') {
    lines.push(repeat);
  }
  if (ev.location) {
    lines.push(`地点：${ev.location}`);
  }
  if (ev.reminder_policy === 'alarm' && ev.alarm_status) {
    const alarm = describeAlarmStatus(ev.alarm_status);
    lines.push(`响铃状态：${alarm.label || alarm.code}`);
  }
  if (ev.has_conflict) {
    lines.push('时间重叠');
  }
  return lines;
}

function buildTodoMetaLines(td, state) {
  const desc = describeTodoStatus(td, state.todayIso);
  const lines = [desc.subtitle];
  const tags = normalizeTodoTags(td.tags).map((t) => `#${t}`).join(' ');
  if (tags) {
    lines.push(tags);
  }
  if (td.locked) {
    lines.push('LOCKED · 本机锁');
  }
  if (td.result_summary) {
    lines.push(`↳ ${td.result_summary}`);
  }
  return lines;
}

function actionBtn(label, attr, extraCls) {
  return `<button class="cmd-quiet outlined mini ${extraCls || ''}" ` +
    `type="button" ${attr}>${label}</button>`;
}

function buildEventActionsHtml() {
  return actionBtn('改时间', 'data-detail-action="time"') +
    actionBtn('改提醒', 'data-detail-action="reminder"') +
    actionBtn('编辑', 'data-detail-action="edit"') +
    actionBtn('删除', 'data-detail-action="delete"', 'danger');
}

function canSkipNext(item) {
  return isRecurringTodo(item) && item.enabled && item.assignee !== 'none';
}

function buildRolePrimaryButtons(item, id, dis, cloud) {
  if (item.assignee === 'none') {
    return actionBtn('完成', `data-toggle-todo="${id}" ${dis}`) +
      actionBtn('定闹钟', `data-detail-action="alarm" ${dis}`, 'alarm');
  }
  if (item.assignee === '@me') {
    return actionBtn('改时间', `data-detail-action="time" ${dis}`);
  }
  return cloud ? actionBtn('立即触发', `data-trigger-todo="${id}" ${dis}`) : '';
}

function buildTodoActionsHtml(item, state) {
  const id = escapeHtml(item.todo_id);
  const blocked = Boolean(item.locked) && !isLocalSessionState(state);
  const dis = blocked ? 'disabled' : '';
  const cloud = state.mode === 'cloud';
  const primary = buildRolePrimaryButtons(item, id, dis, cloud);
  const skipLabel = item.skip_next ? '恢复下次' : '跳过下次';
  const skipBtn = canSkipNext(item)
    ? actionBtn(skipLabel, `data-skip-next="${id}" ${dis}`)
    : '';
  return primary + skipBtn +
    actionBtn('编辑', `data-detail-action="edit" ${dis}`) +
    actionBtn('删除', `data-detail-action="delete" ${dis}`, 'danger');
}

export function buildItemDetailHtml(kind, item, state, ui) {
  const idKey = kind === 'event' ? 'event_id' : 'todo_id';
  const id = escapeHtml(item[idKey]);
  const lines = kind === 'event'
    ? buildEventMetaLines(item)
    : buildTodoMetaLines(item, state);
  const metaHtml = lines.map((line) => (
    `<div class="detail-line">${escapeHtml(line)}</div>`
  )).join('');
  const actions = kind === 'event'
    ? buildEventActionsHtml()
    : buildTodoActionsHtml(item, state);
  return `<div class="inline-detail" data-detail-kind="${kind}" ` +
    `data-detail-id="${id}">
    <div class="detail-meta">${metaHtml}</div>
    ${buildInlineEditorHtml(kind, item, state, ui)}
    <div class="inline-actions">${actions}</div>
  </div>`;
}
