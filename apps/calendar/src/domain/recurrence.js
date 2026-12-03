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
    revision: master.revision,
    updated_at: master.updated_at,
    instance_date: instanceDate,
    has_conflict: false
  };
}

function emitIntoBuckets(buckets, startDay, master) {
  return (day) => {
    const idx = day - startDay;
    const bucket = buckets[idx] || (buckets[idx] = []);
    bucket.push(toOccurrence(master, isoFromDayNumber(day)));
  };
}

function expandByStep(cursor, endDay, stepFn, emit) {
  for (let day = cursor; day <= endDay; day = stepFn(day)) {
    emit(day);
  }
}

export function expandSingleMaster(master, startDate, endDate, buckets) {
  if (master.event_date > endDate) {
    return;
  }
  const startDay = dayNumberFromIso(startDate);
  const emit = emitIntoBuckets(buckets, startDay, master);
  if (master.repeat_rule === 'none') {
    if (master.event_date >= startDate) {
      emit(dayNumberFromIso(master.event_date));
    }
    return;
  }
  const anchorDay = dayNumberFromIso(master.event_date);
  const endDay = dayNumberFromIso(endDate);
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
    firstWeeklyOnOrAfter(anchorDay, startDay), endDay, (d) => d + 7, emit
  );
}
