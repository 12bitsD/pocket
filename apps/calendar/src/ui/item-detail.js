import {
  describeAlarmStatus,
  formatRepeatLabel
} from '../domain/calendar-model.js';
import {
  addDaysIso,
  escapeHtml,
  localDateTimeMs,
  minutesToHhmm,
  toMinutes
} from '../domain/date-time.js';
import {
  describeTodoStatus,
  isLocalSessionState,
  isRecurringTodo,
  normalizeTodoTags
} from '../domain/todo-model.js';
import { buildInlineEditorHtml } from './inline-editors.js';
import { runSafely, showToast, showUndoToast } from './mobile-ux.js';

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

export function defaultAlarmDraft(nowMs, todayIso) {
  const now = new Date(nowMs);
  const mins = now.getHours() * 60 + now.getMinutes();
  const slot = Math.ceil((mins + 15) / 10) * 10;
  if (slot >= 1440) {
    return {
      schedule: '明天',
      once_date: addDaysIso(todayIso, 1),
      time_hhmm: '07:30'
    };
  }
  return {
    schedule: '指定日期',
    once_date: todayIso,
    time_hhmm: minutesToHhmm(slot)
  };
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

export function toggleItemExpansion(ui, kind, id) {
  const key = `${kind}:${id}`;
  ui.expandedItemKey = ui.expandedItemKey === key ? '' : key;
  ui.inlineEdit = null;
  ui.render();
}

export async function confirmInlineAlarm(ui, item, draft, trigger) {
  const st = ui.store.getState();
  const fireMs = localDateTimeMs(draft.once_date, draft.time_hhmm);
  if (draft.once_date === st.todayIso && fireMs <= Date.now()) {
    showToast(ui, '该时间已过，请选择稍晚时间或明天');
    return false;
  }
  const call = ui.store.saveTodo({
    todo_id: item.todo_id,
    assignee: '@me',
    schedule: draft.schedule,
    time_hhmm: draft.time_hhmm,
    once_date: draft.once_date
  });
  const res = await runSafely(
    ui, call, `已设闹钟 · ${draft.time_hhmm}`, { trigger }
  );
  if (res) {
    ui.expandedItemKey = '';
    ui.inlineEdit = null;
  }
  return Boolean(res);
}

function findExpandedItem(ui) {
  const [kind, id] = String(ui.expandedItemKey || '').split(':');
  const st = ui.store.getState();
  const list = kind === 'event' ? st.masterEvents : st.todos;
  const idKey = kind === 'event' ? 'event_id' : 'todo_id';
  return { kind, id, item: list.find((it) => String(it[idKey]) === id) };
}

function handleInlineDelete(ui, kind, item, btn) {
  const isEvent = kind === 'event';
  const id = isEvent ? item.event_id : item.todo_id;
  const removeFn = isEvent ? 'removeEvent' : 'removeTodo';
  const saveFn = isEvent ? 'saveEvent' : 'saveTodo';
  const snap = { ...item };
  delete snap[isEvent ? 'event_id' : 'todo_id'];
  delete snap.base_revision;
  ui.expandedItemKey = '';
  ui.inlineEdit = null;
  runSafely(ui, ui.store[removeFn](id), '', {
    trigger: btn,
    onOk: () => showUndoToast(
      ui, isEvent ? '日程已删除' : '待办已删除',
      () => ui.store[saveFn](snap)
    )
  });
}

function openInlineMode(ui, kind, item, mode) {
  const key = `${kind}:${kind === 'event' ? item.event_id : item.todo_id}`;
  let draft = null;
  if (mode === 'alarm') {
    draft = defaultAlarmDraft(Date.now(), ui.store.getState().todayIso);
  } else if (mode === 'time') {
    draft = kind === 'event'
      ? { time_hhmm: item.start_hhmm, end_hhmm: item.end_hhmm }
      : { time_hhmm: item.time_hhmm };
  }
  ui.inlineEdit = { key, mode, draft };
  ui.render();
}

function stepInlineDraft(ui) {
  const draft = ui.inlineEdit?.draft;
  if (!draft) {
    return;
  }
  const delta = Number(draft.stepDelta || 0);
  if (draft.end_hhmm) {
    const dur = toMinutes(draft.end_hhmm) - toMinutes(draft.time_hhmm);
    const nextStart = toMinutes(draft.time_hhmm) + delta;
    const maxStart = 23 * 60 + 45 - dur;
    const clamped = Math.max(0, Math.min(maxStart, nextStart));
    draft.time_hhmm = minutesToHhmm(clamped);
    draft.end_hhmm = minutesToHhmm(clamped + dur);
  } else {
    const next = (toMinutes(draft.time_hhmm) + delta + 1440) % 1440;
    draft.time_hhmm = minutesToHhmm(next);
  }
}

function saveInlineTime(ui, kind, item, btn) {
  const draft = ui.inlineEdit.draft;
  const call = kind === 'event'
    ? ui.store.saveEvent({
      event_id: item.event_id,
      start_hhmm: draft.time_hhmm,
      end_hhmm: draft.end_hhmm
    })
    : ui.store.saveTodo({ todo_id: item.todo_id, time_hhmm: draft.time_hhmm });
  ui.inlineEdit = null;
  runSafely(ui, call, '时间已更新', { trigger: btn });
}

function applyDetailAction(ui, action, btn) {
  const { kind, item } = findExpandedItem(ui);
  if (!item) {
    return;
  }
  if (action === 'edit') {
    const id = kind === 'event' ? item.event_id : item.todo_id;
    ui.openModal(kind, id);
  } else if (action === 'delete') {
    handleInlineDelete(ui, kind, item, btn);
  } else if (action === 'alarm-confirm') {
    confirmInlineAlarm(ui, item, ui.inlineEdit.draft, btn);
  } else if (action === 'time-confirm') {
    saveInlineTime(ui, kind, item, btn);
  } else {
    openInlineMode(ui, kind, item, action);
  }
}

function applyAlarmDateClick(ui, btn) {
  const draft = ui.inlineEdit?.draft;
  if (!draft) {
    return;
  }
  const val = btn.dataset.alarmDate;
  const todayIso = ui.store.getState().todayIso;
  if (val === 'pick') {
    draft.showCalendar = !draft.showCalendar;
    draft.schedule = '指定日期';
  } else {
    draft.once_date = val;
    draft.showCalendar = false;
    draft.schedule = val === addDaysIso(todayIso, 1) ? '明天' : '今天';
  }
  ui.render();
}

function handleSkipNextClick(ui, btn) {
  runSafely(ui, ui.store.toggleSkipNext(btn.dataset.skipNext),
    '已更新跳过状态', { trigger: btn });
}

function handleStepClick(ui, btn) {
  if (!ui.inlineEdit?.draft) {
    return;
  }
  ui.inlineEdit.draft.stepDelta = Number(btn.dataset.inlineStep);
  stepInlineDraft(ui);
  ui.render();
}

function handleReminderClick(ui, btn) {
  const { kind, item } = findExpandedItem(ui);
  if (kind !== 'event' || !item) {
    return;
  }
  ui.inlineEdit = null;
  runSafely(ui, ui.store.saveEvent({
    event_id: item.event_id,
    reminder_policy: btn.dataset.inlineReminder
  }), '提醒已更新', { trigger: btn });
}

const DETAIL_CLICK_HANDLERS = Object.freeze([
  Object.freeze(['[data-skip-next]', handleSkipNextClick]),
  Object.freeze(['[data-inline-step]', handleStepClick]),
  Object.freeze(['[data-inline-reminder]', handleReminderClick]),
  Object.freeze(['[data-alarm-date]', applyAlarmDateClick]),
  Object.freeze(['[data-detail-action]', (ui, btn) => applyDetailAction(
    ui, btn.dataset.detailAction, btn
  )])
]);

export function handleItemDetailClick(ui, event) {
  const target = event.target;
  if (!target?.closest || !ui.expandedItemKey) {
    return false;
  }
  for (const [selector, handler] of DETAIL_CLICK_HANDLERS) {
    const btn = target.closest(selector);
    if (btn) {
      handler(ui, btn);
      return true;
    }
  }
  return false;
}
