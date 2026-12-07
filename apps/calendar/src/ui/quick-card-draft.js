import { formatRepeatLabel } from '../domain/calendar-model.js';
import {
  addDaysIso,
  isoWeekday,
  minutesToHhmm,
  toMinutes
} from '../domain/date-time.js';
import { normalizeTodoTags } from '../domain/todo-model.js';
import { todoScheduleUiValue } from '../domain/todo-presenters.js';

export { parseInlineTitleHints } from './quick-card-natural.js';

const MAX_END_MINS = 23 * 60 + 45;
const DRAFT_PREFIX = 'pocket.calendar.qc-draft.v1.';

function draftKey(kind) {
  return `${DRAFT_PREFIX}${kind === 'event' ? 'event' : 'todo'}`;
}

export function saveQuickCardDraft(storage, kind, draft) {
  if (!storage || !draft) {
    return;
  }
  try {
    if (!String(draft.title || '').trim()) {
      storage.removeItem(draftKey(kind));
      return;
    }
    storage.setItem(draftKey(kind), JSON.stringify(draft));
  } catch {
    return false;
  }
  return true;
}

export function restoreQuickCardDraft(storage, kind) {
  try {
    const raw = storage?.getItem(draftKey(kind));
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed.title === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

export function clearQuickCardDraft(storage, kind) {
  try {
    storage?.removeItem(draftKey(kind));
  } catch {
    return false;
  }
  return true;
}

export function getSessionStorage(doc) {
  try {
    return doc?.defaultView?.sessionStorage ||
      (typeof sessionStorage !== 'undefined' ? sessionStorage : null);
  } catch {
    return null;
  }
}

function defaultStartEnd(now) {
  const mins = now.getHours() * 60 + now.getMinutes();
  const slot = Math.ceil((mins + 30) / 60) * 60;
  const start = Math.min(MAX_END_MINS - 60, Math.max(0, slot));
  return { start: minutesToHhmm(start), end: minutesToHhmm(start + 60) };
}

function resolveDefaultDuration(state) {
  return [30, 60, 120].includes(Number(state.defaultDuration))
    ? Number(state.defaultDuration)
    : 60;
}

function resolveDefaultReminder(state) {
  return ['none', 'notify', 'alarm'].includes(state.defaultReminder)
    ? state.defaultReminder
    : 'notify';
}

function defaultEventWindow(state, fallbackDate) {
  const dur = resolveDefaultDuration(state);
  if (fallbackDate > state.todayIso) {
    return { start: '09:00', end: minutesToHhmm(9 * 60 + dur) };
  }
  const base = defaultStartEnd(new Date());
  const startMins = toMinutes(base.start);
  const end = Math.min(
    MAX_END_MINS, Math.max(startMins + 15, startMins + dur)
  );
  return { start: base.start, end: minutesToHhmm(end) };
}

function buildEventDraft(state, existing) {
  const fallbackDate = state.page === 'month'
    ? state.selectedDate
    : state.todayIso;
  if (existing) {
    return {
      title: existing.title,
      route: 'event',
      todayIso: state.todayIso,
      date: existing.event_date,
      start: existing.start_hhmm,
      end: existing.end_hhmm,
      allDay: Boolean(existing.all_day),
      notes: existing.notes || '',
      timeless: false,
      reminder: existing.reminder_policy || 'notify',
      reminderOffset: existing.reminder_offset_minutes ?? 10,
      repeat: formatRepeatLabel(existing.repeat_rule),
      weeklyDow: isoWeekday(existing.event_date),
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
    ...defaultEventWindow(state, fallbackDate),
    allDay: false,
    notes: '',
    timeless: false,
    reminder: resolveDefaultReminder(state),
    reminderOffset: 10,
    repeat: '不重复',
    weeklyDow: isoWeekday(fallbackDate),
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

const ONCE_LABELS = Object.freeze(['今天', '明天', '指定日期']);

function computeStartEndPatch(draft, nextStart) {
  if (!nextStart) {
    return {};
  }
  if (!draft.end) {
    return { start: nextStart };
  }
  const dur = Math.max(15, toMinutes(draft.end) - toMinutes(draft.start));
  const start = Math.max(
    0, Math.min(MAX_END_MINS - dur, toMinutes(nextStart))
  );
  return {
    start: minutesToHhmm(start),
    end: minutesToHhmm(start + dur)
  };
}

function computeTodoHintPatch(draft, hints) {
  if (draft.route === 'event') {
    return {};
  }
  return {
    route: hints.route || draft.route,
    timeless: hints.route ? false : draft.timeless,
    tags: hints.tags.length
      ? normalizeTodoTags([...draft.tags, ...hints.tags])
      : draft.tags
  };
}

function resolveHintRepeat(draft, hasDateHint) {
  if (!hasDateHint || draft.route === 'event' ||
      !ONCE_LABELS.includes(draft.repeat)) {
    return draft.repeat;
  }
  if (draft.date === draft.todayIso) {
    return '今天';
  }
  return draft.date === addDaysIso(draft.todayIso, 1) ? '明天' : '指定日期';
}

export function applyTitleHintsToDraft(draft, hints) {
  const merged = {
    ...draft,
    ...computeStartEndPatch(draft, hints.start),
    ...computeTodoHintPatch(draft, hints),
    date: hints.date || draft.date,
    title: hints.title
  };
  return { ...merged, repeat: resolveHintRepeat(merged, Boolean(hints.date)) };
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

export function snapshotQuickCardDraft(draft) {
  return JSON.stringify({
    title: draft.title || '',
    route: draft.route,
    date: draft.date || '',
    start: draft.start || '',
    end: draft.end || '',
    allDay: Boolean(draft.allDay),
    repeat: draft.repeat || '',
    weeklyDow: draft.weeklyDow ?? null,
    reminder: draft.reminder || '',
    reminderOffset: draft.reminderOffset ?? null,
    location: (draft.location || '').trim(),
    notes: (draft.notes || '').trim(),
    tags: normalizeTodoTags(draft.tags),
    locked: Boolean(draft.locked)
  });
}

export function withToggledQuickCardPanel(card, panel) {
  const next = !card[panel];
  const timeOpen = panel === 'timeOpen' ? next : false;
  return {
    ...card,
    routeMenuOpen: panel === 'routeMenuOpen' ? next : false,
    timeOpen,
    calendarOpen: panel === 'calendarOpen' ? next : false,
    moreOpen: panel === 'moreOpen' ? next : false,
    timeTarget: timeOpen ? 'start' : card.timeTarget
  };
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
    initialSnapshot: snapshotQuickCardDraft(draft),
    draft
  };
}
