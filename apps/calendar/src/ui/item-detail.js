import { isRecurringTodo } from '../domain/todo-model.js';
import { closeMoreMenu } from './extra-handlers.js';
import {
  applyAlarmDateClick,
  confirmInlineAlarm,
  defaultAlarmDraft,
  isPastLocalTime
} from './inline-alarm-editor.js';
import {
  handleInlineWheelPick,
  INLINE_TIME_CLICK_HANDLERS
} from './inline-time-editor.js';
import { buildItemDetailHtml } from './item-detail-view.js';
import { runSafely, showToast, showUndoToast } from './mobile-ux.js';

export { buildItemDetailHtml, confirmInlineAlarm, defaultAlarmDraft };

const POLICY_OFFSETS = Object.freeze({ none: 0, notify: 10, alarm: 15 });

function scrollExpandedIntoView(ui, id) {
  const baseId = String(id).split('@')[0];
  const detail = ui.doc?.querySelector?.(`[data-detail-id="${baseId}"]`);
  if (typeof detail?.scrollIntoView === 'function') {
    detail.scrollIntoView({ block: 'nearest' });
  }
}

export function toggleItemExpansion(ui, kind, id) {
  closeMoreMenu(ui);
  const key = `${kind}:${id}`;
  ui.expandedItemKey = ui.expandedItemKey === key ? '' : key;
  ui.inlineEdit = null;
  ui.pendingConfirm = null;
  ui.render();
  if (ui.expandedItemKey) {
    scrollExpandedIntoView(ui, id);
  }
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
  ui.inlineEdit = {
    key,
    mode,
    draft,
    wheelOpen: mode === 'time',
    timeTarget: 'start'
  };
  ui.render();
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

function isRecurringItem(kind, item) {
  return kind === 'event'
    ? Boolean(item.repeat_rule && item.repeat_rule !== 'none')
    : isRecurringTodo(item);
}

function runDetailAction(ui, { kind, item, action }, btn) {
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

function applyDetailAction(ui, action, btn) {
  const { kind, item } = findExpandedItem(ui);
  if (!item) {
    return;
  }
  const needsScope = (action === 'delete' || action === 'edit') &&
    isRecurringItem(kind, item);
  if (needsScope) {
    const id = kind === 'event' ? item.event_id : item.todo_id;
    ui.inlineEdit = null;
    ui.pendingConfirm = {
      kind: `recurring-${action}`,
      key: `${kind}:${id}`,
      action
    };
    ui.render();
    return;
  }
  runDetailAction(ui, { kind, item, action }, btn);
}

function handleConfirmOk(ui, btn) {
  const pending = ui.pendingConfirm;
  const { kind, item } = findExpandedItem(ui);
  ui.pendingConfirm = null;
  if (!pending || !item) {
    ui.render();
    return;
  }
  runDetailAction(ui, { kind, item, action: pending.action }, btn);
}

function handleConfirmCancel(ui) {
  ui.pendingConfirm = null;
  ui.render();
}

function handleSkipNextClick(ui, btn) {
  runSafely(ui, ui.store.toggleSkipNext(btn.dataset.skipNext),
    '已更新跳过状态', { trigger: btn });
}

function handleReminderClick(ui, btn) {
  const { kind, item } = findExpandedItem(ui);
  if (kind !== 'event' || !item) {
    return;
  }
  const policy = btn.dataset.inlineReminder;
  const offset = btn.dataset.reminderOffset !== undefined
    ? Number(btn.dataset.reminderOffset)
    : POLICY_OFFSETS[policy] ?? 10;
  ui.inlineEdit = null;
  runSafely(ui, ui.store.saveEvent({
    event_id: item.event_id,
    reminder_policy: policy,
    reminder_offset_minutes: offset
  }), '提醒已更新', { trigger: btn });
}

const DETAIL_CLICK_HANDLERS = Object.freeze([
  Object.freeze(['[data-confirm-ok]', handleConfirmOk]),
  Object.freeze(['[data-confirm-cancel]', handleConfirmCancel]),
  Object.freeze(['[data-skip-next]', handleSkipNextClick]),
  ...INLINE_TIME_CLICK_HANDLERS,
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
  if (ui.inlineEdit?.wheelOpen && handleInlineWheelPick(ui, event)) {
    return true;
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
