import {
  dayNumberFromIso,
  isoFromDayNumber,
  localDateTimeMs,
  minutesToHhmm,
  toMinutes
} from './date-time.js';

function createLunarFormatter() {
  try {
    return new Intl.DateTimeFormat('zh-CN-u-ca-chinese', {
      month: 'long',
      day: 'numeric'
    });
  } catch {
    return null;
  }
}

const LUNAR_FMT = createLunarFormatter();
const LUNAR_CACHE = new Map();
const LUNAR_CACHE_LIMIT = 600;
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

function computeLunarLabel(iso) {
  const solar = SOLAR_FESTIVALS[iso.slice(5)];
  if (solar || !LUNAR_FMT) {
    return solar || '';
  }
  const [y, m, d] = iso.split('-').map(Number);
  const parts = LUNAR_FMT.formatToParts(new Date(y, m - 1, d, 12));
  const rawMonth = parts.find((p) => p.type === 'month')?.value || '';
  const day = Number(parts.find((p) => p.type === 'day')?.value || 0);
  const festival = LUNAR_FESTIVALS[`${rawMonth}-${day}`];
  if (festival) {
    return festival;
  }
  return day === 1 ? lunarMonthLabel(rawMonth) : (DAY_NAMES[day] || '');
}

export function formatLunarShort(iso) {
  const key = String(iso || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) {
    return '';
  }
  if (LUNAR_CACHE.has(key)) {
    return LUNAR_CACHE.get(key);
  }
  if (LUNAR_CACHE.size >= LUNAR_CACHE_LIMIT) {
    LUNAR_CACHE.clear();
  }
  const label = computeLunarLabel(key);
  LUNAR_CACHE.set(key, label);
  return label;
}

function ceilToStep(mins, step) {
  return Math.ceil(mins / step) * step;
}

function dayBusyIntervals(events, dateIso) {
  return events
    .filter((ev) => !ev.all_day &&
      (ev.instance_date || ev.event_date) === dateIso)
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
  const found = scanFreeGap(busy, earliest, dur, 1425);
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

const ICS_TZID = 'Asia/Shanghai';
const ICS_LINE_OCTETS = 75;
const VTIMEZONE_LINES = Object.freeze([
  'BEGIN:VTIMEZONE',
  `TZID:${ICS_TZID}`,
  'BEGIN:STANDARD',
  'DTSTART:19700101T000000',
  'TZOFFSETFROM:+0800',
  'TZOFFSETTO:+0800',
  'TZNAME:CST',
  'END:STANDARD',
  'END:VTIMEZONE'
]);

function foldIcsLine(line) {
  const parts = [];
  let current = '';
  let bytes = 0;
  for (const ch of line) {
    const size = new TextEncoder().encode(ch).length;
    const limit = parts.length === 0 ? ICS_LINE_OCTETS : ICS_LINE_OCTETS - 1;
    if (bytes + size > limit && current) {
      parts.push(current);
      current = ch;
      bytes = size;
    } else {
      current += ch;
      bytes += size;
    }
  }
  parts.push(current);
  return parts.join('\r\n ');
}

function buildEventTimeLines(ev) {
  if (ev.all_day) {
    const start = ev.event_date.replace(/-/g, '');
    const next = isoFromDayNumber(dayNumberFromIso(ev.event_date) + 1)
      .replace(/-/g, '');
    return [`DTSTART;VALUE=DATE:${start}`, `DTEND;VALUE=DATE:${next}`];
  }
  return [
    `DTSTART;TZID=${ICS_TZID}:${icsLocalStamp(ev.event_date, ev.start_hhmm)}`,
    `DTEND;TZID=${ICS_TZID}:${icsLocalStamp(ev.event_date, ev.end_hhmm)}`
  ];
}

function buildRruleLine(ev) {
  let rule = '';
  const freq = { daily: 'DAILY', weekly: 'WEEKLY' }[ev.repeat_rule];
  if (freq) {
    rule = `FREQ=${freq}`;
  } else if (ev.repeat_rule === 'weekdays') {
    rule = 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR';
  }
  if (rule && ev.repeat_until) {
    rule += `;UNTIL=${ev.repeat_until.replace(/-/g, '')}T155959Z`;
  }
  return rule ? `RRULE:${rule}` : '';
}

function buildVeventLines(ev) {
  const lines = [
    'BEGIN:VEVENT',
    `UID:${escapeIcsText(ev.event_id)}@pocket.calendar`,
    ...buildEventTimeLines(ev),
    `SUMMARY:${escapeIcsText(ev.title)}`
  ];
  if (ev.location) {
    lines.push(`LOCATION:${escapeIcsText(ev.location)}`);
  }
  if (ev.notes) {
    lines.push(`DESCRIPTION:${escapeIcsText(ev.notes)}`);
  }
  const rrule = buildRruleLine(ev);
  if (rrule) {
    lines.push(rrule);
  }
  if (Array.isArray(ev.excluded_dates) && ev.excluded_dates.length > 0) {
    const dates = ev.excluded_dates.map((d) => d.replace(/-/g, '')).join(',');
    lines.push(`EXDATE;VALUE=DATE:${dates}`);
  }
  lines.push('END:VEVENT');
  return lines.map(foldIcsLine);
}

export function buildIcsExport(events) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Pocket Calendar//ZH-CN',
    'CALSCALE:GREGORIAN',
    ...VTIMEZONE_LINES
  ];
  for (const ev of events) {
    lines.push(...buildVeventLines(ev));
  }
  lines.push('END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}
