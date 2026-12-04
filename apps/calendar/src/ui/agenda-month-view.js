import {
  addDaysIso,
  buildMonthCells,
  escapeHtml,
  formatChineseDate,
  mondayIndexFromIso,
  parseIsoParts
} from '../domain/date-time.js';
import { formatLunarShort } from '../domain/schedule-tools.js';
import { todoAppliesOnDate, todoTimeSortKey } from '../domain/todo-model.js';
import { buildDayItemRowsHtml, renderAgendaView } from './agenda-view.js';
import { CARET_DOWN_ICON, CARET_UP_ICON } from './icons.js';
import { CHEVRON_LEFT_SVG, CHEVRON_RIGHT_SVG } from './underlay.js';

export { renderAgendaView };

const WEEK_SHORT = Object.freeze(['一', '二', '三', '四', '五', '六', '日']);

function todosOnDate(state, iso) {
  return (state.todos || [])
    .filter((todo) => todoAppliesOnDate(todo, iso))
    .sort((a, b) => todoTimeSortKey(a).localeCompare(todoTimeSortKey(b)));
}

export function buildWeekCells(focusIso) {
  const mondayOffset = mondayIndexFromIso(focusIso);
  const mondayIso = addDaysIso(focusIso, -mondayOffset);
  return Array.from({ length: 7 }, (_, idx) => {
    const iso = addDaysIso(mondayIso, idx);
    return { iso, day: Number(iso.slice(8, 10)), outside: false };
  });
}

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

function groupMonthItemsByDate(state, startIso, endIso) {
  const byDay = groupEventsByDate(state.monthEvents);
  let iso = startIso;
  while (iso <= endIso) {
    const todos = todosOnDate(state, iso);
    if (todos.length > 0) {
      byDay.set(iso, [...(byDay.get(iso) || []), ...todos]);
    }
    iso = addDaysIso(iso, 1);
  }
  return byDay;
}

function buildMonthCellHtml(cell, state, dayEvents, expanded) {
  const dots = dayEvents.slice(0, 3).map((item) => {
    const strong = item.todo_id
      ? item.assignee === '@me'
      : item.reminder_policy === 'alarm';
    return `<i class="${strong ? 'strong' : 'normal'}"></i>`;
  }).join('');
  const classes = ['cal-cell'];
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
  const countLabel = dayEvents.length > 0 ? ` · ${dayEvents.length} 项` : '';
  const aria = escapeHtml(`${cell.iso} ${lunar}${countLabel}`);
  return `<button class="${classes.join(' ')}" type="button" ` +
    `aria-label="${aria}" ` +
    `data-pick-date="${escapeHtml(cell.iso)}" aria-selected="${selected}">
    <span class="cal-num">${cell.day}</span>
    ${lunarHtml}
    <span class="cal-dots">${dots}</span>
  </button>`;
}

function formatWeekRangeLabel(cells) {
  const [, sm, sd] = parseIsoParts(cells[0].iso);
  const [, em, ed] = parseIsoParts(cells[6].iso);
  return `${sm + 1}月${sd}日 – ${em + 1}月${ed}日`;
}

function buildCalToolbarHtml(state, monthExpanded, weekCells) {
  const modeLabel = monthExpanded
    ? `周条 ${CARET_UP_ICON}`
    : `全月 ${CARET_DOWN_ICON}`;
  const modeBtn = `<button class="text-btn with-icon" type="button" ` +
    `data-toggle-month-mode>${modeLabel}</button>`;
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
  const monthLabel = `${state.viewYear}年 ${state.viewMonth + 1}月`;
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

function buildSelectedDayHeadHtml(state, count) {
  const dateLabel = formatChineseDate(state.selectedDate);
  const todayBtn = state.selectedDate === state.todayIso
    ? ''
    : '<button class="text-btn" type="button" data-month-today>回到今天</button>';
  return `<div class="col-head">
    <span>${escapeHtml(dateLabel)} · ${count} 项</span>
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
  const weekHtml = WEEK_SHORT.map((w) => `<span>${w}</span>`).join('');
  const gridCls = expanded ? 'cal-grid' : 'week-strip';
  return `<div class="cal-surface">
    ${buildCalToolbarHtml(state, expanded, weekCells)}
    <div class="cal-weekdays">${weekHtml}</div>
    <div class="${gridCls}">${gridHtml}</div>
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

export function renderMonthView(state, monthExpanded, expandedKey, ui) {
  const expanded = Boolean(monthExpanded);
  const ctx = { state, expandedKey, ui };
  const weekCells = buildWeekCells(state.selectedDate);
  const cells = expanded
    ? buildMonthCells(state.viewYear, state.viewMonth)
    : weekCells;
  const byDay = groupMonthItemsByDate(state, cells[0].iso, cells.at(-1).iso);
  const selected = buildSelectedDayRowsHtml(state, byDay, ctx, Date.now());
  const emptyDay = '<div class="row compact">' +
    '<span class="row-meta">当日暂无日程安排</span></div>';
  return `<div class="foreground-stack">
    ${buildCalSurfaceHtml(state, { expanded, byDay, weekCells, cells })}
    ${buildSelectedDayHeadHtml(state, selected.selectedCount)}
    <div class="rows">${selected.dayRows || emptyDay}</div>
  </div>`;
}
