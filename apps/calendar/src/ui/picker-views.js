import {
  buildMonthCells,
  DOW_LABELS,
  escapeHtml,
  pad2
} from '../domain/date-time.js';
import { CHEVRON_LEFT_SVG, CHEVRON_RIGHT_SVG } from './underlay.js';

const HOURS = Object.freeze(Array.from({ length: 24 }, (_, idx) => pad2(idx)));
const MINUTE_STEPS = Object.freeze(
  Array.from({ length: 12 }, (_, idx) => pad2(idx * 5))
);
const TIME_PRESETS = Object.freeze(['07:30', '09:00', '14:00', '21:00']);
const WEEK_HEADERS = Object.freeze(['一', '二', '三', '四', '五', '六', '日']);
const ARIA_SELECTED = 'aria-selected';

export function computeWheelTargetScrollTop(item, col) {
  if (!item || !col?.clientHeight) {
    return 0;
  }
  return item.offsetTop - (col.clientHeight - item.offsetHeight) / 2;
}

export function findClosestWheelIndex(items, scrollTop, col) {
  if (!items.length || !col?.clientHeight) {
    return 0;
  }
  const center = scrollTop + col.clientHeight / 2;
  let bestIdx = 0;
  let bestDist = Infinity;
  items.forEach((el, idx) => {
    const dist = Math.abs(el.offsetTop + el.offsetHeight / 2 - center);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = idx;
    }
  });
  return bestIdx;
}

export function parseHhmmParts(raw) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(raw || '').trim());
  const hour = match ? Math.min(23, Math.max(0, Number(match[1]))) : 9;
  const min = match ? Math.min(59, Math.max(0, Number(match[2]))) : 0;
  return { hour, min };
}

export function parseIsoParts(raw, fallbackIso) {
  const src = /^\d{4}-\d{2}-\d{2}$/.test(String(raw || ''))
    ? String(raw)
    : String(fallbackIso || '2026-01-01');
  const [year, month, day] = src.split('-').map(Number);
  return { year, month: month - 1, day };
}

export function formatDateButtonLabel(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ''))) {
    return String(iso || '');
  }
  const [y, m, d] = iso.split('-').map(Number);
  const dow = new Date(y, m - 1, d).getDay();
  return `${y}年${m}月${d}日 · ${DOW_LABELS[dow] || ''}`;
}

export function buildTimeFieldHtml(spec) {
  const id = escapeHtml(spec.id);
  const name = escapeHtml(spec.name || spec.id);
  const val = escapeHtml(spec.value || '09:00');
  const aria = escapeHtml(spec.ariaLabel || '选择时间');
  const dis = spec.disabled ? 'disabled' : '';
  const extraCls = spec.compact ? 'compact' : 'large';
  const slotHtml = spec.externalSlot
    ? ''
    : `<div class="picker-slot" data-picker-slot="${id}" hidden></div>`;
  return `<div class="picker-anchor" data-picker-wrap="${id}">
    <input type="hidden" id="${id}" name="${name}" value="${val}">
    <button class="picker-trigger time-trigger ${extraCls}" type="button" ${dis}
      aria-label="${aria}" aria-expanded="false"
      data-picker-open="time" data-picker-target="${id}">
      <span data-picker-label="${id}">${val}</span>
    </button>
    ${slotHtml}
  </div>`;
}

export function syncPickerDisplay(root, targetId, nextVal, kind) {
  const input = root?.querySelector(`#${targetId}`);
  if (input) {
    input.value = nextVal;
  }
  const labelEl = root?.querySelector(`[data-picker-label="${targetId}"]`);
  if (labelEl) {
    labelEl.textContent = kind === 'date'
      ? formatDateButtonLabel(nextVal)
      : nextVal;
  }
}

export function closeAllPickers(root) {
  if (!root?.querySelectorAll) {
    return;
  }
  for (const slot of root.querySelectorAll('[data-picker-slot]')) {
    slot.hidden = true;
    slot.innerHTML = '';
  }
  for (const btn of root.querySelectorAll('[data-picker-open]')) {
    btn.setAttribute('aria-expanded', 'false');
  }
}

