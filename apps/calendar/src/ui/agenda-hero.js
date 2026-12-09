import {
  addDaysIso,
  escapeHtml,
  formatChineseDate,
  formatCountdownText,
  formatDurationLabel,
  localDateTimeMs
} from '../domain/date-time.js';
import { resolveHeroHeadLabel } from './agenda-clock.js';
import { isTodoActive, todoAppliesOnDate } from '../domain/todo-model.js';
import { PLUS_ICON } from './icons.js';
import { buildItemDetailHtml } from './item-detail.js';

export { resolveHeroHeadLabel };

export function occurrenceKey(ev) {
  return `event:${ev.event_id}@${ev.instance_date}`;
}

export function itemTitle(raw, fallback) {
  return String(raw || '').trim() || fallback;
}

function resolveHeroState(next, nowMs) {
  if (next.all_day) {
    return { dotCls: 'mark', head: '全天日程 · 今天', pct: null };
  }
  const startMs = localDateTimeMs(next.instance_date, next.start_hhmm);
  const endMs = localDateTimeMs(next.instance_date, next.end_hhmm);
  if (startMs > nowMs) {
    const head = `<b>${formatCountdownText(startMs - nowMs)}</b> 后开始`;
    return { dotCls: 'mark', head, pct: null };
  }
  if (endMs >= nowMs) {
    const span = Math.max(1, endMs - startMs);
    const pct = Math.min(100, Math.max(0, ((nowMs - startMs) / span) * 100));
    const remain = formatCountdownText(endMs - nowMs);
    return {
      dotCls: 'mark',
      head: resolveHeroHeadLabel(pct, remain),
      pct: Math.round(pct)
    };
  }
  return { dotCls: 'off', head: '今日日程已全部结束', pct: null };
}

function buildHeroProgressHtml(pct) {
  if (pct === null) {
    return '';
  }
  const cls = pct >= 90 ? 'progress-track ending-soon' : 'progress-track';
  return `<div class="${cls}" role="progressbar" ` +
    'aria-label="日程进行进度" aria-valuemin="0" aria-valuemax="100" ' +
    `aria-valuenow="${pct}"><div class="progress-fill" ` +
    `style="transform:scaleX(${(pct / 100).toFixed(3)})"></div></div>`;
}

function describeHeroAria(next, dur) {
  const raw = itemTitle(next.title, '（无标题日程）');
  const span = `${next.start_hhmm} – ${next.end_hhmm}`;
  const alarm = next.reminder_policy === 'alarm' ? '，响铃提醒' : '';
  const conflict = next.has_conflict ? '，与其他日程时间重叠' : '';
  return escapeHtml(`${span}，${raw}，时长 ${dur}${alarm}${conflict}`);
}

function buildAgendaHeroHtml(next, nowMs, ctx) {
  const { dotCls, head, pct } = resolveHeroState(next, nowMs);
  const occId = `${escapeHtml(next.event_id)}@${next.instance_date}`;
  const title = escapeHtml(itemTitle(next.title, '（无标题日程）'));
  const dur = formatDurationLabel(next.start_hhmm, next.end_hhmm);
  const span = `${escapeHtml(next.start_hhmm)} – ${escapeHtml(next.end_hhmm)}`;
  const aria = describeHeroAria(next, dur);
  const expanded = ctx.expandedKey === occurrenceKey(next);
  const detail = expanded
    ? buildItemDetailHtml('event', next, ctx.state, ctx.ui)
    : '';
  return `<article class="hero" data-item-key="${occurrenceKey(next)}">
    <button class="hero-main-btn" type="button" aria-expanded="${expanded}"
      aria-label="${aria}"
      data-toggle-item="event" data-item-id="${occId}">
      <div class="hero-kicker">
        <span class="t-minus"><i class="dot ${dotCls}"></i>${head}</span>
        <span class="hero-end">${next.has_conflict
          ? '<span class="hero-conflict-tag">时间重叠</span>' : ''}${dur}</span>
      </div>
      <span class="hero-range">${span}</span>
      <span class="hero-event-title">${title}</span>
      ${buildHeroProgressHtml(pct)}
    </button>
    ${detail}
  </article>`;
}

function isEventEnded(ev, now) {
  return !ev.all_day && localDateTimeMs(ev.instance_date, ev.end_hhmm) < now;
}

function tomorrowSortKey(item) {
  if (item.todo_id) {
    return item.time_hhmm || '99:99';
  }
  return item.all_day ? '!全天' : item.start_hhmm;
}

function resolveTomorrowFirst(state) {
  const tomorrow = addDaysIso(state.todayIso, 1);
  const events = (state.monthEvents || []).filter(
    (ev) => ev.instance_date === tomorrow
  );
  const todos = (state.todos || []).filter(
    (t) => isTodoActive(t) && todoAppliesOnDate(t, tomorrow) && t.time_hhmm
  );
  return [...events, ...todos].sort(
    (a, b) => tomorrowSortKey(a).localeCompare(tomorrowSortKey(b))
  )[0] || null;
}

function formatTomorrowFirstPrefix(first) {
  if (first.todo_id) {
    return `${first.time_hhmm} `;
  }
  return first.all_day ? '全天 · ' : `${first.start_hhmm} `;
}

function buildTomorrowFirstHint(first) {
  if (!first) {
    return '';
  }
  const time = formatTomorrowFirstPrefix(first);
  const title = first.todo_id ? first.text : first.title;
  return `<br><span class="row-meta">明早首场 ${time}${escapeHtml(title)}</span>`;
}

function buildDayDoneBannerHtml(state, count) {
  const hint = buildTomorrowFirstHint(resolveTomorrowFirst(state));
  return `<div class="empty unboxed day-done">` +
    `今日日程已全部结束 · 共 ${count} 项${hint}</div>`;
}

export function resolveHeroSlot(todayList, now) {
  const timed = todayList.filter((ev) => !ev.all_day);
  const allDay = todayList.filter((ev) => ev.all_day);
  const allEnded = todayList.length > 0 &&
    timed.every((ev) => isEventEnded(ev, now)) && allDay.length === 0;
  const next = timed.find((ev) => !isEventEnded(ev, now)) || allDay[0] || null;
  const others = next ? todayList.filter((ev) => ev !== next) : todayList;
  return { next, allEnded, others };
}

export function buildHeroSlotHtml(state, slot, now, ctx) {
  if (slot.next) {
    return buildAgendaHeroHtml(slot.next, now, ctx);
  }
  if (slot.allEnded) {
    const todoCount = (state.todos || []).filter(
      (t) => isTodoActive(t) && todoAppliesOnDate(t, state.todayIso)
    ).length;
    return buildDayDoneBannerHtml(state, state.todayEvents.length + todoCount);
  }
  return `<div class="empty unboxed">今天（${formatChineseDate(state.todayIso)}）暂无日程<br>` +
    '<button class="cmd-quiet outlined with-icon" type="button" ' +
    `data-open-event>${PLUS_ICON} 新建今日日程</button></div>`;
}
