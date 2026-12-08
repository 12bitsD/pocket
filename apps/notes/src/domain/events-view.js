export const EVENT_RANGES = Object.freeze([
  { id: 'today', label: '今天' },
  { id: 'tomorrow', label: '明天' },
  { id: 'week', label: '本周' }
]);

export function localIsoDate(offsetDays = 0, now = new Date()) {
  const d = new Date(now.getTime() + offsetDays * 86400000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addDaysIso(iso, delta) {
  const d = new Date(`${iso}T00:00:00`);
  return localIsoDate(delta, d);
}

export function resolveEventWindow(props = {}, todayIso = '') {
  const base = todayIso || localIsoDate();
  const range = props.range || (props.event_id ? 'single' : 'today');
  if (range === 'single') {
    return { range, start: props.date || base, end: addDaysIso(base, 14) };
  }
  if (range === 'tomorrow') {
    const tmr = addDaysIso(base, 1);
    return { range, start: tmr, end: tmr };
  }
  if (range === 'week') {
    return { range, start: base, end: addDaysIso(base, 6) };
  }
  const target = props.date || base;
  return { range: 'today', start: target, end: target };
}

function minutesOf(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ''));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

function classifyTodayTime(ev, nowMin) {
  if (ev.all_day) {
    return 'upcoming';
  }
  const end = minutesOf(ev.end_hhmm);
  const start = minutesOf(ev.start_hhmm);
  if (end !== null && end <= nowMin) {
    return 'past';
  }
  if (start !== null && start <= nowMin) {
    return 'ongoing';
  }
  return 'upcoming';
}

export function classifyEvent(ev, now = new Date(), todayIso = '') {
  const base = todayIso || localIsoDate(0, now);
  const day = ev.instance_date || ev.event_date || base;
  if (day !== base) {
    return day < base ? 'past' : 'upcoming';
  }
  return classifyTodayTime(ev, now.getHours() * 60 + now.getMinutes());
}

export function formatEventTime(ev) {
  if (ev.all_day) {
    return '全天';
  }
  const s = ev.start_hhmm || '';
  const e = ev.end_hhmm || '';
  return s && e ? `${s} – ${e}` : s || '待定';
}

export function selectEventsForBlock(events, props, todayIso = '') {
  const list = Array.isArray(events) ? events : [];
  if (props?.event_id) {
    const hit = list.find((e) => e.event_id === props.event_id);
    return hit ? [hit] : [];
  }
  const win = resolveEventWindow(props, todayIso);
  return list
    .filter((ev) => {
      const day = ev.instance_date || ev.event_date || win.start;
      return day >= win.start && day <= win.end;
    })
    .sort((a, b) => compareEvents(a, b));
}

function compareEvents(a, b) {
  const da = a.instance_date || a.event_date || '';
  const db = b.instance_date || b.event_date || '';
  if (da !== db) {
    return da.localeCompare(db);
  }
  if (Boolean(a.all_day) !== Boolean(b.all_day)) {
    return a.all_day ? -1 : 1;
  }
  return String(a.start_hhmm || '').localeCompare(b.start_hhmm || '');
}

export function eventDayLabel(day, todayIso) {
  const base = todayIso || localIsoDate();
  if (!day || day === base) {
    return '今天';
  }
  if (day === addDaysIso(base, 1)) {
    return '明天';
  }
  const d = new Date(`${day}T00:00:00`);
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  if (Number.isNaN(d.getTime())) {
    return day;
  }
  return `${d.getMonth() + 1}月${d.getDate()}日 ${weekdays[d.getDay()]}`;
}
