import {
  addDaysIso,
  escapeHtml,
  formatChineseDate,
  localDateTimeMs,
  pad2,
  toMinutes
} from '../domain/date-time.js';
import {
  isLocalSessionState,
  isRecurringTodo,
  isTodoActive,
  isTodoRetreated,
  todoAppliesOnDate,
  todoTimeSortKey
} from '../domain/todo-model.js';
import { buildAppUpdateBannerHtml } from '../native/update-bridge.js';
import {
  buildHeroSlotHtml,
  itemTitle,
  occurrenceKey,
  resolveHeroSlot
} from './agenda-hero.js';
import { expandMasterEvents } from '../domain/calendar-model.js';
import { CHECK_ICON } from './icons.js';
import { CHEVRON_LEFT_SVG, CHEVRON_RIGHT_SVG } from './underlay.js';
import { buildItemDetailHtml } from './item-detail.js';
import { buildPermissionAlertHtml } from './settings-device.js';
import {
  describeSnapshotFreshness,
  isItemQueued
} from './sync-honesty.js';

function buildTimeCell(leftLabel, timeText) {
  if (!leftLabel) {
    return `<span class="row-time">${escapeHtml(timeText)}</span>`;
  }
  return `<span class="row-time"><span class="row-day-tag">` +
    `${escapeHtml(leftLabel)}</span><small>${escapeHtml(timeText)}</small></span>`;
}

function describeEventRowAria(ev, past, leftLabel) {
  const rawTitle = itemTitle(ev.title, '（无标题日程）');
  let stateHint = '';
  if (past) {
    stateHint = '，已结束';
  } else if (ev.reminder_policy === 'alarm') {
    stateHint = '，响铃提醒';
  }
  const dayPrefix = leftLabel ? `${leftLabel} ` : '';
  return escapeHtml(
    `${dayPrefix}${ev.start_hhmm}–${ev.end_hhmm} ${rawTitle}${stateHint}`
  );
}

export function isAgendaEventPast(ev, nowMs, todayIso) {
  if (todayIso && ev.instance_date !== todayIso) {
    return false;
  }
  return !ev.all_day &&
    localDateTimeMs(ev.instance_date, ev.end_hhmm) < nowMs;
}

function buildEventRowHtml(ev, { nowMs, ctx, leftLabel }) {
  const past = isAgendaEventPast(ev, nowMs, ctx?.state?.todayIso);
  const occId = `${escapeHtml(ev.event_id)}@${ev.instance_date}`;
  const cls = past ? 'row ultra past' : 'row ultra';
  const dotCls = !past && ev.reminder_policy === 'alarm' ? 'alarm' : '';
  const title = escapeHtml(itemTitle(ev.title, '（无标题日程）'));
  const aria = describeEventRowAria(ev, past, leftLabel);
  const timeText = ev.all_day ? '全天' : ev.start_hhmm;
  const expanded = ctx.expandedKey === occurrenceKey(ev);
  const detail = expanded
    ? buildItemDetailHtml('event', ev, ctx.state, ctx.ui)
    : '';
  const rowCls = expanded ? `${cls} is-expanded` : cls;
  const queued = isItemQueued(ctx.state, 'event', ev.event_id)
    ? '<span class="todo-mini-badge queued">待同步</span>'
    : '';
  return `<article class="${rowCls}" data-item-key="event:${occId}">
    <button class="row-ultra-btn" type="button" aria-expanded="${expanded}"
      aria-label="${aria}" data-toggle-item="event" data-item-id="${occId}">
      ${buildTimeCell(leftLabel, timeText)}
      <span class="row-title">${title}${queued}</span>
      <i class="state-dot ${dotCls}" aria-hidden="true"></i>
    </button>
    ${detail}
  </article>`;
}

function resolveTodoDotCls(todo) {
  if (!isTodoActive(todo) || isTodoRetreated(todo)) {
    return '';
  }
  if (todo.assignee === '@me' || todo.last_delivery_status === 'FAILED' ||
      todo.last_delivery_status === 'EXPIRED') {
    return 'alarm';
  }
  return todo.last_delivery_status === 'COMPLETED' ? 'ok' : '';
}

function buildAgendaTodoCheckHtml(todo, state) {
  if (isRecurringTodo(todo)) {
    return '';
  }
  const blocked = Boolean(todo.locked) && !isLocalSessionState(state);
  const id = escapeHtml(todo.todo_id);
  const label = escapeHtml(itemTitle(todo.text, '（无标题待办）'));
  return '<button class="todo-check agenda-check" type="button" ' +
    `${blocked ? 'disabled' : ''} aria-label="完成 ${label}" ` +
    `aria-pressed="${Boolean(todo.done)}" data-toggle-todo="${id}">` +
    `${todo.done ? CHECK_ICON : ''}</button>`;
}

function isAgendaTodoPast(todo, nowMs, iso) {
  if (!isTodoActive(todo) || isTodoRetreated(todo)) {
    return true;
  }
  const timed = todo.assignee !== 'none' && Boolean(todo.time_hhmm);
  return timed && localDateTimeMs(iso, todo.time_hhmm) < nowMs;
}

