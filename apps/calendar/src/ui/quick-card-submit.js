import { localDateTimeMs } from '../domain/date-time.js';
import { isLocalSessionState } from '../domain/todo-model.js';
import { runSafely, showToast } from './mobile-ux.js';
import { findExistingItem } from './quick-card-draft.js';
import { formatDurationLabel } from './quick-card-view.js';

const ONCE_REPEATS = Object.freeze(['今天', '明天', '指定日期']);

function buildEventSaveCall(ui, { editId, draft }) {
  return ui.store.saveEvent({
    event_id: editId,
    title: draft.title,
    event_date: draft.date,
    start_hhmm: draft.start,
    end_hhmm: draft.end,
    reminder: draft.reminder,
    reminder_offset_minutes: draft.reminderOffset,
    repeat: draft.repeat,
    location: draft.location
  });
}

function buildQuickCardSaveCall(ui) {
  const card = ui.quickCard;
  const { editId, draft } = card;
  if (card.kind === 'event') {
    return buildEventSaveCall(ui, card);
  }
  if (draft.route === 'none') {
    return ui.store.saveTodo({
      todo_id: editId,
      text: draft.title,
      assignee: 'none',
      once_date: draft.date || null,
      tags: draft.tags
    });
  }
  const isLocal = isLocalSessionState(ui.store.getState());
  const isOnce = ONCE_REPEATS.includes(draft.repeat);
  return ui.store.saveTodo({
    todo_id: editId,
    text: draft.title,
    assignee: draft.route,
    schedule: isOnce ? '指定日期' : draft.repeat,
    time_hhmm: draft.start,
    once_date: draft.date,
    weekly_dow: draft.weeklyDow,
    locked: draft.route === '@me' && isLocal && draft.locked,
    tags: draft.tags
  });
}

function buildSaveSuccessMessage(kind, draft) {
  if (kind === 'event') {
    const dur = formatDurationLabel(draft.start, draft.end);
    return `日程已保存 · ${draft.start}–${draft.end} (${dur})`;
  }
  return draft.route === '@me' ? `已设闹钟 · ${draft.start}` : '待办已保存';
}

function validateTodoSubmit(ui) {
  const card = ui.quickCard;
  const draft = card.draft;
  const st = ui.store.getState();
  const existing = findExistingItem(st, 'todo', card.editId);
  if (existing?.locked && !isLocalSessionState(st)) {
    showToast(ui, '本机锁条目仅可在手机本机修改');
    return false;
  }
  if (draft.route === 'none' || !ONCE_REPEATS.includes(draft.repeat)) {
    return true;
  }
  const nowMs = ui.store.now ? ui.store.now() : Date.now();
  const fireMs = localDateTimeMs(draft.date, draft.start);
  if (!Number.isFinite(fireMs) || fireMs <= nowMs) {
    showToast(ui, '该时间已过，请选择稍晚时间或明天');
    return false;
  }
  return true;
}

export function submitQuickCard(ui, onSaved) {
  const card = ui.quickCard;
  if (!card || !card.draft.title.trim()) {
    return null;
  }
  if (card.kind === 'todo' && !validateTodoSubmit(ui)) {
    return null;
  }
  const label = buildSaveSuccessMessage(card.kind, card.draft);
  const submitBtn = ui.doc.querySelector('#quick-card .qc-save');
  return runSafely(ui, buildQuickCardSaveCall(ui), label, {
    trigger: submitBtn,
    onOk: onSaved
  });
}
