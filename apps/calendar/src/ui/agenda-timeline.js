import { localDateTimeMs, pad2, toMinutes } from '../domain/date-time.js';
import { todoTimeSortKey } from '../domain/todo-model.js';

export function dayItemSortKey(item) {
  return item.todo_id ? todoTimeSortKey(item) : item.start_hhmm;
}

export function itemEndMins(item) {
  if (item.todo_id) {
    return item.time_hhmm ? toMinutes(item.time_hhmm) : 0;
  }
  return item.all_day ? 0 : toMinutes(item.end_hhmm);
}

export function itemStartMins(item) {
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

function isGapInPast(cur, renderCtx) {
  const todayIso = renderCtx.ctx?.state?.todayIso;
  if (!todayIso || !renderCtx.nowMs) {
    return false;
  }
  const curIso = cur.instance_date || cur.once_date || renderCtx.iso;
  if (curIso !== todayIso) {
    return curIso < todayIso;
  }
  const hhmm = cur.todo_id ? cur.time_hhmm : cur.start_hhmm;
  return Boolean(hhmm) && localDateTimeMs(curIso, hhmm) <= renderCtx.nowMs;
}

function heroSplitsGap(prev, cur, hero) {
  if (!hero || hero.all_day) {
    return false;
  }
  const heroStart = itemStartMins(hero);
  return heroStart >= itemEndMins(prev) && heroStart < itemStartMins(cur);
}

export function buildGapRowHtml(prev, cur, renderCtx) {
  if (renderCtx.leftLabel || !prev || prev.all_day || cur.all_day) {
    return '';
  }
  if (isGapInPast(cur, renderCtx) ||
      heroSplitsGap(prev, cur, renderCtx.hero)) {
    return '';
  }
  const gap = itemStartMins(cur) - itemEndMins(prev);
  if (gap < 90 || gap > 1200) {
    return '';
  }
  return `<div class="row-gap" aria-hidden="true">空档 ${formatGapLabel(gap)}</div>`;
}

function canRenderNowLine(renderCtx) {
  const todayIso = renderCtx.ctx?.state?.todayIso;
  return !renderCtx.leftLabel && !renderCtx.suppressNow &&
    renderCtx.iso === todayIso;
}

function nowMinutes(nowMs) {
  const now = new Date(nowMs);
  return now.getHours() * 60 + now.getMinutes();
}

function isNowBetween(prev, cur, mins) {
  const afterPrev = !prev || itemEndMins(prev) <= mins;
  return afterPrev && Boolean(cur) && itemStartMins(cur) > mins;
}

export function resolveNowSlotIndex(sorted, renderCtx) {
  if (!canRenderNowLine(renderCtx)) {
    return -1;
  }
  const mins = nowMinutes(renderCtx.nowMs);
  return sorted.findIndex((item, idx) =>
    isNowBetween(sorted[idx - 1] || null, item, mins)
  );
}

export function buildNowLineHtml(prev, cur, renderCtx) {
  if (!canRenderNowLine(renderCtx) ||
      !isNowBetween(prev, cur, nowMinutes(renderCtx.nowMs))) {
    return '';
  }
  const now = new Date(renderCtx.nowMs);
  const hhmm = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
  return `<div class="now-line" aria-label="当前时间 ${hhmm}">` +
    `<span>now ${hhmm}</span></div>`;
}
