import {
  buildMonthCells,
  DOW_LABELS,
  escapeHtml,
  isoWeekday
} from '../domain/date-time.js';
import { CHEVRON_LEFT_SVG, CHEVRON_RIGHT_SVG } from './underlay.js';

const WEEK_HEADERS = Object.freeze(['一', '二', '三', '四', '五', '六', '日']);

function resolveMiniCalClasses(cell, ctx) {
  const cls = ['cal-cell', 'mini-cal-cell'];
  if (cell.outside) {
    cls.push('outside');
  }
  if (cell.iso === ctx.todayIso) {
    cls.push('today');
  }
  return cls.join(' ');
}

function buildMiniCalDotsHtml(cell, ctx) {
  if (cell.outside || !ctx.dotDates?.has(cell.iso)) {
    return '';
  }
  const dotCls = ctx.strongDates?.has(cell.iso) ? 'strong' : 'normal';
  return `<span class="cal-dots" aria-hidden="true"><i class="${dotCls}"></i></span>`;
}

export function buildMiniCalCellHtml(cell, ctx) {
  const cls = resolveMiniCalClasses(cell, ctx);
  const sel = cell.iso === ctx.selectedIso;
  const cur = cell.iso === ctx.todayIso ? 'date' : 'false';
  const past = Boolean(ctx.minDate) && cell.iso < ctx.minDate;
  const dis = past ? 'disabled aria-disabled="true"' : '';
  const focusable = sel || (!ctx.selectedIso && cell.iso === ctx.todayIso);
  const tab = focusable ? '0' : '-1';
  const dots = buildMiniCalDotsHtml(cell, ctx);
  return `<button class="${cls}" type="button" tabindex="${tab}" ` +
    `data-pick-cal-day="${cell.iso}" ${dis} data-picker-target="${ctx.tid}" ` +
    `aria-current="${cur}" ` +
    `aria-selected="${sel}"><span class="cal-num">${cell.day}</span>` +
    `${dots}</button>`;
}

function resolveViewYm(selectedIso, todayIso, viewYm) {
  if (viewYm) {
    return viewYm;
  }
  const [year, month] = String(selectedIso || todayIso).split('-').map(Number);
  return { year, month: month - 1 };
}

export function buildDatePanelHtml(targetId, selectedIso, todayIso, opts = {}) {
  const base = resolveViewYm(selectedIso, todayIso, opts.viewYm);
  const cells = buildMonthCells(base.year, base.month);
  const dowHint = selectedIso
    ? ` · ${DOW_LABELS[isoWeekday(selectedIso)] || ''}`
    : '';
  const ymLabel = `${base.year}年${base.month + 1}月${dowHint}`;
  const tid = escapeHtml(targetId);
  const minDate = opts.minDate || '';
  const weekHtml = WEEK_HEADERS.map((w) => `<span>${w}</span>`).join('');
  const cellCtx = {
    selectedIso,
    todayIso,
    minDate,
    tid,
    dotDates: opts.dotDates,
    strongDates: opts.strongDates
  };
  const gridHtml = cells.map((cell) => buildMiniCalCellHtml(cell, cellCtx))
    .join('');
  return `<div class="picker-panel cal-panel" data-cal-year="${base.year}"
      data-cal-month="${base.month}">
    <div class="picker-head cal-picker-head">
      <span class="picker-cal-title">${ymLabel}</span>
      <div class="inline-actions">
        <button class="ghost-chip" type="button" aria-label="上一年"
          data-pick-cal-step="-12" data-picker-target="${tid}">−1年</button>
        <button class="nav-arrow-btn" type="button" aria-label="上个月"
          data-pick-cal-step="-1"
          data-picker-target="${tid}">${CHEVRON_LEFT_SVG}</button>
        <button class="nav-arrow-btn" type="button" aria-label="下个月"
          data-pick-cal-step="1"
          data-picker-target="${tid}">${CHEVRON_RIGHT_SVG}</button>
        <button class="ghost-chip" type="button" aria-label="下一年"
          data-pick-cal-step="12" data-picker-target="${tid}">+1年</button>
      </div>
    </div>
    <div class="cal-weekdays">${weekHtml}</div>
    <div class="cal-grid">${gridHtml}</div>
    <div class="cal-quick-bar">
      <button class="ghost-chip" type="button" data-pick-cal-offset="0"
        data-picker-target="${tid}">今天</button>
      <button class="ghost-chip" type="button" data-pick-cal-offset="1"
        data-picker-target="${tid}">明天</button>
      <button class="ghost-chip" type="button" data-pick-cal-offset="7"
        data-picker-target="${tid}">下周今天</button>
    </div>
  </div>`;
}
