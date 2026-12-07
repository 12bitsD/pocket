import {
  dayNumberFromIso,
  isoWeekday,
  mondayIndexFromIso
} from './date-time.js';
import {
  ALARM_EXECUTED,
  ALARM_QUEUED,
  isNormalizedMaster,
  toMasterEvent
} from './event-model.js';
import { expandSingleMaster } from './recurrence.js';

export {
  ALARM_EXECUTED,
  ALARM_QUEUED,
  REPEAT_LABELS,
  buildEventSetParams,
  formatRepeatLabel,
  normalizeRepeatRule,
  toMasterEvent
} from './event-model.js';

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
