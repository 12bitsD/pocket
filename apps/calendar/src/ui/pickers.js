import { pad2 } from '../domain/date-time.js';
import {
  buildDateFieldHtml,
  buildDatePanelHtml,
  buildTimeFieldHtml,
  buildTimePanelHtml,
  computeWheelTargetScrollTop,
  findClosestWheelIndex,
  formatDateButtonLabel,
  parseHhmmParts,
  syncTimeWheelVisuals
} from './picker-views.js';

export { buildDateFieldHtml, buildTimeFieldHtml, formatDateButtonLabel };

export const DEFAULT_TIME = '09:00';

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

function findWheelSlot(root, targetId) {
  return root?.querySelector(
    `[data-wheel-slot="${targetId}"], [data-picker-slot="${targetId}"]`
  ) || root;
}

function scrollWheelToValue(root, targetId, nextVal, smooth) {
  const slot = findWheelSlot(root, targetId);
  const [hh, mm] = nextVal.split(':');
  for (const [wheel, val] of [['hour', hh], ['min', mm]]) {
    const col = slot?.querySelector(`[data-wheel="${wheel}"]`);
    if (!col || !col.clientHeight) {
      continue;
    }
    const attr = wheel === 'hour' ? 'pickHour' : 'pickMin';
    const item = [...col.querySelectorAll('.picker-wheel-item')]
      .find((el) => el.dataset[attr] === val);
    if (!item) {
      continue;
    }
    const top = computeWheelTargetScrollTop(item, col);
    if (smooth && typeof col.scrollTo === 'function') {
      col._smoothUntil = Date.now() + 280;
      col.scrollTo({ top, behavior: 'smooth' });
    } else {
      col.scrollTop = top;
    }
  }
}

function commitWheelValue(root, targetId, nextVal, { onChange, smooth }) {
  syncPickerDisplay(root, targetId, nextVal, 'time');
  syncTimeWheelVisuals(root, targetId, nextVal);
  scrollWheelToValue(root, targetId, nextVal, smooth);
  onChange?.(targetId, nextVal, 'time');
}

function bindWheelColumnScroll(col, ctx) {
  let timer = null;
  col.addEventListener('scroll', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!col.isConnected || Date.now() < (col._smoothUntil || 0)) {
        return;
      }
      const items = col.querySelectorAll('.picker-wheel-item');
      if (items.length === 0) {
        return;
      }
      const idx = findClosestWheelIndex(items, col.scrollTop, col);
      const picked = items[idx];
      const cur = parseHhmmParts(ctx.getValue());
      const prev = `${pad2(cur.hour)}:${pad2(cur.min)}`;
      const next = col.dataset.wheel === 'hour'
        ? `${picked.dataset.pickHour}:${pad2(cur.min)}`
        : `${pad2(cur.hour)}:${picked.dataset.pickMin}`;
      if (next !== prev) {
        commitWheelValue(ctx.root, ctx.targetId, next, {
          onChange: ctx.onChange,
          smooth: false
        });
      }
    }, 90);
  }, { passive: true });
}

export function bindTimeWheel(root, targetId, { getValue, onChange }) {
  if (!root?.querySelectorAll) {
    return;
  }
  const ctx = { root, targetId, getValue, onChange };
  let needsInitialScroll = false;
  for (const col of root.querySelectorAll('.picker-wheel-col')) {
    if (col.dataset.wheelBound === 'true') {
      continue;
    }
    needsInitialScroll = true;
    col.dataset.wheelBound = 'true';
    if (typeof col.addEventListener === 'function') {
      bindWheelColumnScroll(col, ctx);
    }
  }
  if (needsInitialScroll) {
    scrollWheelToValue(root, targetId, getValue(), false);
  }
}

export function stepTimeMinutes(rawVal, delta) {
  const cur = parseHhmmParts(rawVal);
  const nextTotal = (cur.hour * 60 + cur.min + delta + 1440) % 1440;
  return `${pad2(Math.floor(nextTotal / 60))}:${pad2(nextTotal % 60)}`;
}