export function buildDateFieldHtml(spec) {
  const id = escapeHtml(spec.id);
  const name = escapeHtml(spec.name || spec.id);
  const val = escapeHtml(spec.value || '');
  const aria = escapeHtml(spec.ariaLabel || '选择日期');
  const dis = spec.disabled ? 'disabled' : '';
  const label = escapeHtml(formatDateButtonLabel(spec.value));
  return `<div class="picker-anchor" data-picker-wrap="${id}">
    <input type="hidden" id="${id}" name="${name}" value="${val}">
    <button class="picker-trigger date-trigger" type="button" ${dis}
      aria-label="${aria}" aria-expanded="false"
      data-picker-open="date" data-picker-target="${id}">
      <span data-picker-label="${id}">${label}</span>
    </button>
    <div class="picker-slot" data-picker-slot="${id}" hidden></div>
  </div>`;
}

function buildWheelColumnHtml(items, attr, tid, activeVal) {
  return items.map((val) => {
    const on = val === activeVal;
    return `<button class="picker-wheel-item" type="button" ${attr}="${val}" ` +
      `data-picker-target="${tid}" role="option" ` +
      `tabindex="${on ? '0' : '-1'}" ${ARIA_SELECTED}="${on}">${val}</button>`;
  }).join('');
}



function syncTimeReadout(root, targetId, nextVal, hh) {
  const readout = root?.querySelector(`[data-time-readout="${targetId}"]`);
  if (readout) {
    readout.textContent = nextVal;
  }
  const period = root?.querySelector(`[data-time-period="${targetId}"]`);
  if (period) {
    period.textContent = Number(hh) < 12 ? '上午' : '下午';
  }
}

function markWheelOptions(root, targetId, spec) {
  for (const btn of root?.querySelectorAll(`[${spec.attr}]`) || []) {
    if (btn.dataset.pickerTarget !== targetId) {
      continue;
    }
    const on = String(btn.getAttribute(spec.attr) === spec.value);
    btn.setAttribute(spec.aria, on);
    if (spec.aria === ARIA_SELECTED && btn.hasAttribute('tabindex')) {
      btn.setAttribute('tabindex', on ? '0' : '-1');
    }
  }
}

function ensureMinuteOption(col, mm) {
  if (!col || col.querySelector(`[data-pick-min="${mm}"]`)) {
    return;
  }
  const items = [...col.querySelectorAll('[data-pick-min]')];
  const btn = items[0]?.cloneNode(true);
  if (!btn) {
    return;
  }
  btn.dataset.pickMin = mm;
  btn.textContent = mm;
  const next = items.find((el) => el.dataset.pickMin > mm);
  col.insertBefore(btn, next || null);
}

export function syncTimeWheelVisuals(root, targetId, nextVal) {
  const [hh, mm] = nextVal.split(':');
  syncTimeReadout(root, targetId, nextVal, hh);
  const minCol = root?.querySelector(
    `[data-wheel-slot="${targetId}"] [data-wheel="min"], ` +
    `[data-picker-slot="${targetId}"] [data-wheel="min"]`
  );
  ensureMinuteOption(minCol, mm);
  const specs = [
    { attr: 'data-pick-preset', value: nextVal, aria: 'aria-pressed' },
    { attr: 'data-pick-hour', value: hh, aria: ARIA_SELECTED },
    { attr: 'data-pick-min', value: mm, aria: ARIA_SELECTED }
  ];
  for (const spec of specs) {
    markWheelOptions(root, targetId, spec);
  }
}

function buildStepChipsHtml(stepAttr) {
  if (!stepAttr) {
    return '';
  }
  return `<span class="picker-step-group"><button class="picker-preset-btn" ` +
    `type="button" ${stepAttr}="-15">−15m</button>` +
    `<button class="picker-preset-btn" type="button" ` +
    `${stepAttr}="15">+15m</button></span>`;
}

function buildTimeWheelChipsHtml(tid, currentVal, opts) {
  const steps = buildStepChipsHtml(opts.stepAttr);
  const presets = (opts.presets || TIME_PRESETS).map((val) => (
    `<button class="picker-preset-btn" type="button" ` +
    `data-pick-preset="${val}" data-picker-target="${tid}" ` +
    `aria-pressed="${val === currentVal}">${val}</button>`
  )).join('');
  const extra = opts.extraChipsHtml || '';
  return `<div class="picker-presets">${steps}${presets}${extra}</div>`;
}

