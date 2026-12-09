import { syncAgendaMinuteDom } from './agenda-clock.js';
import { bindDialogBackdropAndSwipe } from './dialog-gestures.js';
import { formatUiError } from './error-messages.js';
import { syncDocumentMotionFlag } from './flip-motion.js';
import { bindPullToRefresh } from './gesture-actions.js';
import { SWIPE_MIN_PX, SWIPE_RATIO } from './gesture-constants.js';
import { handleAppBack } from './overlay-stack.js';
import { showToast } from './toast.js';

export { formatUiError } from './error-messages.js';
export {
  closeTopOverlays,
  handleAppBack,
  handleBrowserPopState,
  requestActionConfirm,
  resolveActionConfirm,
  setShellInert
} from './overlay-stack.js';
export { showToast, showUndoToast, notifySyncConflict } from './toast.js';

const ARIA_BUSY = 'aria-busy';

export function toggleSecretInput(container, btn) {
  const id = btn.dataset.toggleSecret;
  const input = container?.querySelector(`#${id}`);
  if (!input) {
    return;
  }
  const reveal = input.type === 'password';
  input.type = reveal ? 'text' : 'password';
  btn.textContent = reveal ? '隐藏' : '显示';
}

const PRIOR_DISABLED = Symbol('priorDisabled');

function setElementBusy(el, busy) {
  if (!el || typeof el.setAttribute !== 'function') {
    return;
  }
  if (busy) {
    if (el.getAttribute?.(ARIA_BUSY) === 'true') {
      return;
    }
    el[PRIOR_DISABLED] = Boolean(el.disabled);
    el.setAttribute(ARIA_BUSY, 'true');
    el.disabled = true;
    return;
  }
  el.removeAttribute?.(ARIA_BUSY);
  if (!el[PRIOR_DISABLED] && el.isConnected !== false) {
    el.disabled = false;
  }
  delete el[PRIOR_DISABLED];
}

function eachTrigger(trigger, fn) {
  if (Array.isArray(trigger)) {
    trigger.forEach(fn);
  } else if (trigger) {
    fn(trigger);
  }
}

function isTriggerBusy(trigger) {
  if (Array.isArray(trigger)) {
    return trigger.some((el) => el?.getAttribute?.(ARIA_BUSY) === 'true');
  }
  return trigger?.getAttribute?.(ARIA_BUSY) === 'true';
}

export function runSafely(ui, promise, okMessage, opts) {
  const onOk = typeof opts === 'function' ? opts : opts?.onOk;
  const triggerEl = typeof opts === 'object' ? opts?.trigger : null;
  if (isTriggerBusy(triggerEl)) {
    return Promise.resolve(null);
  }
  eachTrigger(triggerEl, (el) => setElementBusy(el, true));
  return Promise.resolve(promise)
    .then((res) => {
      onOk?.(res);
      if (okMessage) {
        showToast(ui, okMessage);
      }
      return res;
    })
    .catch((err) => {
      if (err?.name !== 'AbortError') {
        showToast(ui, formatUiError(err), { kind: 'error' });
      }
      return null;
    })
    .finally(() => {
      eachTrigger(triggerEl, (el) => setElementBusy(el, false));
    });
}

export function captureActiveInputFocus(doc, content) {
  const active = doc.activeElement;
  if (!active || !active.id || !content.contains(active)) {
    return null;
  }
  const tag = active.tagName?.toLowerCase();
  if (tag !== 'input' && tag !== 'textarea' && tag !== 'select') {
    return null;
  }
  return {
    id: active.id,
    value: active.value,
    start: active.selectionStart ?? null,
    end: active.selectionEnd ?? null
  };
}

export function restoreActiveInputFocus(doc, snap) {
  if (!snap) {
    return;
  }
  const next = doc.getElementById?.(snap.id) ||
    doc.querySelector(`#${snap.id}`);
  if (!next) {
    return;
  }
  if (snap.id !== 'quick-todo-input' && typeof snap.value === 'string') {
    next.value = snap.value;
  }
  next.focus?.();
  if (snap.start !== null && typeof next.setSelectionRange === 'function') {
    next.setSelectionRange(snap.start, snap.end ?? snap.start);
  }
}

export function isCreateAnchorHit(doc, x, y) {
  const rect = doc.querySelector('#create-button')?.getBoundingClientRect?.();
  if (!rect || rect.width === 0) {
    return false;
  }
  return x >= rect.left - 8 && x <= rect.right + 8 &&
    y >= rect.top - 8 && y <= rect.bottom + 8;
}

export function isFlickSwipe(dx, dy, dtMs) {
  const speed = Math.abs(dx) / Math.max(1, dtMs);
  return Math.abs(dx) >= 28 && speed >= 0.45 &&
    Math.abs(dx) > Math.abs(dy) * SWIPE_RATIO;
}

export function dismissSoftKeyboard(doc) {
  const active = doc?.activeElement;
  const tag = active?.tagName?.toUpperCase?.();
  if (tag === 'INPUT' || tag === 'TEXTAREA') {
    active.blur?.();
  }
}

export function resetContentScrollOnPageChange(doc, fromPage, toPage) {
  const content = doc?.querySelector?.('#content');
  if (content && fromPage !== toPage) {
    content.scrollTop = 0;
  }
}

const EDGE_GUARD_PX = 20;

export function shouldAcceptMonthSwipe(startX, _endX, target, viewportWidth) {
  const width = viewportWidth || 390;
  if (startX < EDGE_GUARD_PX || startX > width - EDGE_GUARD_PX) {
    return false;
  }
  const blockedSel = 'input, select, textarea, [contenteditable], ' +
    '.picker-wheel-col';
  return !target?.closest?.(blockedSel);
}