function describeTodoRowAria(todo, timeText, leftLabel) {
  const raw = itemTitle(todo.text, '（无标题待办）');
  let stateHint = '';
  if (todo.done) {
    stateHint = '，已完成';
  } else if (todo.assignee === '@me') {
    stateHint = '，手机响铃';
  }
  return escapeHtml(`${leftLabel ? `${leftLabel} ` : ''}${timeText} ${raw}${stateHint}`);
}

function buildTodoAgendaRowHtml(todo, { nowMs, ctx, iso, leftLabel }) {
  const past = isAgendaTodoPast(todo, nowMs, iso);
  const timed = todo.assignee !== 'none' && Boolean(todo.time_hhmm);
  const dotCls = resolveTodoDotCls(todo);
  const timeText = timed ? todo.time_hhmm : '待办';
  const id = escapeHtml(todo.todo_id);
  const aria = describeTodoRowAria(todo, timeText, leftLabel);
  const check = buildAgendaTodoCheckHtml(todo, ctx.state);
  const expanded = ctx.expandedKey === `todo:${todo.todo_id}`;
  const detail = expanded
    ? '<div class="todo-detail-cell">' +
      `${buildItemDetailHtml('todo', todo, ctx.state, ctx.ui)}</div>`
    : '';
  const rowCls = past ? 'row ultra past' : 'row ultra';
  return `<article class="${rowCls}" data-item-key="todo:${id}">
    <div class="row-ultra-wrap ${check ? 'has-check' : ''}">
      ${check}
      <button class="row-ultra-btn" type="button" aria-expanded="${expanded}"
        aria-label="${aria}" data-toggle-item="todo" data-item-id="${id}">
        ${buildTimeCell(leftLabel, timeText)}
        <span class="row-title">${escapeHtml(itemTitle(todo.text, '（无标题待办）'))}</span>
        <i class="state-dot ${dotCls}" aria-hidden="true"></i>
      </button>
    </div>
    ${detail}
  </article>`;
}

function appliesOnAgendaDate(todo, iso, todayIso) {
  if (todoAppliesOnDate(todo, iso)) {
    return true;
  }
  return iso === todayIso && Boolean(todo.done) &&
    !isRecurringTodo(todo) && todo.once_date === iso;
}

function todosOnDate(state, iso) {
  return (state.todos || [])
    .filter((todo) => appliesOnAgendaDate(todo, iso, state.todayIso))
    .sort((a, b) => todoTimeSortKey(a).localeCompare(todoTimeSortKey(b)));
}

function dayItemSortKey(item) {
  return item.todo_id ? todoTimeSortKey(item) : item.start_hhmm;
}

function itemEndMins(item) {
  if (item.todo_id) {
    return item.time_hhmm ? toMinutes(item.time_hhmm) + 15 : 0;
  }
  return item.all_day ? 0 : toMinutes(item.end_hhmm);
}

function itemStartMins(item) {
  if (item.todo_id) {
    return item.time_hhmm ? toMinutes(item.time_hhmm) : 9999;
  }
  return item.all_day ? -1 : toMinutes(item.start_hhmm);
}

function formatGapLabel(gap) {
  if (gap % 60 === 0) {
    return `${gap / 60}h`;
  }
  return `${Math.floor(gap / 60)}h ${gap % 60}m`;
}

function buildGapRowHtml(prev, cur, leftLabel) {
  if (leftLabel || !prev || prev.all_day || cur.all_day) {
    return '';
  }
  const gap = itemStartMins(cur) - itemEndMins(prev);
  if (gap < 90 || gap > 1200) {
    return '';
  }
  return `<div class="row-gap" aria-hidden="true">空档 ${formatGapLabel(gap)}</div>`;
}

function buildNowLineHtml(prev, cur, renderCtx) {
  const todayIso = renderCtx.ctx?.state?.todayIso;
  if (renderCtx.leftLabel || renderCtx.iso !== todayIso) {
    return '';
  }
  const now = new Date(renderCtx.nowMs);
  const mins = now.getHours() * 60 + now.getMinutes();
  const afterPrev = !prev || itemEndMins(prev) <= mins;
  const beforeCur = cur && itemStartMins(cur) > mins;
  if (!afterPrev || !beforeCur) {
    return '';
  }
  const hhmm = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
  return `<div class="now-line" aria-label="当前时间 ${hhmm}">` +
    `<span>now ${hhmm}</span></div>`;
}

export function buildDayItemRowsHtml(items, renderCtx) {
  const sorted = [...items]
    .sort((a, b) => dayItemSortKey(a).localeCompare(dayItemSortKey(b)));
  return sorted.map((item, idx) => {
    const prev = sorted[idx - 1] || null;
    const row = item.todo_id
      ? buildTodoAgendaRowHtml(item, renderCtx)
      : buildEventRowHtml(item, renderCtx);
    const gap = buildGapRowHtml(prev, item, renderCtx.leftLabel);
    return `${gap}${buildNowLineHtml(prev, item, renderCtx)}${row}`;
  }).join('');
}

function buildMergedDayRowsHtml(events, todos, renderCtx) {
  return buildDayItemRowsHtml([...events, ...todos], renderCtx);
}

