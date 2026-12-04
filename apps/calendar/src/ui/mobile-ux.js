import { escapeHtml } from '../domain/date-time.js';
import { bindDialogBackdropAndSwipe } from './dialog-gestures.js';
import { formatUiError } from './error-messages.js';
import { SWIPE_MIN_PX, SWIPE_RATIO } from './gesture-constants.js';

const ARIA_BUSY = 'aria-busy';

function syncDialogStatus(doc, message, visible) {
  const dialog = doc.querySelector('#form-dialog');
  const isOpen = Boolean(dialog?.open || dialog?.hasAttribute?.('open'));
  const box = dialog?.querySelector?.('.dialog-status');
  if (!box || (!isOpen && visible)) {
    return;
  }
  box.textContent = visible ? message : '';
  box.hidden = !visible;
}

export function showToast(ui, message) {
  const el = ui.doc.querySelector('#toast');
  if (!el) {
    return;
  }
  ui.undoAction = null;
  el.classList.remove('interactive');
  el.textContent = message;
  el.classList.add('show');
  syncDialogStatus(ui.doc, message, true);
  clearTimeout(ui.toastTimer);
  ui.toastTimer = setTimeout(() => {
    el.classList.remove('show');
    syncDialogStatus(ui.doc, '', false);
  }, 2200);
}

export { formatUiError } from './error-messages.js';

export function showUndoToast(ui, message, onUndo) {
  const el = ui.doc.querySelector('#toast');
  if (!el) {
    return;
  }
  ui.undoAction = onUndo;
  el.classList.add('interactive', 'show');
  el.innerHTML = `<span>${escapeHtml(message)}</span>` +
    '<button class="toast-undo" type="button" data-toast-undo>撤销</button>';
  clearTimeout(ui.toastTimer);
  ui.toastTimer = setTimeout(() => {
    ui.undoAction = null;
    el.classList.remove('show', 'interactive');
  }, 4500);
}

export function notifySyncConflict(ui, snapshot) {
  const stamp = snapshot?.lastSyncConflict || 0;
  if (!stamp || ui.seenSyncConflict === stamp) {
    return;
  }
  ui.seenSyncConflict = stamp;
  showToast(ui, '部分离线修改与云端冲突，已恢复为最新数据');
}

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
        showToast(ui, formatUiError(err));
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

export function closeTopOverlays(ui) {
  if (ui.quickCard) {
    ui.quickCard = null;
    const layer = ui.doc.querySelector('#quick-card-layer');
    if (layer) {
      layer.hidden = true;
    }
    setShellInert(ui.doc, false);
    return true;
  }
  if (ui.expandedItemKey || ui.inlineEdit) {
    ui.expandedItemKey = '';
    ui.inlineEdit = null;
    ui.render?.();
    return true;
  }
  if (!ui.menuOpen) {
    return false;
  }
  ui.menuOpen = false;
  const menu = ui.doc.querySelector('#more-menu');
  if (menu) {
    menu.hidden = true;
  }
  ui.doc.querySelector('#more-button')?.setAttribute('aria-expanded', 'false');
  return true;
}

export function handleAppBack(ui, onNavigate) {
  const dialog = ui.doc.querySelector('#form-dialog');
  const isOpen = Boolean(dialog?.open || dialog?.hasAttribute?.('open'));
  if (isOpen) {
    dialog.close?.();
    dialog.removeAttribute?.('open');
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

function isInteractiveSwipeOrigin(target) {
  if (!target || typeof target.closest !== 'function') {
    return false;
  }
  return Boolean(target.closest('input, select, textarea, [contenteditable]'));
}

function bindMonthSwipeGesture(ui, content, onMonthDelta) {
  let start = null;
  content.addEventListener('touchstart', (ev) => {
    const touch = ev.touches?.[0];
    if (!touch || isInteractiveSwipeOrigin(ev.target) ||
        !ev.target.closest?.('.cal-surface')) {
      start = null;
      return;
    }
    start = { x: touch.clientX, y: touch.clientY };
  }, { passive: true });
  content.addEventListener('touchend', (ev) => {
    const touch = ev.changedTouches?.[0];
    if (!start || !touch || ui.store.getState().page !== 'month') {
      start = null;
      return;
    }
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    start = null;
    const validHoriz = Math.abs(dx) >= SWIPE_MIN_PX &&
      Math.abs(dx) > Math.abs(dy) * SWIPE_RATIO;
    if (validHoriz) {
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
  }
  bindDialogBackdropAndSwipe(ui.doc);
  const ctrl = { ui, timer: null, disposed: false };
  const unsub = ui.store.subscribe(() => scheduleNextMinuteTick(ctrl));
  const onVis = () => {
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
