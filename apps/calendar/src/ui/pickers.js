import { pad2 } from '../domain/date-time.js';
import { tickWheelHaptic } from '../native/native-intents.js';
import {
  handleDateCellClick,
  handleDatePanelKeyDown
} from './date-panel-controller.js';
import {
  buildDateFieldHtml,
  buildDatePanelHtml,
  buildTimeFieldHtml,
  buildTimePanelHtml,
  closeAllPickers,
  computeWheelTargetScrollTop,
  findClosestWheelIndex,
  formatDateButtonLabel,
  parseHhmmParts,
  syncPickerDisplay,
  syncTimeWheelVisuals
} from './picker-views.js';

export {
  buildDateFieldHtml,
  buildTimeFieldHtml,
  closeAllPickers,
  formatDateButtonLabel,
  handleDatePanelKeyDown,
  syncPickerDisplay
};

export const DEFAULT_TIME = '09:00';

const wheelMeta = new WeakMap();

function getWheelMeta(col) {
  let meta = wheelMeta.get(col);
  if (!meta) {
    meta = { timer: null, smoothUntil: 0 };
    wheelMeta.set(col, meta);
  }
  return meta;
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
    const meta = getWheelMeta(col);
    if (smooth && typeof col.scrollTo === 'function') {
      meta.smoothUntil = Date.now() + 280;
      col.scrollTo({ top, behavior: 'smooth' });
    } else {
      meta.smoothUntil = 0;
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

function settleWheelColumn(col, ctx) {
  const meta = getWheelMeta(col);
  if (!col.isConnected || Date.now() < meta.smoothUntil) {
    return;
  }
  const items = col.querySelectorAll('.picker-wheel-item');
  if (items.length === 0) {
    return;
  }
  const picked = items[findClosestWheelIndex(items, col.scrollTop, col)];
  const cur = parseHhmmParts(ctx.getValue());
  const prev = `${pad2(cur.hour)}:${pad2(cur.min)}`;
  const next = col.dataset.wheel === 'hour'
    ? `${picked.dataset.pickHour}:${pad2(cur.min)}`
    : `${pad2(cur.hour)}:${picked.dataset.pickMin}`;
  if (next !== prev) {
    tickWheelHaptic(globalThis?.Capacitor?.Plugins?.PocketAlarm);
    commitWheelValue(ctx.root, ctx.targetId, next, {
      onChange: ctx.onChange,
      smooth: false
    });
  }
  markSettledItem(col, picked);
}

function markSettledItem(col, picked) {
  for (const el of col.querySelectorAll('.picker-wheel-item.is-settled')) {
    if (el !== picked) {
      el.classList.remove('is-settled');
    }
  }
  picked.classList?.add('is-settled');
}

function bindWheelColumnScroll(col, ctx) {
  const meta = getWheelMeta(col);
  col.addEventListener('scroll', () => {
    clearTimeout(meta.timer);
    meta.timer = setTimeout(() => settleWheelColumn(col, ctx), 90);
  }, { passive: true });
  col.addEventListener('scrollend', () => {
    clearTimeout(meta.timer);
    settleWheelColumn(col, ctx);
  }, { passive: true });
}

export function disposeTimeWheels(root) {
  for (const col of root?.querySelectorAll?.('.picker-wheel-col') || []) {
    const meta = wheelMeta.get(col);
    if (meta) {
      clearTimeout(meta.timer);
      wheelMeta.delete(col);
    }
  }
}

function stepMinuteWheelValue(curMin, step) {
  if (Math.abs(step) > 1) {
    return Math.max(0, Math.min(59, curMin + Math.sign(step) * 15));
  }
  if (curMin % 5 === 0) {
    return Math.max(0, Math.min(59, curMin + Math.sign(step) * 5));
  }
  const snapped = step > 0
    ? Math.ceil(curMin / 5) * 5
    : Math.floor(curMin / 5) * 5;
  return Math.max(0, Math.min(59, snapped));
}

function stepWheelValue(cur, isHour, step) {
  if (!isHour) {
    return `${pad2(cur.hour)}:${pad2(stepMinuteWheelValue(cur.min, step))}`;
  }
  const unit = Math.abs(step) > 1 ? 180 : 60;
  const raw = cur.hour * 60 + Math.sign(step) * unit;
  const next = Math.max(0, Math.min(23 * 60, raw));
  return `${pad2(Math.floor(next / 60))}:${pad2(cur.min)}`;
}

export function handleTimeWheelKeyDown(root, event, getValue, onChange) {
  const steps = { ArrowUp: -1, ArrowDown: 1, PageUp: -3, PageDown: 3 };
  const step = steps[event.key];
  const col = event.target?.closest?.('[data-wheel]');
  if (!step || !col) {
    return false;
  }
  const isHour = col.dataset.wheel === 'hour';
  const sel = isHour ? '[data-pick-hour]' : '[data-pick-min]';
  const tid = event.target.closest(sel)?.dataset.pickerTarget;
  if (!tid) {
    return false;
  }
  event.preventDefault();
  const next = stepWheelValue(parseHhmmParts(getValue(tid)), isHour, step);
  commitWheelValue(root, tid, next, { onChange, smooth: true });
  return true;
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
    ? buildDatePanelHtml(targetId, curVal, todayIso)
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

export function handlePickerClick(
  root, event, todayIso, { onChange, getTimeValue, getDateValue }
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
  return timeHit || handleDateCellClick(root, target, {
    todayIso, onChange, readVal: getDateValue
  });
}
