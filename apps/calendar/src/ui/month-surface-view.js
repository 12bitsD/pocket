import {
  DOW_LABELS,
  escapeHtml,
  isoWeekday,
  parseIsoParts
} from '../domain/date-time.js';
import { formatLunarShort } from '../domain/schedule-tools.js';
import { CARET_DOWN_ICON, CARET_UP_ICON } from './icons.js';
import { CHEVRON_LEFT_SVG, CHEVRON_RIGHT_SVG } from './underlay.js';

const WEEK_SHORT = Object.freeze(['一', '二', '三', '四', '五', '六', '日']);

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
  const lunarHtml = expanded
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

export function buildCalSurfaceHtml(state, view) {
  const gridHtml = view.cells
    .map((c) => buildMonthCellHtml(
      c, state, view.byDay.get(c.iso) || [], view.expanded
    ))
    .join('');
  const startIdx = view.weekStart === 0 ? 6 : 0;
  const weekHtml = WEEK_SHORT.map((_, idx) => {
    const labelIdx = (startIdx + idx) % 7;
    const cls = labelIdx >= 5 ? ' class="weekend"' : '';
    return `<span${cls}>${WEEK_SHORT[labelIdx]}</span>`;
  }).join('');
  const gridCls = view.expanded ? 'cal-grid' : 'week-strip';
  return `<div class="cal-surface">
    ${buildCalToolbarHtml(state, view.expanded, view.weekCells)}
    <div class="cal-weekdays" aria-hidden="true">${weekHtml}</div>
    <div class="${gridCls}" role="grid" aria-label="选择日期">${gridHtml}</div>
  </div>`;
}
