import { bindDialogBackdropAndSwipe } from './dialog-gestures.js';
import { formatUiError } from './error-messages.js';
import { syncDocumentMotionFlag } from './flip-motion.js';
import { bindPullToRefresh } from './gesture-actions.js';
import { SWIPE_MIN_PX, SWIPE_RATIO } from './gesture-constants.js';
import { showToast } from './toast.js';

export { formatUiError } from './error-messages.js';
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

function setElementBusy(el, busy) {
  if (!el) {
    return;
  }
  if (busy) {
    el.setAttribute?.(ARIA_BUSY, 'true');
    el.disabled = true;
    return;
  }
  el.removeAttribute?.(ARIA_BUSY);
  el.disabled = false;
}

export function runSafely(ui, promise, okMessage, opts) {
  const onOk = typeof opts === 'function' ? opts : opts?.onOk;
  const triggerEl = typeof opts === 'object' ? opts?.trigger : null;
  if (triggerEl?.getAttribute?.(ARIA_BUSY) === 'true') {
    return Promise.resolve(null);
  }
  setElementBusy(triggerEl, true);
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
      setElementBusy(triggerEl, false);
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

export function setShellInert(doc, inert) {
  for (const sel of ['.topbar', '#content']) {
    const el = doc.querySelector(sel);
    if (el) {
      el.inert = inert;
    }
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

function restoreFocus(target, fallback) {
  const el = target && target.isConnected !== false && target.focus
    ? target
    : fallback;
  el?.focus?.({ preventScroll: true });
}

function closeQuickCardOverlay(ui) {
  const card = ui.quickCard;
  if (!card) {
    return false;
  }
  if (card.timeOpen || card.calendarOpen || card.routeMenuOpen) {
    card.timeOpen = false;
    card.calendarOpen = false;
    card.routeMenuOpen = false;
    ui.syncQuickCard?.();
    return true;
  }
  if (ui.requestCloseQuickCard) {
    ui.requestCloseQuickCard();
    return true;
  }
  ui.quickCard = null;
  const layer = ui.doc.querySelector('#quick-card-layer');
  if (layer) {
    layer.hidden = true;
  }
  setShellInert(ui.doc, false);
  restoreFocus(ui.quickCardReturnFocus, ui.doc.querySelector('#create-button'));
  return true;
}

function closeInlineOverlay(ui) {
  if (ui.inlineEdit?.wheelOpen) {
    ui.inlineEdit.wheelOpen = false;
    ui.render?.();
    return true;
  }
  if (ui.inlineEdit || ui.pendingConfirm) {
    ui.inlineEdit = null;
    ui.pendingConfirm = null;
    ui.render?.();
    return true;
  }
  if (!ui.expandedItemKey) {
    return false;
  }
  ui.expandedItemKey = '';
  ui.render?.();
  return true;
}

function closeComposerPickers(ui) {
  const content = ui.doc.querySelector('#content');
  if (!content?.querySelector?.('[data-picker-slot]:not([hidden])')) {
    return false;
  }
  for (const slot of content.querySelectorAll('[data-picker-slot]')) {
    slot.hidden = true;
  }
  return true;
}

function closeMenuOverlay(ui) {
  if (!ui.menuOpen) {
    return false;
  }
  ui.menuOpen = false;
  const menu = ui.doc.querySelector('#more-menu');
  if (menu) {
    menu.hidden = true;
  }
  const btn = ui.doc.querySelector('#more-button');
  btn?.setAttribute('aria-expanded', 'false');
  btn?.focus?.({ preventScroll: true });
  return true;
}

export function requestActionConfirm(ui, spec) {
  ui.pendingActionConfirm = spec;
  const dlg = ui.doc.querySelector('#confirm-dialog');
  if (!dlg) {
    return;
  }
  ui.doc.querySelector('#confirm-dialog-title').textContent = spec.title;
  ui.doc.querySelector('#confirm-dialog-text').textContent = spec.text;
  if (typeof dlg.showModal === 'function') {
    dlg.showModal();
  } else {
    dlg.setAttribute('open', '');
  }
}

export function resolveActionConfirm(ui, accept) {
  const pending = ui.pendingActionConfirm;
  ui.pendingActionConfirm = null;
  const dlg = ui.doc.querySelector('#confirm-dialog');
  if (dlg?.open || dlg?.hasAttribute?.('open')) {
    dlg.close?.();
    dlg.removeAttribute?.('open');
  }
  if (!accept || !pending) {
    return false;
  }
  pending.run();
  return true;
}

function closeConfirmOverlay(ui) {
  const dlg = ui.doc.querySelector('#confirm-dialog');
  if (!ui.pendingActionConfirm && !dlg?.open) {
    return false;
  }
  resolveActionConfirm(ui, false);
  return true;
}

export function closeTopOverlays(ui) {
  return closeConfirmOverlay(ui) ||
    closeQuickCardOverlay(ui) ||
    closeInlineOverlay(ui) ||
    closeComposerPickers(ui) ||
    closeMenuOverlay(ui);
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

export function handleBrowserPopState(ui, evState) {
  const page = ui.store.getState().page || 'agenda';
  if (closeTopOverlays(ui)) {
    const win = ui.doc.defaultView;
    win?.history?.pushState?.({ page }, '', `?page=${page}`);
    return true;
  }
  ui.store.setViewState({ page: evState?.page || 'agenda' });
  return false;
}

function requestFormDialogClose(dialog) {
  const win = dialog.ownerDocument?.defaultView || globalThis;
  const eventClass = win.Event;
  if (typeof dialog.dispatchEvent === 'function' &&
      typeof eventClass === 'function') {
    const ev = new eventClass('cancel', { cancelable: true });
    dialog.dispatchEvent(ev);
    if (ev.defaultPrevented) {
      return;
    }
  }
  dialog.close?.();
  dialog.removeAttribute?.('open');
}

export function handleAppBack(ui, onNavigate) {
  if (closeConfirmOverlay(ui)) {
    return true;
  }
  const dialog = ui.doc.querySelector('#form-dialog');
  const isOpen = Boolean(dialog?.open || dialog?.hasAttribute?.('open'));
  if (isOpen) {
    requestFormDialogClose(dialog);
    return true;
  }
  if (closeTopOverlays(ui)) {
    return true;
  }
  const st = ui.store.getState();
  const subPages = ['settings', 'search', 'components'];
  if (subPages.includes(st.page)) {
    onNavigate(st.lastMainPage || 'agenda');
    return true;
  }
  if (st.page !== 'agenda') {
    onNavigate('agenda');
    return true;
  }
  return false;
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
    const ok = touch && ev.target.closest?.('.cal-surface') &&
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
      ctrl.ui.render();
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
