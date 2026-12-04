import {
  addDaysIso,
  escapeHtml,
  formatChineseDate,
  formatCountdownText,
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
    const head = `<b>${formatCountdownText(startMs - nowMs)}</b> 后开始`;
    return { dotCls: 'mark', head, pct: null };
  }
  if (endMs >= nowMs) {
    const span = Math.max(1, endMs - startMs);
    const pct = Math.min(100, Math.max(0, ((nowMs - startMs) / span) * 100));
    return {
      dotCls: 'mark',
      head: `进行中 · 还剩 ${formatCountdownText(endMs - nowMs)}`,
      pct: Math.round(pct)
    };
  }
  return { dotCls: 'off', head: '今日日程已全部结束', pct: null };
}

function occurrenceKey(ev) {
  return `event:${ev.event_id}@${ev.instance_date}`;
}

function buildHeroProgressHtml(pct) {
  if (pct === null) {
    return '';
  }
  return '<div class="progress-track" role="progressbar" ' +
    'aria-label="日程进行进度" aria-valuemin="0" aria-valuemax="100" ' +
    `aria-valuenow="${pct}"><div class="progress-fill" ` +
    `style="transform:scaleX(${(pct / 100).toFixed(3)})"></div></div>`;
}

function buildAgendaHeroHtml(next, nowMs, ctx) {
  const { dotCls, head, pct } = resolveHeroState(next, nowMs);
  const id = escapeHtml(next.event_id);
  const occId = `${id}@${next.instance_date}`;
  const span = `${escapeHtml(next.start_hhmm)} – ${escapeHtml(next.end_hhmm)}`;
  const expanded = ctx.expandedKey === occurrenceKey(next);
  const detail = expanded
    ? buildItemDetailHtml('event', next, ctx.state, ctx.ui)
    : '';
  return `<article class="hero" data-item-key="${occurrenceKey(next)}">
    <button class="hero-main-btn" type="button" aria-expanded="${expanded}"
      data-toggle-item="event" data-item-id="${occId}">
      <div class="hero-kicker">
        <span class="t-minus"><i class="dot ${dotCls}"></i>${head}</span>
        <span class="hero-end">` +
      `${formatDurationLabel(next.start_hhmm, next.end_hhmm)}</span>
      </div>
      <span class="hero-range">${span}</span>
      <span class="hero-event-title">${escapeHtml(next.title)}</span>
      ${buildHeroProgressHtml(pct)}
    </button>
    ${detail}
  </article>`;
}

function buildEventRowHtml(ev, { nowMs, ctx, leftLabel }) {
  const past = localDateTimeMs(ev.instance_date, ev.end_hhmm) < nowMs;
  const occId = `${escapeHtml(ev.event_id)}@${ev.instance_date}`;
  const cls = past ? 'row ultra past' : 'row ultra';
  const dotCls = ev.reminder_policy === 'alarm' ? 'alarm' : '';
  const expanded = ctx.expandedKey === occurrenceKey(ev);
  const detail = expanded
    ? buildItemDetailHtml('event', ev, ctx.state, ctx.ui)
    : '';
  const timeCell = leftLabel
    ? `<span class="row-time">${leftLabel}<small>${escapeHtml(ev.start_hhmm)}</small></span>`
    : `<span class="row-time">${escapeHtml(ev.start_hhmm)}</span>`;
  return `<article class="${cls}">
    <button class="row-ultra-btn" type="button" aria-expanded="${expanded}"
      data-toggle-item="event" data-item-id="${occId}">
      ${timeCell}
      <span class="row-title">${escapeHtml(ev.title)}</span>
      <i class="state-dot ${dotCls}" aria-hidden="true"></i>
    </button>
    ${detail}
  </article>`;
}

function resolveTodoDotCls(todo) {
  if (todo.assignee === '@me' || todo.last_delivery_status === 'FAILED' ||
      todo.last_delivery_status === 'EXPIRED') {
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
  const expanded = ctx.expandedKey === `todo:${todo.todo_id}`;
  const detail = expanded
    ? '<div class="todo-detail-cell">' +
      `${buildItemDetailHtml('todo', todo, ctx.state, ctx.ui)}</div>`
    : '';
  const timeCell = leftLabel
    ? `<span class="row-time">${leftLabel}<small>` +
      `${escapeHtml(timeText)}</small></span>`
    : `<span class="row-time">${escapeHtml(timeText)}</span>`;
  return `<article class="${past ? 'row ultra past' : 'row ultra'}">
    <button class="row-ultra-btn" type="button" aria-expanded="${expanded}"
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
    : `<div class="empty unboxed">今天（${formatChineseDate(state.todayIso)}）暂无日程<br>` +
      '<button class="cmd-quiet outlined with-icon" type="button" ' +
      `data-open-event>${PLUS_ICON} 新建今日日程</button></div>`;
  const todayTodos = todosOnDate(state, state.todayIso);
  const rows = buildMergedDayRowsHtml(
    others,
    todayTodos,
    { nowMs: now, ctx, iso: state.todayIso, leftLabel: '' }
  );
  const emptyRest = next || todayTodos.length > 0
    ? '<div class="row compact"><span class="row-meta">今日无其他安排</span></div>'
    : '';
  return `<div class="foreground-stack">
    ${buildAppUpdateBannerHtml(state)}
    ${hero}
    <div class="col-head"><span>今日 · ${formatChineseDate(state.todayIso)}</span></div>
    <div class="rows">${rows || emptyRest}</div>
    ${buildTomorrowSectionHtml(state, now, ctx)}
  </div>`;
}
