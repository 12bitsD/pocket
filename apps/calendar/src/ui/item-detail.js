import {
  addDaysIso,
  localDateTimeMs,
  minutesToHhmm,
  toMinutes
} from '../domain/date-time.js';
import { isRecurringTodo } from '../domain/todo-model.js';
import { closeMoreMenu } from './extra-handlers.js';
import { buildItemDetailHtml } from './item-detail-view.js';
import { runSafely, showToast, showUndoToast } from './mobile-ux.js';

export { buildItemDetailHtml };

const POLICY_OFFSETS = Object.freeze({ none: 0, notify: 10, alarm: 15 });

function isPastLocalTime(ui, iso, hhmm) {
  const nowMs = ui.store.now ? ui.store.now() : Date.now();
  const fireMs = localDateTimeMs(iso, hhmm);
  return !Number.isFinite(fireMs) || fireMs <= nowMs;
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

export function toggleItemExpansion(ui, kind, id) {
  closeMoreMenu(ui);
  const key = `${kind}:${id}`;
  ui.expandedItemKey = ui.expandedItemKey === key ? '' : key;
  ui.inlineEdit = null;
  ui.render();
}

export async function confirmInlineAlarm(ui, item, draft, trigger) {
  if (isPastLocalTime(ui, draft.once_date, draft.time_hhmm)) {
    showToast(ui, '该时间已过，请选择稍晚时间或明天');
    return false;
  }
  const call = ui.store.saveTodo({
    todo_id: item.todo_id,
    assignee: '@me',
    schedule: draft.schedule,
    time_hhmm: draft.time_hhmm,
    once_date: draft.once_date,
    done: false,
    enabled: true,
    skip_next: false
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
  const [kind, rawId] = String(ui.expandedItemKey || '').split(':');
  const id = String(rawId || '').split('@')[0];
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
      : { time_hhmm: item.time_hhmm, once_date: item.once_date };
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
    const total = toMinutes(draft.time_hhmm) + delta;
    const next = ((total % 1440) + 1440) % 1440;
    if (draft.once_date && total >= 1440) {
      draft.once_date = addDaysIso(draft.once_date, 1);
      draft.schedule = '指定日期';
    }
    draft.time_hhmm = minutesToHhmm(next);
  }
}

function saveInlineTodoTime(ui, item, btn) {
  const draft = ui.inlineEdit.draft;
  const onceDate = draft.once_date || item.once_date;
  const activeOnce = !isRecurringTodo(item) && item.assignee !== 'none';
  if (activeOnce && isPastLocalTime(ui, onceDate, draft.time_hhmm)) {
    showToast(ui, '该时间已过，请选择稍晚时间或明天');
    return;
  }
  const patch = { todo_id: item.todo_id, time_hhmm: draft.time_hhmm };
  if (onceDate && onceDate !== item.once_date) {
    patch.schedule = '指定日期';
    patch.once_date = onceDate;
  }
  ui.inlineEdit = null;
  runSafely(ui, ui.store.saveTodo(patch), '时间已更新', { trigger: btn });
}

function saveInlineTime(ui, kind, item, btn) {
  if (kind === 'todo') {
    saveInlineTodoTime(ui, item, btn);
    return;
  }
  const draft = ui.inlineEdit.draft;
  const call = ui.store.saveEvent({
    event_id: item.event_id,
    start_hhmm: draft.time_hhmm,
    end_hhmm: draft.end_hhmm
  });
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
  const policy = btn.dataset.inlineReminder;
  ui.inlineEdit = null;
  runSafely(ui, ui.store.saveEvent({
    event_id: item.event_id,
    reminder_policy: policy,
    reminder_offset_minutes: POLICY_OFFSETS[policy] ?? 10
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
