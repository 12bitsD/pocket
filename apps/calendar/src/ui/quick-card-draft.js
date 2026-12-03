import { formatRepeatLabel } from '../domain/calendar-model.js';
import {
  addDaysIso,
  minutesToHhmm
} from '../domain/date-time.js';
import {
  normalizeTodoTags
} from '../domain/todo-model.js';
import { todoScheduleUiValue } from '../domain/todo-presenters.js';

const MAX_END_MINS = 23 * 60 + 45;

function defaultStartEnd(now) {
  const mins = now.getHours() * 60 + now.getMinutes();
  const slot = Math.ceil((mins + 30) / 60) * 60;
  const start = Math.min(MAX_END_MINS - 60, Math.max(0, slot));
  return { start: minutesToHhmm(start), end: minutesToHhmm(start + 60) };
}

function buildEventDraft(state, existing) {
  const fallbackDate = state.page === 'agenda'
    ? state.todayIso
    : state.selectedDate;
  if (existing) {
    return {
      title: existing.title,
      route: 'event',
      todayIso: state.todayIso,
      date: existing.event_date,
      start: existing.start_hhmm,
      end: existing.end_hhmm,
      timeless: false,
      reminder: existing.reminder_policy || 'notify',
      reminderOffset: existing.reminder_offset_minutes ?? 10,
      repeat: formatRepeatLabel(existing.repeat_rule),
      weeklyDow: 5,
      location: existing.location || '',
      tags: [],
      locked: false
    };
  }
  return {
    title: '',
    route: 'event',
    todayIso: state.todayIso,
    date: fallbackDate,
    ...defaultStartEnd(new Date()),
    timeless: false,
    reminder: 'notify',
    reminderOffset: 10,
    repeat: '不重复',
    weeklyDow: 5,
    location: '',
    tags: [],
    locked: false
  };
}

function buildTodoDraft(state, existing, route) {
  if (existing) {
    const plain = existing.assignee === 'none';
    return {
      title: existing.text,
      route: existing.assignee || 'none',
      todayIso: state.todayIso,
      date: plain
        ? existing.once_date || null
        : existing.once_date || addDaysIso(state.todayIso, 1),
      start: existing.time_hhmm || '07:30',
      end: null,
      timeless: plain,
      reminder: 'none',
      repeat: todoScheduleUiValue(existing, state.todayIso),
      weeklyDow: existing.weekly_dow ?? 5,
      location: '',
      tags: normalizeTodoTags(existing.tags),
      locked: Boolean(existing.locked)
    };
  }
  const plain = route === 'none';
  return {
    title: '',
    route: route || '@me',
    todayIso: state.todayIso,
    date: plain ? null : addDaysIso(state.todayIso, 1),
    start: '07:30',
    end: null,
    timeless: plain,
    reminder: 'none',
    repeat: '明天',
    weeklyDow: 5,
    location: '',
    tags: [],
    locked: false
  };
}

export function findExistingItem(state, kind, editId) {
  if (!editId) {
    return null;
  }
  if (kind === 'event') {
    return state.masterEvents.find((e) => e.event_id === String(editId));
  }
  return state.todos.find((t) => t.todo_id === String(editId));
}

function shouldOpenMore(kind, draft, existing) {
  if (draft.location || draft.locked || draft.tags.length > 0) {
    return true;
  }
  if (kind === 'event') {
    return draft.repeat !== '不重复';
  }
  if (draft.route === 'none') {
    return false;
  }
  return Boolean(existing) && !['今天', '明天'].includes(draft.repeat);
}

export function buildQuickCardModel(state, kind, editId, presetRoute) {
  const existing = findExistingItem(state, kind, editId);
  const draft = kind === 'event'
    ? buildEventDraft(state, existing)
    : buildTodoDraft(state, existing, presetRoute);
  return {
    kind,
    editId: editId ? String(editId) : null,
    routeMenuOpen: false,
    timeOpen: false,
    timeTarget: 'start',
    calendarOpen: false,
    moreOpen: shouldOpenMore(kind, draft, existing),
    draft
  };
}
