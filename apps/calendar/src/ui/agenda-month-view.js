import {
  DOW_LABELS,
  addDaysIso,
  buildMonthCells,
  escapeHtml,
  formatDelta,
  isoWeekday,
  localDateTimeMs,
  mondayIndexFromIso,
  parseIsoParts
} from '../domain/date-time.js';
import { buildAppUpdateBannerHtml } from '../native/update-bridge.js';
import { todoAppliesOnDate, todoTimeSortKey } from '../domain/todo-model.js';
import { buildItemDetailHtml } from './item-detail.js';
import { CHEVRON_LEFT_SVG, CHEVRON_RIGHT_SVG } from './underlay.js';

const WEEK_SHORT = Object.freeze(['一', '二', '三', '四', '五', '六', '日']);

function resolveHeroState(next, nowMs) {
  const startMs = localDateTimeMs(next.instance_date, next.start_hhmm);
  const endMs = localDateTimeMs(next.instance_date, next.end_hhmm);
  if (startMs > nowMs) {
    const head = `<b>${formatDelta(startMs - nowMs)}</b> 后开始`;
    return { dotCls: 'mark', head, pct: null };
  }
  if (endMs >= nowMs) {
    const span = Math.max(1, endMs - startMs);
    const pct = Math.min(100, Math.max(0, ((nowMs - startMs) / span) * 100));
    return {
      dotCls: 'mark',
      head: `正在进行 · 剩 ${formatDelta(endMs - nowMs)}`,
      pct: pct.toFixed(1)
    };
  }
  return { dotCls: 'off', head: '今日已结束 · 末场回顾', pct: null };
}

function occurrenceKey(ev) {
  return `event:${ev.event_id}@${ev.instance_date}`;
}

function buildAgendaHeroHtml(next, nowMs, ctx) {
  const { dotCls, head, pct } = resolveHeroState(next, nowMs);
  const id = escapeHtml(next.event_id);
  const occId = `${id}@${next.instance_date}`;
  const span = `${escapeHtml(next.start_hhmm)} – ${escapeHtml(next.end_hhmm)}`;
  const progress = pct === null
    ? ''
    : '<div class="progress-track"><div class="progress-fill" ' +
      `style="width:${pct}%"></div></div>`;
  const detail = ctx.expandedKey === occurrenceKey(next)
    ? buildItemDetailHtml('event', next, ctx.state, ctx.ui)
    : '';
  return `<article class="hero" data-item-key="${occurrenceKey(next)}">
    <button class="hero-main-btn" type="button"
      data-toggle-item="event" data-item-id="${occId}">
      <div class="hero-kicker">
        <span class="t-minus"><i class="dot ${dotCls}"></i>${head}</span>
        <span class="hero-end">${escapeHtml(next.end_hhmm)} 结束</span>
      </div>
      <span class="hero-range">${span}</span>
      <span class="hero-event-title">${escapeHtml(next.title)}</span>
      ${progress}
    </button>
    ${detail}
  </article>`;
}

function buildEventRowHtml(ev, { nowMs, ctx, leftLabel }) {
  const past = localDateTimeMs(ev.instance_date, ev.end_hhmm) < nowMs;
  const occId = `${escapeHtml(ev.event_id)}@${ev.instance_date}`;
  const cls = past ? 'row ultra past' : 'row ultra';
  const dotCls = ev.reminder_policy === 'alarm' ? 'alarm' : '';
  const detail = ctx.expandedKey === occurrenceKey(ev)
    ? buildItemDetailHtml('event', ev, ctx.state, ctx.ui)
    : '';
  const timeCell = leftLabel
    ? `<span class="row-time">${leftLabel}<small>${escapeHtml(ev.start_hhmm)}</small></span>`
    : `<span class="row-time">${escapeHtml(ev.start_hhmm)}</span>`;
  return `<article class="${cls}">
    <button class="row-ultra-btn" type="button"
      data-toggle-item="event" data-item-id="${occId}">
      ${timeCell}
      <span class="row-title">${escapeHtml(ev.title)}</span>
      <i class="state-dot ${dotCls}" aria-hidden="true"></i>
    </button>
    ${detail}
  </article>`;
}

function resolveTodoDotCls(todo) {
  if (todo.assignee === '@me') {
    return 'alarm';
  }
  if (todo.last_delivery_status === 'COMPLETED') {
    return 'ok';
  }
  return '';
}

function buildTodoAgendaRowHtml(todo, { nowMs, ctx, iso, leftLabel }) {
  const timed = todo.assignee !== 'none' && Boolean(todo.time_hhmm);
  const past = timed && localDateTimeMs(iso, todo.time_hhmm) < nowMs;
  const dotCls = resolveTodoDotCls(todo);
  const timeText = timed ? todo.time_hhmm : '待办';
  const id = escapeHtml(todo.todo_id);
  const detail = ctx.expandedKey === `todo:${todo.todo_id}`
    ? '<div class="todo-detail-cell">' +
      `${buildItemDetailHtml('todo', todo, ctx.state, ctx.ui)}</div>`
    : '';
  const timeCell = leftLabel
    ? `<span class="row-time">${leftLabel}<small>` +
      `${escapeHtml(timeText)}</small></span>`
    : `<span class="row-time">${escapeHtml(timeText)}</span>`;
  return `<article class="${past ? 'row ultra past' : 'row ultra'}">
    <button class="row-ultra-btn" type="button"
      data-toggle-item="todo" data-item-id="${id}">
      ${timeCell}
      <span class="row-title">${escapeHtml(todo.text)}</span>
      <i class="state-dot ${dotCls}" aria-hidden="true"></i>
    </button>
    ${detail}
  </article>`;
}

