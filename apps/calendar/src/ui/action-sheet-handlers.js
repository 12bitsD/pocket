import {
  addDaysIso,
  localDateTimeMs,
  minutesToHhmm,
  toMinutes
} from '../domain/date-time.js';
import { isLocalSessionState, isRecurringTodo } from '../domain/todo-model.js';
import {
  bindLongPress,
  buildCreateActionSheetHtml,
  buildRowActionSheetHtml
} from './action-sheet.js';
import { closeFormDialog, openFormDialog } from './dialogs.js';
import { parseItemKey } from './item-expansion.js';
import { runSafely, showToast } from './mobile-ux.js';
import { openQuickCard } from './quick-card.js';

const MAX_END_MINS = 23 * 60 + 45;

export function openCreateActionSheet(ui) {
  openFormDialog(ui, {
    kind: 'action-sheet',
    title: '快捷新建',
    html: buildCreateActionSheetHtml()
  });
}

export function openRowActionSheet(ui, rowEl) {
  const key = rowEl?.getAttribute?.('data-item-key') || '';
  const { kind, id } = parseItemKey(key);
  const st = ui.store.getState();
  const list = kind === 'event' ? st.masterEvents : st.todos;
  const idKey = kind === 'event' ? 'event_id' : 'todo_id';
  const item = list.find((it) => String(it[idKey]) === id);
  if (!item) {
    return;
  }
  openFormDialog(ui, {
    kind: 'action-sheet',
    title: item.title || item.text || '条目操作',
    html: buildRowActionSheetHtml(kind, item)
  });
}

function closeActionSheet(ui) {
  ui.dialogDirty = false;
  closeFormDialog(ui.doc);
}

function computePostponedEvent(item) {
  if (item.all_day) {
    return {
      event_date: addDaysIso(item.event_date, 1),
      all_day: true
    };
  }
  const dur = Math.max(
    15, toMinutes(item.end_hhmm) - toMinutes(item.start_hhmm)
  );
  const origMs = localDateTimeMs(item.event_date, item.start_hhmm);
  const dt = new Date(origMs + 3_600_000);
  const dayDelta = dt.getDate() !== new Date(origMs).getDate() ? 1 : 0;
  const rawMins = dt.getHours() * 60 + dt.getMinutes();
  const clamped = Math.max(0, Math.min(MAX_END_MINS - dur, rawMins));
  return {
    event_date: addDaysIso(item.event_date, dayDelta),
    start_hhmm: minutesToHhmm(clamped),
    end_hhmm: minutesToHhmm(clamped + dur)
  };
}

export function computePostponedSchedule(item) {
  if (!item.todo_id) {
    return computePostponedEvent(item);
  }
  if (!item.once_date || !item.time_hhmm || isRecurringTodo(item)) {
    return null;
  }
  const ms = localDateTimeMs(item.once_date, item.time_hhmm) + 3_600_000;
  const dt = new Date(ms);
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  const iso = `${dt.getFullYear()}-${mm}-${dd}`;
  const hhmm = minutesToHhmm(dt.getHours() * 60 + dt.getMinutes());
  return { schedule: '指定日期', once_date: iso, time_hhmm: hhmm };
}

function occurrenceScope(kind, date, item) {
  if (kind === 'event' && date && item.repeat_rule &&
      item.repeat_rule !== 'none') {
    return { scope: 'single', instance_date: date };
  }
  return undefined;
}

function postponeItemByHour(ui, rawKey) {
  const { kind, id, date } = parseItemKey(rawKey);
  const st = ui.store.getState();
  const list = kind === 'event' ? st.masterEvents : st.todos;
  const idKey = kind === 'event' ? 'event_id' : 'todo_id';
  const item = list.find((it) => String(it[idKey]) === id);
  const patch = item ? computePostponedSchedule(item) : null;
  if (!patch) {
    return;
  }
  if (item.locked && !isLocalSessionState(st)) {
    showToast(ui, '本机锁条目仅可在手机本机修改', { kind: 'error' });
    return;
  }
  const scope = occurrenceScope(kind, date, item);
  const call = kind === 'event'
    ? ui.store.saveEvent({
      event_id: item.event_id, ...patch, ...scope
    })
    : ui.store.saveTodo({ todo_id: item.todo_id, ...patch });
  runSafely(ui, call, '已推迟 1 小时');
}

function convertEventToTodo(ui, eventId) {
  const { date } = parseItemKey(`event:${eventId}`);
  const ev = ui.store.getState().masterEvents.find(
    (e) => String(e.event_id) === eventId
  );
  if (!ev) {
    return;
  }
  const scope = occurrenceScope('event', date, ev);
  const call = ui.store.saveTodo({
    text: ev.title,
    assignee: 'none',
    once_date: scope?.instance_date || ev.event_date || null
  }).then((saved) => (
    saved ? ui.store.removeEvent(ev.event_id, scope) : null
  ));
  runSafely(ui, call, '已转为待办并移除原日程');
}

export function handleActionSheetClick(ui, ev) {
  const t = ev.target;
  const createBtn = t.closest?.('[data-sheet-create]');
  if (createBtn) {
    closeActionSheet(ui);
    const route = createBtn.dataset.sheetCreate;
    openQuickCard(ui, route === 'event' ? 'event' : 'todo', null, route);
    return true;
  }
  const copyBtn = t.closest?.('[data-sheet-copy]');
  if (copyBtn) {
    closeActionSheet(ui);
    const clip = globalThis?.navigator?.clipboard;
    runSafely(ui, clip?.writeText(copyBtn.dataset.sheetCopy), '已复制标题');
    return true;
  }
  const postponeBtn = t.closest?.('[data-sheet-postpone]');
  if (postponeBtn) {
    closeActionSheet(ui);
    postponeItemByHour(ui, postponeBtn.dataset.sheetPostpone);
    return true;
  }
  const todoBtn = t.closest?.('[data-sheet-to-todo]');
  if (todoBtn) {
    closeActionSheet(ui);
    convertEventToTodo(ui, todoBtn.dataset.sheetToTodo);
    return true;
  }
  return false;
}

export function bindActionSheetGestures(ui) {
  const doc = ui.doc;
  bindLongPress(doc.querySelector('.topbar'), '#create-button', () => {
    openCreateActionSheet(ui);
  });
  bindLongPress(doc.querySelector('#content'), '[data-item-key]', (row) => {
    openRowActionSheet(ui, row);
  });
}
