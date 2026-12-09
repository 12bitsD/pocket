import { buildEventSetParams } from '../domain/calendar-model.js';
import { addDaysIso, localDateTimeMs } from '../domain/date-time.js';
import {
  buildTodoSetParams,
  isAgentAssignee,
  isLocalSessionState,
  normalizeTodoTags
} from '../domain/todo-model.js';
import { runSafely, showToast } from './mobile-ux.js';
import { findExistingItem } from './quick-card-draft.js';
import { formatDurationLabel } from './quick-card-view.js';

const ONCE_REPEATS = Object.freeze(['今天', '明天', '指定日期']);

export function buildEventSaveCall(model) {
  const editId = model.editId;
  const draft = model.draft;
  const payload = {
    event_id: editId,
    title: draft.title,
    event_date: draft.date,
    start_hhmm: draft.start,
    end_hhmm: draft.end,
    all_day: Boolean(draft.allDay),
    notes: draft.notes || '',
    reminder: draft.reminder,
    reminder_offset_minutes: draft.reminderOffset,
    repeat: draft.repeat,
    location: draft.location
  };
  if (model.scope && model.scope !== 'all') {
    payload.scope = model.scope;
    payload.instance_date = model.instanceDate;
  }
  return payload;
}

function buildQuickCardSaveCall(ui) {
  const card = ui.quickCard;
  const { editId, draft } = card;
  if (card.kind === 'event') {
    return ui.store.saveEvent(buildEventSaveCall(card));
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

function hasMissingAlarmPermission(state, kind, draft) {
  const wantsAlarm = kind === 'event'
    ? draft.reminder === 'alarm'
    : draft.route === '@me';
  const perms = state.nativePermissions;
  return wantsAlarm && Boolean(perms) && !perms.exactAlarm;
}

function buildSaveSuccessMessage(ui, kind, draft) {
  const state = ui.store.getState();
  if (hasMissingAlarmPermission(state, kind, draft)) {
    return '已保存，但缺少精确闹钟权限，请到设置开启后才会准点响铃';
  }
  if (state.mode === 'cloud' && state.connectionStatus !== 'online') {
    return '已保存到本机，联网后自动同步';
  }
  if (kind === 'event') {
    const dur = formatDurationLabel(draft.start, draft.end);
    return `日程已保存 · ${draft.start}–${draft.end} ${dur}`;
  }
  if (draft.route === '@me') {
    let day = `${Number(draft.date?.slice(5, 7))}月${Number(draft.date?.slice(8, 10))}日`;
    if (draft.date === state.todayIso) {
      day = '今天';
    } else if (draft.date === addDaysIso(state.todayIso, 1)) {
      day = '明天';
    }
    return `已设${day} ${draft.start} 闹钟`;
  }
  return '待办已保存';
}

function sameJson(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function isEventUnchanged(draft, existing) {
  const next = buildEventSetParams({
    event_date: draft.date,
    start_hhmm: draft.start,
    end_hhmm: draft.end,
    title: draft.title,
    location: draft.location,
    all_day: draft.allDay,
    notes: draft.notes,
    repeat: draft.repeat,
    reminder: draft.reminder,
    reminder_offset_minutes: draft.reminderOffset
  }, existing);
  delete next.event_id;
  delete next.base_revision;
  const cur = buildEventSetParams({}, existing);
  delete cur.event_id;
  delete cur.base_revision;
  return sameJson(next, cur);
}

function resolveDraftSchedule(draft) {
  if (draft.route === 'none') {
    return undefined;
  }
  return ONCE_REPEATS.includes(draft.repeat) ? '指定日期' : draft.repeat;
}

function isTodoUnchanged(draft, existing, todayIso) {
  const next = buildTodoSetParams({
    text: draft.title,
    assignee: draft.route,
    schedule: resolveDraftSchedule(draft),
    time_hhmm: draft.route === 'none' ? null : draft.start,
    once_date: draft.date || null,
    weekly_dow: draft.weeklyDow,
    locked: draft.locked,
    tags: draft.tags
  }, existing, { todayIso });
  delete next.todo_id;
  delete next.base_revision;
  const cur = {
    text: existing.text,
    assignee: existing.assignee,
    schedule_kind: existing.schedule_kind ?? null,
    time_hhmm: existing.time_hhmm ?? null,
    once_date: existing.once_date ?? null,
    weekly_dow: existing.weekly_dow ?? null,
    timezone: existing.timezone,
    done: existing.done,
    enabled: existing.enabled,
    locked: Boolean(existing.locked),
    skip_next: Boolean(existing.skip_next),
    ttl_seconds: existing.ttl_seconds,
    tags: normalizeTodoTags(existing.tags)
  };
  return sameJson(next, cur);
}

function validateAgentRoute(ui, draft) {
  if (!isAgentAssignee(draft.route)) {
    return true;
  }
  const agents = ui.store.getState().agents || [];
  const bound = agents.some(
    (ag) => ag.agent_id === draft.route && ag.active !== false
  );
  if (!bound) {
    const msg = '未找到可用的已绑定 Agent，请先在设置中绑定';
    showToast(ui, msg, { kind: 'error' });
    return false;
  }
  return true;
}

function validateTodoSubmit(ui) {
  const card = ui.quickCard;
  const draft = card.draft;
  const st = ui.store.getState();
  const existing = findExistingItem(st, 'todo', card.editId);
  if (existing?.locked && !isLocalSessionState(st)) {
    showToast(ui, '本机锁条目仅可在手机本机修改', { kind: 'error' });
    return false;
  }
  if (!validateAgentRoute(ui, draft)) {
    return false;
  }
  if (draft.route === 'none' || !ONCE_REPEATS.includes(draft.repeat)) {
    return true;
  }
  const nowMs = ui.store.now ? ui.store.now() : Date.now();
  const fireMs = localDateTimeMs(draft.date, draft.start);
  if (!Number.isFinite(fireMs) || fireMs <= nowMs) {
    showToast(ui, '该时间已过，请选择稍晚时间或明天', { kind: 'error' });
    return false;
  }
  return true;
}

function isUnchangedEdit(ui, existing) {
  const card = ui.quickCard;
  if (!card.editId || !existing) {
    return false;
  }
  return card.kind === 'event'
    ? isEventUnchanged(card.draft, existing)
    : isTodoUnchanged(card.draft, existing, ui.store.getState().todayIso);
}

export function submitQuickCard(ui, onSaved) {
  const card = ui.quickCard;
  if (!card || card.submitting) {
    return null;
  }
  if (!card.draft.title.trim()) {
    showToast(ui, '请输入标题后再保存', { kind: 'error' });
    return null;
  }
  if (card.kind === 'todo' && !validateTodoSubmit(ui)) {
    return null;
  }
  const st = ui.store.getState();
  const existing = findExistingItem(st, card.kind, card.editId);
  if (isUnchangedEdit(ui, existing)) {
    onSaved?.();
    return 'unchanged';
  }
  card.submitting = true;
  const label = buildSaveSuccessMessage(ui, card.kind, card.draft);
  const form = ui.doc.querySelector('#quick-card');
  const saveBtns = [...(form?.querySelectorAll?.('.qc-save') || [])];
  const done = (saved) => {
    card.submitting = false;
    const savedId = saved?.event_id || saved?.todo_id || card.editId;
    if (savedId) {
      ui.highlightItemKey = `${card.kind}:${savedId}`;
    }
    onSaved?.();
  };
  return runSafely(ui, buildQuickCardSaveCall(ui), label, {
    trigger: saveBtns,
    onOk: done
  }).finally(() => {
    card.submitting = false;
  });
}