function todosOnDate(state, iso) {
  return (state.todos || [])
    .filter((todo) => todoAppliesOnDate(todo, iso))
    .sort((a, b) => todoTimeSortKey(a).localeCompare(todoTimeSortKey(b)));
}

function dayItemSortKey(item) {
  return item.todo_id ? todoTimeSortKey(item) : item.start_hhmm;
}

function buildDayItemRowsHtml(items, renderCtx) {
  return [...items]
    .sort((a, b) => dayItemSortKey(a).localeCompare(dayItemSortKey(b)))
    .map((item) => item.todo_id
      ? buildTodoAgendaRowHtml(item, renderCtx)
      : buildEventRowHtml(item, renderCtx))
    .join('');
}

function buildMergedDayRowsHtml(events, todos, renderCtx) {
  return buildDayItemRowsHtml([...events, ...todos], renderCtx);
}

function buildTomorrowSectionHtml(state, now, ctx) {
  const tomorrow = addDaysIso(state.todayIso, 1);
  const rows = buildMergedDayRowsHtml(
    (state.monthEvents || []).filter((ev) => ev.instance_date === tomorrow),
    todosOnDate(state, tomorrow),
    { nowMs: now, ctx, iso: tomorrow, leftLabel: '明天' }
  );
  if (!rows) {
    return '';
  }
  return `<div class="col-head"><span>明天 · ${tomorrow}</span></div>` +
    `<div class="rows">${rows}</div>`;
}

export function renderAgendaView(state, nowMs, expandedKey, ui) {
  const now = nowMs ?? Date.now();
  const ctx = { state, expandedKey, ui };
  const todayList = state.todayEvents;
  const next = todayList.find(
    (ev) => localDateTimeMs(ev.instance_date, ev.end_hhmm) >= now
  ) || todayList.at(-1) || null;
  const others = next
    ? todayList.filter((ev) => ev.event_id !== next.event_id)
    : [];
  const hero = next
    ? buildAgendaHeroHtml(next, now, ctx)
    : `<div class="empty">今天（${escapeHtml(state.todayIso)}）没有日程安排<br>` +
      '<button class="cmd-quiet outlined" type="button" data-open-event>' +
      '+ 新建今日日程</button></div>';
  const rows = buildMergedDayRowsHtml(
    others,
    todosOnDate(state, state.todayIso),
    { nowMs: now, ctx, iso: state.todayIso, leftLabel: '' }
  );
  const emptyRest = '<div class="row compact">' +
    '<span class="row-meta">今日其余时段空闲</span></div>';
  return `<div class="foreground-stack">
    ${buildAppUpdateBannerHtml(state)}
    ${hero}
    <div class="col-head"><span>今日 · ${escapeHtml(state.todayIso)}</span></div>
    <div class="rows">${rows || emptyRest}</div>
    ${buildTomorrowSectionHtml(state, now, ctx)}
  </div>`;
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

function buildMonthCellHtml(cell, state, dayEvents) {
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
  const countLabel = dayEvents.length > 0 ? ` · ${dayEvents.length} 项` : '';
  const aria = escapeHtml(`${cell.iso}${countLabel}`);
  return `<button class="${classes.join(' ')}" type="button" ` +
    `aria-label="${aria}" ` +
    `data-pick-date="${escapeHtml(cell.iso)}" aria-selected="${selected}">
    <span class="cal-num">${cell.day}</span>
    <span class="cal-dots">${dots}</span>
  </button>`;
}

function formatWeekRangeLabel(cells) {
  const [, sm, sd] = parseIsoParts(cells[0].iso);
  const [, em, ed] = parseIsoParts(cells[6].iso);
  return `${sm + 1}月${sd}日 – ${em + 1}月${ed}日`;
}

function buildCalToolbarHtml(state, monthExpanded, weekCells) {
  const modeBtn = `<button class="text-btn" type="button" ` +
    `data-toggle-month-mode>${monthExpanded ? '周条 ▴' : '全月 ▾'}</button>`;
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
  const dow = DOW_LABELS[isoWeekday(state.selectedDate)] || '';
  const todayBtn = state.selectedDate === state.todayIso
    ? ''
    : '<button class="text-btn" type="button" data-month-today>回到今天</button>';
  return `<div class="col-head">
    <span>${escapeHtml(state.selectedDate)} ${dow} · ${count} 项</span>
    ${todayBtn}
  </div>`;
}

function buildCalSurfaceHtml(state, surface) {
  const expanded = surface.expanded;
  const byDay = surface.byDay;
  const weekCells = surface.weekCells;
  const cells = surface.cells;
  const gridHtml = cells
    .map((c) => buildMonthCellHtml(c, state, byDay.get(c.iso) || []))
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
