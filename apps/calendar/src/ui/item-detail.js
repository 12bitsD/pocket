import { isLocalSessionState, isRecurringTodo } from '../domain/todo-model.js';
import { animateRowExit } from './flip-motion.js';
import { requestActionConfirm } from './mobile-ux.js';
import {
  applyAlarmDateClick,
  applyAlarmRelativeClick,
  confirmInlineAlarm,
  defaultAlarmDraft,
  isPastLocalTime
} from './inline-alarm-editor.js';
import {
  handleInlineWheelPick,
  INLINE_TIME_CLICK_HANDLERS
} from './inline-time-editor.js';
import { buildItemDetailHtml } from './item-detail-view.js';
import {
  openQuickCardScoped,
  parseItemKey,
  switchPageExpansion,
  toggleItemExpansion
} from './item-expansion.js';
import { runSafely, showToast, showUndoToast } from './mobile-ux.js';

export {
  buildItemDetailHtml,
  confirmInlineAlarm,
  defaultAlarmDraft,
  parseItemKey,
  switchPageExpansion,
  toggleItemExpansion
};

const POLICY_OFFSETS = Object.freeze({ none: 0, notify: 10, alarm: 15 });
const DELETE_OPS = Object.freeze({
  event: Object.freeze({ remove: 'removeEvent', save: 'saveEvent' }),
  todo: Object.freeze({ remove: 'removeTodo', save: 'saveTodo' })
});

export function shouldConfirmLockedDelete(item, isLocal) {
  return Boolean(item?.locked) && Boolean(isLocal);
}

function findExpandedItem(ui) {
  const { kind, id } = parseItemKey(ui.expandedItemKey);
  const st = ui.store.getState();
  const list = kind === 'event' ? st.masterEvents : st.todos;
  const idKey = kind === 'event' ? 'event_id' : 'todo_id';
  return { kind, id, item: list.find((it) => String(it[idKey]) === id) };
}

function shortTitle(raw) {
  const clean = String(raw || '').trim() || '未命名';
  return clean.length > 12 ? `${clean.slice(0, 12)}…` : clean;
}

export function handleInlineDelete(ui, { kind, item }, btn, opts) {
  const local = isLocalSessionState(ui.store.getState());
  if (!opts?.confirmed && shouldConfirmLockedDelete(item, local)) {
    requestActionConfirm(ui, {
      key: 'delete-locked',
      title: '删除本机锁事项？',
      text: `「${shortTitle(item.title || item.text)}」已加本机锁，确认删除？`,
      run: () => handleInlineDelete(
        ui, { kind, item }, btn, { ...opts, confirmed: true }
      )
    });
    return null;
  }
  const isEvent = kind === 'event';
  const id = isEvent ? item.event_id : item.todo_id;
  const snap = { ...item, restore: true };
  delete snap.base_revision;
  delete snap.revision;
  ui.expandedItemKey = '';
  ui.inlineEdit = null;
  const label = isEvent ? '日程' : '待办';
  const title = shortTitle(item.title || item.text);
  const scoped = opts?.scope && opts.scope !== 'all';
  const row = btn?.closest?.('[data-item-key]');
  const ops = DELETE_OPS[kind];
  const call = animateRowExit(row, ui.doc, ui.store.getState())
    .then(() => ui.store[ops.remove](id, opts));
  if (scoped) {
    showToast(ui, `已删除 ${opts.instance_date.slice(5)} 这一场`);
  } else {
    showUndoToast(ui, `已删除${label}：${title}`, () => (
      ui.store[ops.save](snap)
    ));
  }
  return runSafely(ui, call, '', { trigger: btn });
}

function buildInlineDraft(ui, kind, item, mode) {
  if (mode === 'alarm') {
    return defaultAlarmDraft(Date.now(), ui.store.getState().todayIso);
  }
  if (mode === 'title') {
    return { title: item.title || item.text || '' };
  }
  if (mode === 'time') {
    const todayIso = ui.store.getState().todayIso;
    return kind === 'event'
      ? { time_hhmm: item.start_hhmm, end_hhmm: item.end_hhmm }
      : {
        time_hhmm: item.time_hhmm,
        once_date: item.once_date || todayIso,
        todayIso
      };
  }
  return null;
}

function openInlineMode(ui, kind, item, mode) {
  const key = `${kind}:${kind === 'event' ? item.event_id : item.todo_id}`;
  ui.inlineEdit = {
    key,
    mode,
    draft: buildInlineDraft(ui, kind, item, mode),
    wheelOpen: mode === 'time',
    timeTarget: 'start'
  };
  ui.render();
  if (mode === 'title') {
    ui.doc?.querySelector?.('#inline-title-input')?.select?.();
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

function saveInlineTitle(ui, kind, item, btn) {
  const input = ui.doc?.querySelector?.('#inline-title-input');
  const next = String(input?.value ?? ui.inlineEdit?.draft?.title ?? '').trim();
  if (!next) {
    showToast(ui, '标题不能为空', { kind: 'error' });
    return;
  }
  ui.inlineEdit = null;
  const call = kind === 'event'
    ? ui.store.saveEvent({ event_id: item.event_id, title: next })
    : ui.store.saveTodo({ todo_id: item.todo_id, text: next });
  runSafely(ui, call, '标题已更新', { trigger: btn });
}

export function submitInlineTitleForm(ui, btn) {
  const { kind, item } = findExpandedItem(ui);
  if (item) {
    saveInlineTitle(ui, kind, item, btn);
  }
}

function isRecurringItem(kind, item) {
  return kind === 'event'
    ? Boolean(item.repeat_rule && item.repeat_rule !== 'none')
    : isRecurringTodo(item);
}

function runDetailAction(ui, { kind, item, action }, btn, scopeOpts) {
  if (action === 'edit') {
    const id = kind === 'event' ? item.event_id : item.todo_id;
    if (scopeOpts?.scope && scopeOpts.scope !== 'all') {
      openQuickCardScoped(ui, kind, id, scopeOpts);
      return;
    }
    ui.openModal(kind, id);
  } else if (action === 'delete') {
    handleInlineDelete(ui, { kind, item }, btn, scopeOpts);
  } else if (action === 'alarm-confirm') {
    confirmInlineAlarm(ui, item, ui.inlineEdit.draft, btn);
  } else if (action === 'time-confirm') {
    saveInlineTime(ui, kind, item, btn);
  } else if (action === 'title-confirm') {
    saveInlineTitle(ui, kind, item, btn);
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

function handleScopeClick(ui, btn) {
  const pending = ui.pendingConfirm;
  const { kind, item } = findExpandedItem(ui);
  const { date } = parseItemKey(ui.expandedItemKey);
  ui.pendingConfirm = null;
  if (!pending || !item) {
    ui.render();
    return;
  }
  runDetailAction(ui, { kind, item, action: pending.action }, btn, {
    scope: btn.dataset.scope,
    instance_date: date || ui.store.getState().todayIso
  });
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
  Object.freeze(['[data-scope]', handleScopeClick]),
  Object.freeze(['[data-confirm-ok]', handleConfirmOk]),
  Object.freeze(['[data-confirm-cancel]', handleConfirmCancel]),
  Object.freeze(['[data-skip-next]', handleSkipNextClick]),
  ...INLINE_TIME_CLICK_HANDLERS,
  Object.freeze(['[data-inline-reminder]', handleReminderClick]),
  Object.freeze(['[data-alarm-rel]', applyAlarmRelativeClick]),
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
