import {
  dayNumberFromIso,
  isoWeekday,
  minutesToHhmm,
  mondayIndexFromIso,
  toMinutes
} from './date-time.js';
import { expandSingleMaster } from './recurrence.js';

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

const ALARM_STATUS_LABELS = Object.freeze({
  QUEUED: '等待手机确认',
  EXECUTED: '手机已设好',
  FAILED: '设置失败',
  NONE: '仅本机',
  LOCAL: '仅本机'
});

export function describeAlarmStatus(rawStatus) {
  const status = rawStatus || ALARM_QUEUED;
  const code = status === 'NONE' ? 'LOCAL' : status;
  const label = ALARM_STATUS_LABELS[code] || '状态未知';
  let dotClass = 'off';
  if (status === ALARM_EXECUTED) {
    dotClass = 'ok';
  } else if (status === ALARM_QUEUED || status === 'FAILED') {
    dotClass = 'mark';
  }
  return { dotClass, code, label };
}

const CONNECTION_LABELS = Object.freeze({
  revoked: '凭证失效',
  reconnecting: '重连中',
  connecting: '连接中',
  suspended: '省电挂起',
  online: '',
  offline: '离线'
});

const CONNECTION_DOTS = Object.freeze({
  revoked: 'mark',
  reconnecting: 'mark',
  connecting: 'off',
  suspended: 'off',
  online: 'ok',
  offline: 'off'
});

export function describeConnection(state) {
  if (state.mode !== 'cloud') {
    return { dotClass: 'off', label: '本地模式' };
  }
  const status = state.connectionStatus || 'offline';
  return {
    dotClass: CONNECTION_DOTS[status] || 'off',
    label: CONNECTION_LABELS[status] ?? '离线'
  };
}

export function matchesRepeatRule(rule, anchorIso, candidateIso) {
  if (candidateIso < anchorIso) {
    return false;
  }
  if (rule === 'none') {
    return candidateIso === anchorIso;
  }
  if (rule === 'daily') {
    return true;
  }
  if (rule === 'weekdays') {
    return mondayIndexFromIso(candidateIso) < 5;
  }
  return isoWeekday(candidateIso) === isoWeekday(anchorIso);
}

function compareAscii(left, right) {
  if (left < right) {
    return -1;
  }
  return left > right ? 1 : 0;
}

function compareInstances(left, right) {
  return (
    compareAscii(left.instance_date, right.instance_date) ||
    compareAscii(left.start_hhmm, right.start_hhmm) ||
    compareAscii(left.end_hhmm, right.end_hhmm) ||
    compareAscii(String(left.event_id), String(right.event_id))
  );
}

function markOrderedConflicts(ordered) {
  let curDay = '';
  let maxItem = null;
  for (const target of ordered) {
    if (target.instance_date !== curDay) {
      curDay = target.instance_date;
      maxItem = null;
    }
    if (target.all_day) {
      continue;
    }
    if (maxItem && target.start_hhmm < maxItem.end_hhmm) {
      target.has_conflict = true;
      maxItem.has_conflict = true;
    }
    if (!maxItem || target.end_hhmm > maxItem.end_hhmm) {
      maxItem = target;
    }
  }
}

export function annotateConflicts(instances) {
  if (!instances || instances.length === 0) {
    return [];
  }
  const ordered = instances
    .map((item) => ({ ...item, has_conflict: false }))
    .sort(compareInstances);
  markOrderedConflicts(ordered);
  return ordered;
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

export function extractMasterEvents(instances) {
  const byId = new Map();
  for (const item of instances) {
    const master = toMasterEvent(item);
    const prev = byId.get(master.event_id);
    if (!prev || master.revision >= prev.revision) {
      byId.set(master.event_id, master);
    }
  }
  return [...byId.values()];
}

function isNormalizedMaster(raw) {
  return Boolean(
    raw &&
    typeof raw.event_id === 'string' &&
    typeof raw.start_hhmm === 'string' &&
    typeof raw.repeat_rule === 'string' &&
    raw.reminder_offset_minutes !== undefined
  );
}

function compareSameDay(left, right) {
  const allDayDiff = Number(Boolean(right.all_day)) -
    Number(Boolean(left.all_day));
  if (allDayDiff !== 0) {
    return allDayDiff;
  }
  if (left.start_hhmm !== right.start_hhmm) {
    return left.start_hhmm < right.start_hhmm ? -1 : 1;
  }
  if (left.end_hhmm !== right.end_hhmm) {
    return left.end_hhmm < right.end_hhmm ? -1 : 1;
  }
  return compareAscii(String(left.event_id), String(right.event_id));
}

export function expandMasterEvents(masterEvents, startDate, endDate) {
  if (!startDate || !endDate || endDate < startDate) {
    return [];
  }
  const span = dayNumberFromIso(endDate) - dayNumberFromIso(startDate);
  const buckets = new Array(span + 1);
  for (const raw of masterEvents) {
    const master = isNormalizedMaster(raw) ? raw : toMasterEvent(raw);
    expandSingleMaster(master, startDate, endDate, buckets);
  }
  const ordered = [];
  for (const bucket of buckets) {
    if (bucket) {
      markOrderedConflicts(bucket.sort(compareSameDay));
      ordered.push(...bucket);
    }
  }
  return ordered;
}

function resolveEventOffset(draft, existing, policy) {
  if (draft.reminder_offset_minutes !== undefined) {
    return coerceOffsetMinutes(
      draft.reminder_offset_minutes, REMINDER_OFFSETS[policy] ?? 10
    );
  }
  if (existing && existing.reminder_policy === policy) {
    return coerceOffsetMinutes(
      existing.reminder_offset_minutes, REMINDER_OFFSETS[policy] ?? 10
    );
  }
  return REMINDER_OFFSETS[policy] ?? 10;
}

function resolveEventWindow(draft, existing, allDay) {
  const start = allDay
    ? '00:00'
    : pickField(draft.start_hhmm, draft.start, existing?.start_hhmm || '09:00');
  let end = allDay
    ? '23:59'
    : pickField(draft.end_hhmm, draft.end, existing?.end_hhmm || '10:00');
  if (!allDay && toMinutes(end) <= toMinutes(start)) {
    end = minutesToHhmm(toMinutes(start) + 30);
  }
  return { start_hhmm: start, end_hhmm: end };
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
