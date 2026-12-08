import { escapeHtml } from '../domain/blocks.js';
import {
  EVENT_RANGES,
  classifyEvent,
  eventDayLabel,
  formatEventTime,
  resolveEventWindow,
  selectEventsForBlock
} from '../domain/events-view.js';

function dotClass(ev, status) {
  const strong = ev.reminder_policy && ev.reminder_policy !== 'none';
  if (status === 'ongoing') {
    return ' is-live';
  }
  return strong && status !== 'past' ? ' is-strong' : '';
}

function renderEventAction(ev, eid, title, activeNoteId) {
  if (ev.note_id && ev.note_id === activeNoteId) {
    return '<span class="ev-self-tag">已关联本页</span>';
  }
  if (ev.note_id) {
    const nid = escapeHtml(ev.note_id);
    return `<button type="button" class="ev-note-link" data-open-note="${nid}">纪要</button>`;
  }
  return (
    `<button type="button" class="ev-note-link" ` +
    `data-new-event-note="${eid}" data-event-title="${title}">写纪要</button>`
  );
}

function renderEventRow(ev, ctx) {
  const status = classifyEvent(ev, ctx.now, ctx.todayIso);
  const eid = escapeHtml(ev.event_id || '');
  const title = escapeHtml(ev.title || '未命名日程');
  const day = ev.instance_date || ev.event_date || ctx.todayIso;
  const dayTag = ctx.multiDay
    ? `<span class="ev-day">${escapeHtml(eventDayLabel(day, ctx.todayIso))}</span>`
    : '';
  const live =
    status === 'ongoing'
      ? '<span class="ev-status-tag">进行中</span>'
      : '';
  const loc = ev.location
    ? `<div class="ev-sub">${escapeHtml(ev.location)}</div>`
    : '';
  return (
    `<li class="ev-row is-${status}">` +
    `<div class="ev-time-col"><span class="ev-time">${escapeHtml(formatEventTime(ev))}</span>${dayTag}</div>` +
    `<span class="ev-dot${dotClass(ev, status)}" aria-hidden="true"></span>` +
    `<div class="ev-main"><div class="ev-title-line">${live}<span class="ev-title">${title}</span></div>${loc}</div>` +
    `<div class="ev-actions">${renderEventAction(ev, eid, title, ctx.activeNoteId)}</div></li>`
  );
}

function renderRangeTabs(blk, activeRange) {
  if (blk.props?.event_id) {
    return '';
  }
  const bid = escapeHtml(blk.id);
  const tabs = EVENT_RANGES.map((r) => {
    const on = r.id === activeRange;
    return (
      `<button type="button" role="tab" aria-selected="${on}" ` +
      `class="ev-tab${on ? ' is-active' : ''}" ` +
      `data-event-range="${r.id}" data-event-block="${bid}">${r.label}</button>`
    );
  }).join('');
  return `<div class="ev-tabs" role="tablist" aria-label="日程范围">${tabs}</div>`;
}

export function renderEventsCard(blk, ctx) {
  const props = blk.props || {};
  const items = selectEventsForBlock(ctx.events, props, ctx.todayIso);
  const win = resolveEventWindow(props, ctx.todayIso);
  const multiDay = win.range === 'week';
  const rows = items
    .map((ev) => renderEventRow(ev, { ...ctx, multiDay }))
    .join('');
  const emptyText = ctx.isCloud
    ? '这段时间暂无日程安排，留白给你专注写作。'
    : '连接 Pocket Cloud 后，这里会实时同步你的 Calendar 日程。';
  const rowsHtml = rows || `<li class="ev-empty">${emptyText}</li>`;
  const label = props.event_id
    ? '关联日程'
    : `日程 · ${multiDay ? '本周安排' : eventDayLabel(win.start, ctx.todayIso)}`;
  return (
    `<section class="blk-events" aria-label="${escapeHtml(label)}">` +
    `<header class="ev-head"><div class="ev-head-left">` +
    `<span class="ev-kicker">CALENDAR</span>` +
    `<strong class="ev-heading">${escapeHtml(label)}</strong>` +
    `<span class="ev-count">${items.length} 场</span></div>` +
    `${renderRangeTabs(blk, win.range)}</header>` +
    `<ul class="ev-list">${rowsHtml}</ul></section>`
  );
}
