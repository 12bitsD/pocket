export function setShellInert(doc, inert) {
  for (const sel of ['.topbar', '#content']) {
    const el = doc.querySelector(sel);
    if (el) {
      el.inert = inert;
    }
  }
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
