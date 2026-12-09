import { minutesToHhmm, toMinutes } from './date-time.js';

export const REPEAT_LABELS = Object.freeze({
  none: '不重复',
  daily: '每天',
  weekdays: '工作日',
  weekly: '每周'
});

const REPEAT_BY_INPUT = Object.freeze({
  none: 'none',
  daily: 'daily',
  weekdays: 'weekdays',
  weekly: 'weekly',
  '不重复': 'none',
  '每天': 'daily',
  '工作日': 'weekdays',
  '每周': 'weekly'
});

const REMINDER_OFFSETS = Object.freeze({ none: 0, notify: 10, alarm: 15 });

export const ALARM_QUEUED = 'QUEUED';
export const ALARM_EXECUTED = 'EXECUTED';

function pickField(primary, secondary, fallback) {
  if (primary !== undefined && primary !== null && primary !== '') {
    return primary;
  }
  if (secondary !== undefined && secondary !== null && secondary !== '') {
    return secondary;
  }
  return fallback;
}

function coerceOffsetMinutes(rawOffset, defaultOffset) {
  if (rawOffset === undefined || rawOffset === null || rawOffset === '') {
    return defaultOffset;
  }
  const num = Number(rawOffset);
  if (!Number.isFinite(num)) {
    return defaultOffset;
  }
  return Math.max(0, Math.min(1440, Math.trunc(num)));
}

export function normalizeRepeatRule(raw) {
  return REPEAT_BY_INPUT[raw] || 'none';
}

export function formatRepeatLabel(rule) {
  return REPEAT_LABELS[rule] || REPEAT_LABELS.none;
}

function normalizeExcludedDates(raw) {
  if (!Array.isArray(raw)) {
    return [];
  }
  const valid = raw
    .map(String)
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
  return [...new Set(valid)].sort();
}

function normalizeEventExtras(raw) {
  const allDay = Boolean(raw.all_day ?? raw.allDay ?? false);
  return {
    start_hhmm: allDay
      ? '00:00'
      : pickField(raw.start_hhmm, raw.start, '09:00'),
    end_hhmm: allDay
      ? '23:59'
      : pickField(raw.end_hhmm, raw.end, '10:00'),
    all_day: allDay,
    notes: String(raw.notes || ''),
    repeat_until: raw.repeat_until || raw.repeatUntil || null,
    excluded_dates: normalizeExcludedDates(
      raw.excluded_dates ?? raw.excludedDates
    ),
    original_event_id: raw.original_event_id || null,
    exception_date: raw.exception_date || null
  };
}

export function toMasterEvent(raw) {
  const policy = pickField(raw.reminder_policy, raw.reminder, 'notify');
  const defaultOffset = REMINDER_OFFSETS[policy] ?? 10;
  const fallbackAlarm = policy === 'alarm' ? ALARM_QUEUED : 'NONE';
  const ruleRaw = pickField(raw.repeat_rule, raw.repeat, 'none');
  return {
    event_id: String(pickField(raw.event_id, raw.id, '')),
    event_date: pickField(raw.event_date, raw.date, ''),
    title: String(raw.title || '').trim(),
    location: String(raw.location || '').trim(),
    repeat_rule: normalizeRepeatRule(ruleRaw),
    reminder_policy: policy,
    reminder_offset_minutes: coerceOffsetMinutes(
      raw.reminder_offset_minutes, defaultOffset
    ),
    alarm_status: raw.alarm_status || fallbackAlarm,
    source: raw.source || 'local',
    ...normalizeEventExtras(raw),
    revision: Number(raw.revision || 1),
    updated_at: raw.updated_at || ''
  };
}

export function isNormalizedMaster(raw) {
  return Boolean(
    raw &&
    typeof raw.event_id === 'string' &&
    typeof raw.start_hhmm === 'string' &&
    typeof raw.repeat_rule === 'string' &&
    raw.reminder_offset_minutes !== undefined
  );
}

function resolveEventOffset(draft, existing, policy) {
  const fallback = REMINDER_OFFSETS[policy] ?? 10;
  if (draft.reminder_offset_minutes !== undefined) {
    return coerceOffsetMinutes(draft.reminder_offset_minutes, fallback);
  }
  if (existing && existing.reminder_policy === policy) {
    return coerceOffsetMinutes(existing.reminder_offset_minutes, fallback);
  }
  return fallback;
}

const MAX_EVENT_END_MINS = 23 * 60 + 45;

function resolveEventWindow(draft, existing, allDay) {
  const rawStart = allDay
    ? '00:00'
    : pickField(draft.start_hhmm, draft.start, existing?.start_hhmm || '09:00');
  const rawEnd = allDay
    ? '23:59'
    : pickField(draft.end_hhmm, draft.end, existing?.end_hhmm || '10:00');
  if (allDay || toMinutes(rawEnd) > toMinutes(rawStart)) {
    return { start_hhmm: rawStart, end_hhmm: rawEnd };
  }
  const safeStart = Math.max(
    0, Math.min(MAX_EVENT_END_MINS - 30, toMinutes(rawStart) || 0)
  );
  return {
    start_hhmm: minutesToHhmm(safeStart),
    end_hhmm: minutesToHhmm(safeStart + 30)
  };
}

export function buildEventSetParams(draft, existing) {
  const allDay = Boolean(draft.all_day ?? draft.allDay ?? existing?.all_day);
  const policy = pickField(
    draft.reminder_policy, draft.reminder, existing?.reminder_policy || 'notify'
  );
  const ruleRaw = pickField(
    draft.repeat_rule, draft.repeat, existing?.repeat_rule || 'none'
  );
  const dateVal = pickField(
    draft.event_date, draft.date, existing?.event_date || ''
  );
  const payload = {
    event_date: dateVal,
    ...resolveEventWindow(draft, existing, allDay),
    all_day: allDay,
    title: String(pickField(draft.title, existing?.title, '')).trim(),
    location: String(draft.location ?? existing?.location ?? '').trim(),
    notes: String(draft.notes ?? existing?.notes ?? ''),
    repeat_rule: normalizeRepeatRule(ruleRaw),
    repeat_until: draft.repeat_until ?? existing?.repeat_until ?? null,
    excluded_dates: normalizeExcludedDates(
      draft.excluded_dates ?? existing?.excluded_dates
    ),
    reminder_policy: policy,
    reminder_offset_minutes: resolveEventOffset(draft, existing, policy)
  };
  if (draft.scope && draft.scope !== 'all') {
    payload.scope = draft.scope;
    payload.instance_date = draft.instance_date;
  }
  if (existing?.event_id) {
    payload.event_id = existing.event_id;
    payload.base_revision = existing.revision;
  } else if (draft.event_id) {
    payload.event_id = String(draft.event_id);
  }
  if (draft.restore) {
    payload.restore = true;
  }
  return payload;
}
