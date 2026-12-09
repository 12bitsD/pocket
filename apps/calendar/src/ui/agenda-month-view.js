import {
  addDaysIso,
  buildMonthCells,
  dayNumberFromIso,
  escapeHtml,
  formatChineseDate,
  isoFromDayNumber,
  mondayIndexFromIso,
  parseIsoParts,
  toMinutes
} from '../domain/date-time.js';
import {
  isTodoActive,
  todoTimeSortKey
} from '../domain/todo-model.js';
import {
  buildDayItemRowsHtml,
  isAgendaEventPast,
  renderAgendaView
} from './agenda-view.js';
import { describeSnapshotFreshness } from './sync-honesty.js';
import { PLUS_ICON } from './icons.js';
import {
  buildCalSurfaceHtml,
  formatWeekRangeLabel
} from './month-surface-view.js';

export { isAgendaEventPast, renderAgendaView, formatWeekRangeLabel };

const GRID_KEY_DELTAS = Object.freeze({
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -7,
  ArrowDown: 7
});

function buildWeekCells(focusIso, weekStart = 1) {
  const offset = (mondayIndexFromIso(focusIso) + 1 - weekStart + 7) % 7;
  const firstIso = addDaysIso(focusIso, -offset);
  return Array.from({ length: 7 }, (_, idx) => {
    const iso = addDaysIso(firstIso, idx);
    return { iso, day: Number(iso.slice(8, 10)), outside: false };
  });
}

export { buildWeekCells };

function groupEventsByDate(events) {
  const byDay = new Map();
  for (const ev of events || []) {
    const list = byDay.get(ev.instance_date);
    if (list) {
      list.push(ev);
    } else {
      byDay.set(ev.instance_date, [ev]);
    }
  }
  return byDay;
}

function recurringDayMatches(todo, dayNum) {
  const kind = todo.schedule_kind;
  if (kind === 'daily') {
    return true;
  }
  if (kind === 'weekdays') {
    return (((dayNum + 3) % 7) + 7) % 7 < 5;
  }
  return (((dayNum + 4) % 7) + 7) % 7 === Number(todo.weekly_dow ?? 5);
}

function todoDatesInRange(todo, startIso, endIso) {
  if (!isTodoActive(todo)) {
    return [];
  }
  if (todo.assignee === 'none' || !todo.schedule_kind ||
      todo.schedule_kind === 'once') {
    const day = todo.once_date;
    return day && day >= startIso && day <= endIso ? [day] : [];
  }
  const days = [];
  const first = dayNumberFromIso(startIso);
  const last = dayNumberFromIso(endIso);
  for (let d = first; d <= last; d += 1) {
    if (recurringDayMatches(todo, d)) {
      days.push(isoFromDayNumber(d));
    }
  }
  return days;
}

export function bucketTodosByDate(todos, startIso, endIso) {
  const byDay = new Map();
  for (const todo of todos || []) {
    for (const iso of todoDatesInRange(todo, startIso, endIso)) {
      const list = byDay.get(iso);
      if (list) {
        list.push(todo);
      } else {
        byDay.set(iso, [todo]);
      }
    }
  }
  for (const list of byDay.values()) {
    list.sort((a, b) => todoTimeSortKey(a).localeCompare(todoTimeSortKey(b)));
  }
  return byDay;
}

function groupMonthItemsByDate(state, startIso, endIso) {
  const byDay = groupEventsByDate(state.monthEvents);
  const todoBuckets = bucketTodosByDate(state.todos, startIso, endIso);
  for (const [iso, todos] of todoBuckets) {
    byDay.set(iso, [...(byDay.get(iso) || []), ...todos]);
  }
  return byDay;
}

function sumUnionMinutes(windows) {
  let total = 0;
  let curStart = -1;
  let curEnd = -1;
  for (const [start, end] of windows) {
    if (start > curEnd) {
      total += Math.max(0, curEnd - curStart);
      curStart = start;
      curEnd = end;
    } else if (end > curEnd) {
      curEnd = end;
    }
  }
  return total + Math.max(0, curEnd - curStart);
}

