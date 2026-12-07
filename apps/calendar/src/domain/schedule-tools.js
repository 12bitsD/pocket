import {
  localDateTimeMs,
  minutesToHhmm,
  toMinutes
} from './date-time.js';

const LUNAR_FMT = new Intl.DateTimeFormat('zh-CN-u-ca-chinese', {
  month: 'long',
  day: 'numeric'
});
const DAY_NAMES = Object.freeze([
  '', '初一', '初二', '初三', '初四', '初五', '初六', '初七', '初八', '初九',
  '初十', '十一', '十二', '十三', '十四', '十五', '十六', '十七', '十八',
  '十九', '二十', '廿一', '廿二', '廿三', '廿四', '廿五', '廿六', '廿七',
  '廿八', '廿九', '三十'
]);
const MONTH_NAMES = Object.freeze({
  一月: '正月',
  十一月: '冬月',
  十二月: '腊月'
});
const LUNAR_FESTIVALS = Object.freeze({
  '正月-1': '春节',
  '正月-15': '元宵',
  '五月-5': '端午',
  '七月-7': '七夕',
  '八月-15': '中秋',
  '九月-9': '重阳',
  '腊月-8': '腊八'
});
const SOLAR_FESTIVALS = Object.freeze({
  '01-01': '元旦',
  '03-08': '妇女节',
  '05-01': '劳动节',
  '05-04': '青年节',
  '06-01': '儿童节',
  '10-01': '国庆'
});

function lunarMonthLabel(rawMonth) {
  return MONTH_NAMES[rawMonth] || rawMonth;
}

export function formatLunarShort(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ''))) {
    return '';
  }
  const solar = SOLAR_FESTIVALS[iso.slice(5)];
  if (solar) {
    return solar;
  }
  const [y, m, d] = iso.split('-').map(Number);
  const parts = LUNAR_FMT.formatToParts(new Date(y, m - 1, d, 12));
  const rawMonth = parts.find((p) => p.type === 'month')?.value || '';
  const day = Number(parts.find((p) => p.type === 'day')?.value || 0);
  const festival = LUNAR_FESTIVALS[`${rawMonth}-${day}`];
  if (festival) {
    return festival;
  }
  if (day === 1) {
    return lunarMonthLabel(rawMonth);
  }
  return DAY_NAMES[day] || '';
}

function ceilToStep(mins, step) {
  return Math.ceil(mins / step) * step;
}

function dayBusyIntervals(events, dateIso) {
  return events
    .filter((ev) => (ev.instance_date || ev.event_date) === dateIso)
    .map((ev) => [toMinutes(ev.start_hhmm), toMinutes(ev.end_hhmm)])
    .sort((a, b) => a[0] - b[0]);
}

function scanFreeGap(busy, fromMin, dur, latestEnd) {
  let cand = fromMin;
  for (const [start, end] of busy) {
    if (cand + dur <= start) {
      return cand;
    }
    if (end > cand) {
      cand = end;
    }
  }
  return cand + dur <= latestEnd ? cand : -1;
}

export function findNextFreeSlot(events, dateIso, durMins, nowMs) {
  const dur = Math.max(15, Number(durMins) || 30);
  const busy = dayBusyIntervals(events, dateIso);
  const todayStart = localDateTimeMs(dateIso, '00:00');
  const sameDay = Number.isFinite(todayStart) &&
    nowMs >= todayStart && nowMs < todayStart + 86400000;
  const nowMin = new Date(nowMs).getHours() * 60 +
    new Date(nowMs).getMinutes();
  const earliest = sameDay ? Math.max(480, ceilToStep(nowMin, 5)) : 480;
  let found = scanFreeGap(busy, earliest, dur, 1425);
  if (found < 0) {
    found = scanFreeGap(busy, 0, dur, 1425);
  }
  return found < 0
    ? null
    : { start: minutesToHhmm(found), end: minutesToHhmm(found + dur) };
}

function buildEventHit(ev, q) {
  const hay = `${ev.title} ${ev.location || ''} ${ev.event_date}`.toLowerCase();
  if (!hay.includes(q)) {
    return null;
  }
  return {
    kind: 'event',
    id: ev.event_id,
    title: ev.title,
    dateIso: ev.event_date,
    meta: `${ev.event_date} ${ev.start_hhmm}–${ev.end_hhmm}`
  };
}

function buildTodoHit(td, q) {
  const tags = (td.tags || []).map((t) => `#${t}`).join(' ');
  const hay = `${td.text} ${tags} ${td.assignee}`.toLowerCase();
  if (!hay.includes(q)) {
    return null;
  }
  return {
    kind: 'todo',
    id: td.todo_id,
    title: td.text,
    dateIso: td.once_date || '',
    meta: tags ? `${td.assignee} · ${tags}` : td.assignee
  };
}

function compareSearchHits(todayIso) {
  return (a, b) => {
    const da = a.dateIso || '9999-12-31';
    const db = b.dateIso || '9999-12-31';
    const aUpcoming = da >= todayIso;
    const bUpcoming = db >= todayIso;
    if (aUpcoming !== bUpcoming) {
      return aUpcoming ? -1 : 1;
    }
    return aUpcoming ? da.localeCompare(db) : db.localeCompare(da);
  };
}

export function searchScheduleItems(state, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) {
    return [];
  }
  const evHits = (state.masterEvents || [])
    .map((ev) => buildEventHit(ev, q))
    .filter(Boolean);
  const tdHits = (state.todos || [])
    .map((td) => buildTodoHit(td, q))
    .filter(Boolean);
  return [...evHits, ...tdHits]
    .sort(compareSearchHits(state.todayIso || ''))
    .slice(0, 50);
}

function escapeIcsText(raw) {
  return String(raw || '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function icsLocalStamp(dateIso, hhmm) {
  return `${dateIso.replace(/-/g, '')}T${hhmm.replace(':', '')}00`;
}

function buildVeventLines(ev) {
  const lines = [
    'BEGIN:VEVENT',
    `UID:${escapeIcsText(ev.event_id)}@pocket.calendar`,
    `DTSTART:${icsLocalStamp(ev.event_date, ev.start_hhmm)}`,
    `DTEND:${icsLocalStamp(ev.event_date, ev.end_hhmm)}`,
    `SUMMARY:${escapeIcsText(ev.title)}`
  ];
  if (ev.location) {
    lines.push(`LOCATION:${escapeIcsText(ev.location)}`);
  }
  const freq = { daily: 'DAILY', weekly: 'WEEKLY' }[ev.repeat_rule];
  if (freq) {
    lines.push(`RRULE:FREQ=${freq}`);
  } else if (ev.repeat_rule === 'weekdays') {
    lines.push('RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR');
  }
  lines.push('END:VEVENT');
  return lines;
}

export function buildIcsExport(events) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Pocket Calendar//ZH-CN'
  ];
  for (const ev of events) {
    lines.push(...buildVeventLines(ev));
  }
  lines.push('END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}