export function shouldAcceptAgendaSwipe(startX, endX, target, viewportWidth) {
  if (!shouldAcceptMonthSwipe(startX, endX, target, viewportWidth)) {
    return false;
  }
  return !target?.closest?.('.cal-surface, .inline-actions, .switch-thin');
}

function bindAgendaSwipeGesture(ui, content, onDayDelta) {
  let start = null;
  content.addEventListener('touchstart', (ev) => {
    const touch = ev.touches?.[0];
    const width = ui.doc?.defaultView?.innerWidth || content.clientWidth;
    const x = touch?.clientX ?? 0;
    const ok = touch && ui.store.getState().page === 'agenda' &&
      !ui.quickCard && !ev.target.closest?.('.cal-surface') &&
      shouldAcceptAgendaSwipe(x, x, ev.target, width);
    start = ok ? { x: touch.clientX, y: touch.clientY } : null;
  }, { passive: true });
  content.addEventListener('touchend', (ev) => {
    const touch = ev.changedTouches?.[0];
    if (!start || !touch || ui.store.getState().page !== 'agenda') {
      start = null;
      return;
    }
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    start = null;
    const horiz = Math.abs(dx) >= SWIPE_MIN_PX &&
      Math.abs(dx) > Math.abs(dy) * SWIPE_RATIO;
    if (horiz) {
      onDayDelta(dx < 0 ? 1 : -1);
    }
  }, { passive: true });
}

function bindMonthSwipeGesture(ui, content, onMonthDelta) {
  let start = null;
  content.addEventListener('touchstart', (ev) => {
    const touch = ev.touches?.[0];
    const width = ui.doc?.defaultView?.innerWidth || content.clientWidth;
    const x = touch?.clientX ?? 0;
    const onGrid = ev.target.closest?.('.week-strip, .cal-surface') &&
      !ev.target.closest?.('.cal-toolbar, button, .inline-detail');
    const ok = touch && onGrid && !ui.quickCard &&
      ui.store.getState().page === 'month' &&
      shouldAcceptMonthSwipe(x, x, ev.target, width);
    if (!ok) {
      start = null;
      return;
    }
    start = { x: touch.clientX, y: touch.clientY, t: Date.now() };
  }, { passive: true });
  content.addEventListener('touchend', (ev) => {
    const touch = ev.changedTouches?.[0];
    if (!start || !touch || ui.store.getState().page !== 'month') {
      start = null;
      return;
    }
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    const dt = Date.now() - start.t;
    start = null;
    const validHoriz = Math.abs(dx) >= SWIPE_MIN_PX &&
      Math.abs(dx) > Math.abs(dy) * SWIPE_RATIO;
    if (validHoriz || isFlickSwipe(dx, dy, dt)) {
      onMonthDelta(dx < 0 ? 1 : -1);
    }
  }, { passive: true });
}

function scheduleNextMinuteTick(ctrl) {
  clearTimeout(ctrl.timer);
  ctrl.timer = null;
  const hidden = typeof document !== 'undefined' &&
    document.visibilityState === 'hidden';
  if (ctrl.disposed || hidden ||
      ctrl.ui.store.getState().page !== 'agenda') {
    return;
  }
  const delay = (60000 - (Date.now() % 60000)) + 50;
  ctrl.timer = setTimeout(() => {
    ctrl.timer = null;
    if (!ctrl.disposed && ctrl.ui.store.getState().page === 'agenda') {
      if (!syncAgendaMinuteDom(ctrl.ui)) {
        ctrl.ui.render();
      }
      scheduleNextMinuteTick(ctrl);
    }
  }, delay);
}

export function attachMobileUx(ui, hooks) {
  const content = ui.doc.querySelector('#content');
  if (content) {
    bindMonthSwipeGesture(ui, content, hooks.onMonthDelta);
    if (hooks.onAgendaDayDelta) {
      bindAgendaSwipeGesture(ui, content, hooks.onAgendaDayDelta);
    }
    if (hooks.onPullRefresh) {
      bindPullToRefresh(content, ui, hooks.onPullRefresh);
    }
  }
  bindDialogBackdropAndSwipe(ui.doc);
  const ctrl = { ui, timer: null, disposed: false };
  const unsub = ui.store.subscribe(() => scheduleNextMinuteTick(ctrl));
  syncDocumentMotionFlag(ui.doc);
  const onVis = () => {
    syncDocumentMotionFlag(ui.doc);
    if (typeof document !== 'undefined' &&
        document.visibilityState !== 'hidden') {
      if (ui.store.getState().page === 'agenda') {
        ui.render();
      }
      scheduleNextMinuteTick(ctrl);
    } else {
      clearTimeout(ctrl.timer);
      ctrl.timer = null;
    }
  };
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('visibilitychange', onVis);
  }
  if (typeof window !== 'undefined') {
    window.__pocketHandleBack = () => handleAppBack(ui, hooks.onNavigate);
  }
  scheduleNextMinuteTick(ctrl);
  return () => {
    ctrl.disposed = true;
    clearTimeout(ctrl.timer);
    unsub();
    if (typeof document !== 'undefined' && document.removeEventListener) {
      document.removeEventListener('visibilitychange', onVis);
    }
    if (typeof window !== 'undefined' && window.__pocketHandleBack) {
      delete window.__pocketHandleBack;
    }
  };
}
