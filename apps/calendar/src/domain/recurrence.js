import {
  dayNumberFromIso,
  isoFromDayNumber
} from './date-time.js';

function mondayIndexFromDay(dayNum) {
  return (((dayNum + 3) % 7) + 7) % 7;
}

function firstWeekdayOnOrAfter(dayNum) {
  const monIdx = mondayIndexFromDay(dayNum);
  return monIdx < 5 ? dayNum : dayNum + (7 - monIdx);
}

function nextWeekdayAfter(dayNum) {
  return dayNum + (mondayIndexFromDay(dayNum) === 4 ? 3 : 1);
}

function firstWeeklyOnOrAfter(anchorDay, startDay) {
  const rem = (((anchorDay - startDay) % 7) + 7) % 7;
  return Math.max(anchorDay, startDay + rem);
}

function toOccurrence(master, instanceDate) {
  return {
    event_id: master.event_id,
    event_date: master.event_date,
    start_hhmm: master.start_hhmm,
    end_hhmm: master.end_hhmm,
    title: master.title,
    location: master.location,
    repeat_rule: master.repeat_rule,
    reminder_policy: master.reminder_policy,
    reminder_offset_minutes: master.reminder_offset_minutes,
    alarm_status: master.alarm_status,
    source: master.source,
    all_day: Boolean(master.all_day),
    notes: master.notes || '',
    repeat_until: master.repeat_until || null,
    excluded_dates: master.excluded_dates || [],
    original_event_id: master.original_event_id || null,
    exception_date: master.exception_date || null,
    revision: master.revision,
    updated_at: master.updated_at,
    instance_date: instanceDate,
    has_conflict: false
  };
}

function emitIntoBuckets(buckets, startDay, master, excluded) {
  return (day) => {
    const iso = isoFromDayNumber(day);
    if (excluded.has(iso)) {
      return;
    }
    const idx = day - startDay;
    const bucket = buckets[idx] || (buckets[idx] = []);
    bucket.push(toOccurrence(master, iso));
  };
}

function expandByStep(cursor, endDay, stepFn, emit) {
  for (let day = cursor; day <= endDay; day = stepFn(day)) {
    emit(day);
  }
}

function effectiveEndDay(master, endDate) {
  const endDay = dayNumberFromIso(endDate);
  if (!master.repeat_until) {
    return endDay;
  }
  return Math.min(endDay, dayNumberFromIso(master.repeat_until));
}

export function expandSingleMaster(master, startDate, endDate, buckets) {
  if (master.event_date > endDate) {
    return;
  }
  const startDay = dayNumberFromIso(startDate);
  const endDay = effectiveEndDay(master, endDate);
  const anchorDay = dayNumberFromIso(master.event_date);
  if (anchorDay > endDay) {
    return;
  }
  const excluded = new Set(master.excluded_dates || []);
  const emit = emitIntoBuckets(buckets, startDay, master, excluded);
  if (master.repeat_rule === 'none') {
    if (master.event_date >= startDate && !excluded.has(master.event_date)) {
      emit(anchorDay);
    }
    return;
  }
  const first = Math.max(anchorDay, startDay);
  if (master.repeat_rule === 'daily') {
    expandByStep(first, endDay, (d) => d + 1, emit);
    return;
  }
  if (master.repeat_rule === 'weekdays') {
    expandByStep(firstWeekdayOnOrAfter(first), endDay, nextWeekdayAfter, emit);
    return;
  }
  expandByStep(
    firstWeeklyOnOrAfter(anchorDay, startDay),
    endDay,
    (d) => d + 7,
    emit
  );
}
