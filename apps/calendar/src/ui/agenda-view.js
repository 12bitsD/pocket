import {
  addDaysIso,
  escapeHtml,
  formatDelta,
  formatDurationLabel,
  localDateTimeMs
} from '../domain/date-time.js';
import { todoAppliesOnDate, todoTimeSortKey } from '../domain/todo-model.js';
import { buildAppUpdateBannerHtml } from '../native/update-bridge.js';
import { PLUS_ICON } from './icons.js';
import { buildItemDetailHtml } from './item-detail.js';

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
        <span class="hero-end">` +
      `${formatDurationLabel(next.start_hhmm, next.end_hhmm)}</span>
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

export function buildDayItemRowsHtml(items, renderCtx) {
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
      '<button class="cmd-quiet outlined with-icon" type="button" ' +
      `data-open-event>${PLUS_ICON} 新建今日日程</button></div>`;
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