export function buildTimeWheelHtml(targetId, currentVal, opts = {}) {
  const { hour, min } = parseHhmmParts(currentVal);
  const mm = pad2(min);
  const tid = escapeHtml(targetId);
  const mList = MINUTE_STEPS.includes(mm)
    ? MINUTE_STEPS
    : [...MINUTE_STEPS, mm].sort();
  const hBtns = buildWheelColumnHtml(HOURS, 'data-pick-hour', tid, pad2(hour));
  const mBtns = buildWheelColumnHtml(mList, 'data-pick-min', tid, mm);
  const chips = buildTimeWheelChipsHtml(tid, `${pad2(hour)}:${mm}`, opts);
  return `<div class="picker-wheel-shell">
    <div class="picker-wheel-band" aria-hidden="true"><span>:</span></div>
    <div class="picker-wheel-col" data-wheel="hour" role="listbox" aria-label="小时">${hBtns}</div>
    <div class="picker-wheel-col" data-wheel="min" role="listbox" aria-label="分钟">${mBtns}</div>
  </div>
  ${buildWheelFootHtml(opts)}
  ${chips}`;
}

function buildWheelFootHtml(opts) {
  if (!opts.fineStepHtml && !opts.doneAttr) {
    return '';
  }
  const done = opts.doneAttr
    ? `<button class="cmd-primary mini" type="button" ${opts.doneAttr}>完成</button>`
    : '';
  return `<div class="wheel-foot">${opts.fineStepHtml || ''}${done}</div>`;
}

export function buildFineStepPairHtml(tid, attr) {
  return `<button class="step-chip" type="button" title="减 1 分钟" ` +
    `${attr}="-1" data-picker-target="${tid}">−1m</button>` +
    `<button class="step-chip" type="button" title="加 1 分钟" ` +
    `${attr}="1" data-picker-target="${tid}">+1m</button>`;
}

export function buildTimePanelHtml(targetId, currentVal) {
  const { hour } = parseHhmmParts(currentVal);
  const tid = escapeHtml(targetId);
  const period = hour < 12 ? '上午' : '下午';
  return `<div class="picker-panel time-panel">
    <div class="picker-head">
      <div class="picker-readout-group">
        <span class="picker-readout" data-time-readout="${tid}">${currentVal}</span>
        <span class="picker-period" data-time-period="${tid}">${period}</span>
      </div>
      <div class="inline-actions">
        <button class="cmd-primary mini" type="button"
          data-picker-done="${tid}">完成</button>
      </div>
    </div>
    ${buildTimeWheelHtml(targetId, currentVal, {
      fineStepHtml: buildFineStepPairHtml(tid, 'data-pick-min-step'),
      doneAttr: `data-picker-done="${tid}"`
    })}
  </div>`;
}

export function buildMiniCalCellHtml(cell, ctx) {
  const cls = ['cal-cell', 'mini-cal-cell'];
  if (cell.outside) {
    cls.push('outside');
  }
  if (cell.iso === ctx.todayIso) {
    cls.push('today');
  }
  const sel = cell.iso === ctx.selectedIso;
  const cur = cell.iso === ctx.todayIso ? 'date' : 'false';
  const past = Boolean(ctx.minDate) && cell.iso < ctx.minDate;
  const dis = past ? 'disabled aria-disabled="true"' : '';
  const focusable = sel || (!ctx.selectedIso && cell.iso === ctx.todayIso);
  const tab = focusable ? '0' : '-1';
  return `<button class="${cls.join(' ')}" type="button" tabindex="${tab}" ` +
    `data-pick-cal-day="${cell.iso}" ${dis} data-picker-target="${ctx.tid}" ` +
    `aria-current="${cur}" ` +
    `aria-selected="${sel}"><span class="cal-num">${cell.day}</span></button>`;
}

export function buildDatePanelHtml(targetId, selectedIso, todayIso, opts = {}) {
  const base = opts.viewYm || parseIsoParts(selectedIso, todayIso);
  const cells = buildMonthCells(base.year, base.month);
  const dowHint = selectedIso
    ? ` · ${formatDateButtonLabel(selectedIso).split(' · ')[1] || ''}`
    : '';
  const ymLabel = `${base.year}年${base.month + 1}月${dowHint}`;
  const tid = escapeHtml(targetId);
  const minDate = opts.minDate || '';
  const weekHtml = WEEK_HEADERS.map((w) => `<span>${w}</span>`).join('');
  const cellCtx = { selectedIso, todayIso, minDate, tid };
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