function formatDayTotalHours(items) {
  const windows = items
    .filter((it) => !it.todo_id && !it.all_day)
    .map((ev) => [toMinutes(ev.start_hhmm), toMinutes(ev.end_hhmm)])
    .sort((a, b) => a[0] - b[0]);
  const mins = sumUnionMinutes(windows);
  if (mins <= 0) {
    return '';
  }
  const hours = Math.floor(mins / 60);
  const rem = mins % 60;
  if (hours === 0) {
    return `${rem}m`;
  }
  if (rem === 0) {
    return `${hours}h`;
  }
  return rem === 30 ? `${hours}.5h` : `${hours}h ${rem}m`;
}

function buildSelectedDayHeadHtml(state, items) {
  const dateLabel = formatChineseDate(state.selectedDate);
  const total = formatDayTotalHours(items);
  const totalTag = total ? ` · ${total}` : '';
  const todayBtn = state.selectedDate === state.todayIso
    ? ''
    : '<button class="text-btn" type="button" data-month-today>回到今天</button>';
  return `<div class="col-head">
    <span>${escapeHtml(dateLabel)} · ${items.length} 项${totalTag}</span>
    ${todayBtn}
  </div>`;
}

function buildSelectedDayRowsHtml(state, byDay, ctx, nowMs) {
  const items = byDay.get(state.selectedDate) || [];
  return {
    dayRows: buildDayItemRowsHtml(
      items,
      { nowMs, ctx, iso: state.selectedDate, leftLabel: '' }
    ),
    selectedCount: items.length
  };
}

function buildEmptySelectedDayHtml(selectedDate) {
  const [, monthIdx, day] = parseIsoParts(selectedDate);
  const label = `${monthIdx + 1}月${day}日`;
  return '<div class="empty unboxed">当日暂无日程安排<br>' +
    '<button class="cmd-quiet outlined with-icon" type="button" ' +
    `data-open-event aria-label="在 ${label} 新建日程">` +
    `${PLUS_ICON} 在 ${label} 新建</button></div>`;
}

export function handleCalendarGridKeyDown(ui, event, onSelect) {
  const cell = event.target?.closest?.('[data-pick-date]');
  const delta = GRID_KEY_DELTAS[event.key];
  if (!cell || !delta) {
    return false;
  }
  const cur = cell.dataset.pickDate || ui.store.getState().selectedDate;
  const nextIso = addDaysIso(cur, delta);
  event.preventDefault();
  onSelect(nextIso);
  ui.doc?.querySelector?.(`[data-pick-date="${nextIso}"]`)?.focus?.();
  return true;
}

export function renderMonthView(state, monthExpanded, expandedKey, ui) {
  const expanded = Boolean(monthExpanded);
  const ctx = { state, expandedKey, ui };
  const ws = ui?.prefs?.weekStart === 'sun' ? 0 : 1;
  const weekCells = buildWeekCells(state.selectedDate, ws);
  const cells = expanded
    ? buildMonthCells(state.viewYear, state.viewMonth, ws)
    : weekCells;
  const byDay = groupMonthItemsByDate(state, cells[0].iso, cells.at(-1).iso);
  const selected = buildSelectedDayRowsHtml(state, byDay, ctx, Date.now());
  const emptyDay = buildEmptySelectedDayHtml(state.selectedDate);
  const freshness = describeSnapshotFreshness(state);
  const banner = freshness
    ? `<div class="offline-banner" role="status">${freshness}</div>`
    : '';
  return `<div class="foreground-stack month-split">
    ${banner}
    <div class="month-cal-pane">
      ${buildCalSurfaceHtml(state, {
        expanded, byDay, weekCells, cells, weekStart: ws
      })}
    </div>
    <div class="month-day-pane">
      ${buildSelectedDayHeadHtml(state, byDay.get(state.selectedDate) || [])}
      <div class="rows">${selected.dayRows || emptyDay}</div>
    </div>
  </div>`;
}