function resolveTimeClick(target, currentVal) {
  const presetBtn = target.closest('[data-pick-preset]');
  if (presetBtn) {
    const { pickerTarget: tid, pickPreset: next } = presetBtn.dataset;
    return { tid, next };
  }
  const { hour, min } = parseHhmmParts(currentVal);
  const hourBtn = target.closest('[data-pick-hour]');
  if (hourBtn) {
    return {
      tid: hourBtn.dataset.pickerTarget,
      next: `${hourBtn.dataset.pickHour}:${pad2(min)}`
    };
  }
  const minBtn = target.closest('[data-pick-min]');
  if (minBtn) {
    return {
      tid: minBtn.dataset.pickerTarget,
      next: `${pad2(hour)}:${minBtn.dataset.pickMin}`
    };
  }
  const stepBtn = target.closest('[data-pick-min-step]');
  if (!stepBtn) {
    return null;
  }
  return {
    tid: stepBtn.dataset.pickerTarget,
    next: stepTimeMinutes(currentVal, Number(stepBtn.dataset.pickMinStep))
  };
}

export function handleTimeWheelClick(root, event, getValue, onChange) {
  const target = event?.target;
  if (!root || !target?.closest) {
    return false;
  }
  const probe = target.closest('[data-pick-preset]') ||
    target.closest('[data-pick-hour]') ||
    target.closest('[data-pick-min]') ||
    target.closest('[data-pick-min-step]');
  if (!probe) {
    return false;
  }
  const tid = probe.dataset.pickerTarget;
  const hit = resolveTimeClick(target, getValue(tid));
  if (!hit) {
    return false;
  }
  commitWheelValue(root, hit.tid, hit.next, { onChange, smooth: true });
  return true;
}

function togglePickerSlot(root, openBtn, todayIso, onChange) {
  const kind = openBtn.dataset.pickerOpen;
  const targetId = openBtn.dataset.pickerTarget;
  const slot = root.querySelector(`[data-picker-slot="${targetId}"]`);
  if (!slot) {
    return;
  }
  const wasOpen = !slot.hidden;
  closeAllPickers(root);
  if (wasOpen) {
    return;
  }
  const curVal = root.querySelector(`#${targetId}`)?.value || '';
  slot.innerHTML = kind === 'date'
    ? buildDatePanelHtml(targetId, curVal, todayIso, null)
    : buildTimePanelHtml(targetId, curVal || DEFAULT_TIME);
  slot.hidden = false;
  openBtn.setAttribute('aria-expanded', 'true');
  if (kind === 'time') {
    bindTimeWheel(root, targetId, {
      getValue: () => root.querySelector(`#${targetId}`)?.value || DEFAULT_TIME,
      onChange
    });
  }
}

function handleDateCellClick(root, target, todayIso, onChange) {
  const todayBtn = target.closest('[data-pick-cal-today]');
  if (todayBtn) {
    const tid = todayBtn.dataset.pickerTarget;
    syncPickerDisplay(root, tid, todayIso, 'date');
    closeAllPickers(root);
    onChange?.(tid, todayIso, 'date');
    return true;
  }
  const stepBtn = target.closest('[data-pick-cal-step]');
  if (stepBtn) {
    const tid = stepBtn.dataset.pickerTarget;
    const panel = stepBtn.closest('.picker-panel');
    const slot = root.querySelector(`[data-picker-slot="${tid}"]`);
    if (panel && slot) {
      const dt = new Date(
        Number(panel.dataset.calYear),
        Number(panel.dataset.calMonth) + Number(stepBtn.dataset.pickCalStep),
        1
      );
      const curVal = root.querySelector(`#${tid}`)?.value || todayIso;
      slot.innerHTML = buildDatePanelHtml(tid, curVal, todayIso, {
        year: dt.getFullYear(), month: dt.getMonth()
      });
    }
    return true;
  }
  const dayBtn = target.closest('[data-pick-cal-day]');
  if (!dayBtn) {
    return false;
  }
  const tid = dayBtn.dataset.pickerTarget;
  const iso = dayBtn.dataset.pickCalDay;
  syncPickerDisplay(root, tid, iso, 'date');
  closeAllPickers(root);
  onChange?.(tid, iso, 'date');
  return true;
}

export function handlePickerClick(
  root, event, todayIso, { onChange, getTimeValue }
) {
  const target = event?.target;
  if (!root || !target?.closest) {
    return false;
  }
  const openBtn = target.closest('[data-picker-open]');
  if (openBtn) {
    togglePickerSlot(root, openBtn, todayIso, onChange);
    return true;
  }
  if (target.closest('[data-picker-done]')) {
    closeAllPickers(root);
    return true;
  }
  const readTime = getTimeValue ||
    ((tid) => root.querySelector(`#${tid}`)?.value || DEFAULT_TIME);
  const timeHit = handleTimeWheelClick(root, event, readTime, onChange);
  return timeHit || handleDateCellClick(root, target, todayIso, onChange);
}
