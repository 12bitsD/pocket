import {
  DOW_LABELS,
  addDaysIso,
  buildMonthCells,
  escapeHtml,
  formatChineseDate,
  isoWeekday,
  mondayIndexFromIso,
  parseIsoParts,
  toMinutes
} from '../domain/date-time.js';
import { formatLunarShort } from '../domain/schedule-tools.js';
import {
  isTodoActive,
  todoAppliesOnDate,
  todoTimeSortKey
} from '../domain/todo-model.js';
import {
  buildDayItemRowsHtml,
  isAgendaEventPast,
  renderAgendaView
} from './agenda-view.js';
import { describeSnapshotFreshness } from './sync-honesty.js';
import {
  CARET_DOWN_ICON,
  CARET_UP_ICON,
  PLUS_ICON
} from './icons.js';
import { CHEVRON_LEFT_SVG, CHEVRON_RIGHT_SVG } from './underlay.js';

export { isAgendaEventPast, renderAgendaView };

const WEEK_SHORT = Object.freeze(['一', '二', '三', '四', '五', '六', '日']);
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
  for (let iso = startIso; iso <= endIso; iso = addDaysIso(iso, 1)) {
    if (todoAppliesOnDate(todo, iso)) {
      days.push(iso);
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

function buildDayDotsHtml(dayEvents) {
  const visible = dayEvents.length > 3 ? dayEvents.slice(0, 2) : dayEvents;
  const dots = visible.map((item) => {
    const strong = item.todo_id
      ? item.assignee === '@me'
      : item.reminder_policy === 'alarm';
    return `<i class="${strong ? 'strong' : 'normal'}"></i>`;
  }).join('');
  const more = dayEvents.length > 3
    ? `<span class="cal-more">+${dayEvents.length - 2}</span>`
    : '';
  return `${dots}${more}`;
}

function buildCellAriaLabel(iso, dayEvents, lunar) {
  const [year, monthIdx, day] = parseIsoParts(iso);
  const dow = DOW_LABELS[isoWeekday(iso)] || '';
  const alarms = dayEvents.filter((item) => (
    item.todo_id ? item.assignee === '@me' : item.reminder_policy === 'alarm'
  )).length;
  const parts = [`${year}年${monthIdx + 1}月${day}日 ${dow}`];
  if (lunar) {
    parts.push(lunar);
  }
  if (dayEvents.length > 0) {
    parts.push(`共 ${dayEvents.length} 项安排`);
  }
  if (alarms > 0) {
    parts.push(`含 ${alarms} 个响铃提醒`);
  }
  return escapeHtml(parts.join('，'));
}

function isWeekendIso(iso) {
  const dow = isoWeekday(iso);
  return dow === 0 || dow === 6;
}

function buildMonthCellHtml(cell, state, dayEvents, expanded) {
  const classes = ['cal-cell'];
  if (isWeekendIso(cell.iso)) {
    classes.push('weekend');
  }
  if (cell.outside) {
    classes.push('outside');
  }
  if (cell.iso === state.todayIso) {
    classes.push('today');
  }
  const selected = cell.iso === state.selectedDate;
  const lunar = expanded && !cell.outside ? formatLunarShort(cell.iso) : '';
  const lunarHtml = lunar
    ? `<span class="cal-lunar" aria-hidden="true">${lunar}</span>`
    : '';
  const aria = buildCellAriaLabel(cell.iso, dayEvents, lunar);
  return `<button class="${classes.join(' ')}" type="button" role="gridcell" ` +
    `tabindex="${selected ? '0' : '-1'}" aria-label="${aria}" ` +
    `data-pick-date="${escapeHtml(cell.iso)}" aria-selected="${selected}">
    <span class="cal-num">${cell.day}</span>
    ${lunarHtml}
    <span class="cal-dots" aria-hidden="true">${buildDayDotsHtml(dayEvents)}</span>
  </button>`;
}

export function formatWeekRangeLabel(cells) {
  const [sy, sm, sd] = parseIsoParts(cells[0].iso);
  const [ey, em, ed] = parseIsoParts(cells[6].iso);
  if (sy !== ey) {
    return `${sy}年${sm + 1}月${sd}日 – ${ey}年${em + 1}月${ed}日`;
  }
  return `${sm + 1}月${sd}日 – ${em + 1}月${ed}日`;
}

function buildCalToolbarHtml(state, monthExpanded, weekCells) {
  const expandedAttr = `aria-expanded="${Boolean(monthExpanded)}"`;
  const modeLabel = monthExpanded
    ? `周条 ${CARET_UP_ICON}`
    : `全月 ${CARET_DOWN_ICON}`;
  const modeBtn = `<button class="text-btn with-icon" type="button" ` +
    `${expandedAttr} data-toggle-month-mode>${modeLabel}</button>`;
  if (!monthExpanded) {
    return `<div class="cal-toolbar">
      <div class="inline-actions">
        <button class="nav-arrow-btn" type="button" aria-label="上一周"
          data-week-step="-1">${CHEVRON_LEFT_SVG}</button>
        <span class="cal-week-label">${formatWeekRangeLabel(weekCells)}</span>
        <button class="nav-arrow-btn" type="button" aria-label="下一周"
          data-week-step="1">${CHEVRON_RIGHT_SVG}</button>
      </div>${modeBtn}
    </div>`;
  }
  const monthLabel = `${state.viewYear}年${state.viewMonth + 1}月`;
  return `<div class="cal-toolbar">
    <span class="cal-month-label">${monthLabel}</span>
    <div class="inline-actions">
      <button class="ghost-chip" type="button" data-month-today>今天</button>
      <button class="nav-arrow-btn" type="button" aria-label="上个月"
        data-month-step="-1">${CHEVRON_LEFT_SVG}</button>
      <button class="nav-arrow-btn" type="button" aria-label="下个月"
        data-month-step="1">${CHEVRON_RIGHT_SVG}</button>
      ${modeBtn}
    </div>
  </div>`;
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

function buildCalSurfaceHtml(state, surface) {
  const expanded = surface.expanded;
  const byDay = surface.byDay;
  const weekCells = surface.weekCells;
  const cells = surface.cells;
  const gridHtml = cells
    .map((c) => buildMonthCellHtml(c, state, byDay.get(c.iso) || [], expanded))
    .join('');
  const startIdx = surface.weekStart === 0 ? 6 : 0;
  const weekHtml = WEEK_SHORT.map((_, idx) => {
    const labelIdx = (startIdx + idx) % 7;
    const cls = labelIdx >= 5 ? ' class="weekend"' : '';
    return `<span${cls}>${WEEK_SHORT[labelIdx]}</span>`;
  }).join('');
  const gridCls = expanded ? 'cal-grid' : 'week-strip';
  return `<div class="cal-surface">
    ${buildCalToolbarHtml(state, expanded, weekCells)}
    <div class="cal-weekdays" aria-hidden="true">${weekHtml}</div>
    <div class="${gridCls}" role="grid" aria-label="选择日期">${gridHtml}</div>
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
      ${buildCalSurfaceHtml(state, { expanded, byDay, weekCells, cells, weekStart: ws })}
    </div>
    <div class="month-day-pane">
      ${buildSelectedDayHeadHtml(state, byDay.get(state.selectedDate) || [])}
      <div class="rows">${selected.dayRows || emptyDay}</div>
    </div>
  </div>`;
}