function buildTomorrowSectionHtml(state, now, ctx) {
  const tomorrow = addDaysIso(state.todayIso, 1);
  const events = (state.monthEvents || []).filter(
    (ev) => ev.instance_date === tomorrow
  );
  const todos = todosOnDate(state, tomorrow);
  const merged = [...events, ...todos].sort((a, b) => (
    dayItemSortKey(a).localeCompare(dayItemSortKey(b))
  ));
  if (merged.length === 0) {
    return '';
  }
  const renderCtx = { nowMs: now, ctx, iso: tomorrow, leftLabel: '明天' };
  const rows = buildDayItemRowsHtml(merged.slice(0, 3), renderCtx);
  const more = merged.length > 3
    ? `<button class="done-link" type="button" data-goto-date="${tomorrow}">` +
      `<span>查看明天全部 ${merged.length} 项</span>` +
      `<span class="with-icon">›</span></button>`
    : '';
  return `<div class="col-head"><span>明天 · ${formatChineseDate(tomorrow)}</span></div>` +
    `<div class="rows">${rows}${more}</div>`;
}

function hasMeTodoAlarm(state) {
  return (state.todos || []).some(
    (t) => t.assignee === '@me' && isTodoActive(t)
  );
}

function hasActiveMeAlarm(state) {
  const evAlarm = (state.todayEvents || []).some(
    (ev) => ev.reminder_policy === 'alarm'
  );
  return hasMeTodoAlarm(state) || evAlarm;
}

function buildHeroBoundaryHtml(merged, next, renderCtx) {
  if (!next || next.all_day) {
    return '';
  }
  const startMs = localDateTimeMs(next.instance_date, next.start_hhmm);
  if (startMs <= renderCtx.nowMs) {
    return '';
  }
  const prev = merged.at(-1) || null;
  const gap = buildGapRowHtml(prev, next, renderCtx.leftLabel);
  return `${buildNowLineHtml(prev, next, renderCtx)}${gap}`;
}

function buildShiftedDayHtml(state, offset, now, ctx) {
  const iso = addDaysIso(state.todayIso, offset);
  const dayNames = { '-1': '昨天', '1': '明天' };
  const label = dayNames[String(offset)] || '日程';
  const events = expandMasterEvents(state.masterEvents || [], iso, iso);
  const rows = buildMergedDayRowsHtml(events, todosOnDate(state, iso), {
    nowMs: now, ctx, iso, leftLabel: ''
  });
  const empty = rows ? '' : '<div class="empty unboxed">这一天暂无安排</div>';
  return `<div class="foreground-stack shifted-day">
    <div class="col-head shifted-head">
      <span>${label} · ${formatChineseDate(iso)}</span>
      <button class="ghost-chip" type="button" data-agenda-shift="reset">回到今天</button>
    </div>
    <div class="rows">${rows}${empty}</div>
    <div class="shift-nav">
      <button class="cmd-quiet outlined with-icon" type="button" data-agenda-shift="-1">${CHEVRON_LEFT_SVG}<span>前一天</span></button>
      <button class="cmd-quiet outlined with-icon" type="button" data-agenda-shift="1"><span>后一天</span>${CHEVRON_RIGHT_SVG}</button>
    </div>
  </div>`;
}

function buildAgendaOfflineBanner(state) {
  const text = describeSnapshotFreshness(state);
  return text ? `<div class="offline-banner" role="status">${text}</div>` : '';
}

export function renderAgendaView(state, nowMs, expandedKey, ui) {
  const now = nowMs ?? Date.now();
  const ctx = { state, expandedKey, ui };
  if (ui?.agendaDayOffset) {
    return buildShiftedDayHtml(state, ui.agendaDayOffset, now, ctx);
  }
  const slot = resolveHeroSlot(state.todayEvents, now);
  const todayTodos = todosOnDate(state, state.todayIso);
  const renderCtx = { nowMs: now, ctx, iso: state.todayIso, leftLabel: '' };
  const merged = [...slot.others, ...todayTodos].sort(
    (a, b) => dayItemSortKey(a).localeCompare(dayItemSortKey(b))
  );
  const rows = buildMergedDayRowsHtml(slot.others, todayTodos, renderCtx);
  const boundary = buildHeroBoundaryHtml(merged, slot.next, renderCtx);
  const hasRows = slot.next || todayTodos.length > 0;
  const emptyRest = !slot.allEnded && hasRows
    ? '<div class="row compact"><span class="row-meta">今日无其他安排</span></div>'
    : '';
  return `<div class="foreground-stack">
    ${buildAppUpdateBannerHtml(state)}
    ${buildAgendaOfflineBanner(state)}
    ${hasActiveMeAlarm(state) ? buildPermissionAlertHtml(state.nativePermissions) : ''}
    ${buildHeroSlotHtml(state, slot, now, ctx)}
    <div class="col-head"><span>今日 · ${formatChineseDate(state.todayIso)}</span></div>
    <div class="rows">${rows || emptyRest}${boundary}</div>
    ${buildTomorrowSectionHtml(state, now, ctx)}
  </div>`;
}
